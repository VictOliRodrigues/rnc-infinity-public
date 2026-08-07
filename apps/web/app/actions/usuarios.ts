'use server';

/**
 * Server actions de usuário (E3 · T3.2 e T3.3): `criarUsuario`, `editarUsuario`,
 * `definirSituacaoUsuario` e `resetarSenha`.
 *
 * Escopo §2 e matriz §6: gerir usuários é **exclusivo do RGQ**. Não existe
 * autocadastro e não existe "esqueci minha senha" — só o RGQ cria conta e só o
 * RGQ reseta senha, gerando uma temporária que força a troca no primeiro login.
 *
 * Espinha: `exigirSessao()` → `exigirPapelNaSessao(RGQ)` → Zod compartilhado →
 * invariante de integridade → Prisma → `revalidatePath`. A guarda de papel vem
 * **antes** de qualquer geração de senha ou hash: Argon2id é caro por projeto, e
 * não faz sentido gastá-lo por uma chamada que vai ser recusada.
 *
 * Três invariantes que este arquivo sustenta:
 *
 * 1. **O sistema nunca fica sem RGQ ativo** (§2), nos dois caminhos — inativar e
 *    rebaixar. Quem decide é `garantirRgqAtivoRemanescente` no core; aqui só se
 *    faz a contagem que ele pede.
 * 2. **`username` é imutável.** Ele não está em `usuarioEditarSchema` e nunca
 *    entra num `data` de `update`: o carimbo de assinatura (§4) é derivado na
 *    renderização, então renomear alguém reescreveria retroativamente a
 *    identificação de assinaturas já dadas.
 * 3. **`senhaHash` não entra em leitura nenhuma.** Todo `select` é explícito.
 *    A senha temporária sai em texto puro **uma única vez**, no retorno, para o
 *    RGQ entregar à pessoa — nunca é gravada em claro nem registrada em log.
 *
 * **Log de auditoria (E8 · T8.1):** §9 lista "alteração de usuário" entre as
 * ações registradas. Aqui a regra mais dura é a que **não** aparece no
 * `detalhe`: nem a senha temporária, nem o hash, nem a senha em claro.
 * `garantirSemSegredo` lança ao encontrar qualquer uma, e a transação inteira é
 * desfeita — o que é barato comparado a uma credencial gravada para sempre num
 * jsonb append-only. O antes/depois de **perfil e setor** é o que importa
 * auditar: são eles que mudam poder dentro do sistema (§2).
 */

import { revalidatePath } from 'next/cache';

import {
  AcaoAuditoria,
  alvoUsuarioSchema,
  detalheDeAlteracao,
  ErroIntegridade,
  garantirRgqAtivoRemanescente,
  situacaoUsuarioSchema,
  usuarioCriarSchema,
  usuarioEditarSchema,
  Papel,
  type SituacaoUsuario,
} from '@rnc/core';
import { prisma } from '@rnc/db';
import { registrarAuditoria } from '@rnc/db/auditoria';

import { carimboAuditoria } from '@/lib/auditoria';
import { gerarHash } from '@/lib/auth';
import { gerarSenhaTemporaria } from '@/lib/senha-temporaria';
import { exigirPapelNaSessao, exigirSessao } from '@/lib/sessao';

export type ResultadoUsuario = { ok: true } | { ok: false; mensagem: string };

export type ResultadoSenhaTemporaria =
  | { ok: true; senhaTemporaria: string }
  | { ok: false; mensagem: string };

/** Rota que lista usuários — revalidada a cada escrita. */
const ROTA_USUARIOS = '/usuarios';

const USUARIO_NAO_ENCONTRADO = 'Usuário não encontrado.';

/** Primeira mensagem de erro de um `safeParse`, com fallback seguro. */
function primeiraMensagem(
  erro: { issues: Array<{ message: string }> },
  padrao: string,
): string {
  return erro.issues[0]?.message ?? padrao;
}

/** Garante sessão + perfil RGQ. Lança quando qualquer um dos dois falta. */
async function exigirRgq() {
  const sessao = await exigirSessao();
  exigirPapelNaSessao(sessao, [Papel.RGQ]);
  return sessao;
}

/**
 * O alvo como as actions o leem: perfil e situação (para a invariante do último
 * RGQ) mais `nome`, `setorId` e `username` — o **"antes"** do log de T8.1.
 *
 * `select` explícito: `senhaHash` não sai daqui nem por acidente. O `username`
 * vem junto porque é ele que identifica a pessoa na trilha anos depois, quando o
 * id não diz nada a ninguém.
 */
type AlvoDeCadastro = SituacaoUsuario & {
  nome: string;
  setorId: string;
  username: string;
};

async function lerSituacaoDoAlvo(id: string): Promise<AlvoDeCadastro | null> {
  const alvo = await prisma.usuario.findUnique({
    where: { id },
    select: { papel: true, ativo: true, nome: true, setorId: true, username: true },
  });

  return alvo
    ? {
        papel: alvo.papel,
        ativo: alvo.ativo,
        nome: alvo.nome,
        setorId: alvo.setorId,
        username: alvo.username,
      }
    : null;
}

/**
 * Quantos RGQ ativos existem agora — **incluindo o alvo**, que é o contrato de
 * `garantirRgqAtivoRemanescente`. Contar RGQ inativo junto deixaria a invariante
 * passar com zero administrador de fato.
 */
function contarRgqAtivos(): Promise<number> {
  return prisma.usuario.count({ where: { papel: Papel.RGQ, ativo: true } });
}

/**
 * Aplica a invariante do último RGQ, devolvendo a mensagem quando ela barra.
 * `null` significa "pode seguir".
 */
async function barradoPeloUltimoRgq(
  atual: SituacaoUsuario,
  desejado: SituacaoUsuario,
): Promise<string | null> {
  const totalRgqAtivos = await contarRgqAtivos();

  try {
    garantirRgqAtivoRemanescente(atual, desejado, totalRgqAtivos);
    return null;
  } catch (erro) {
    if (erro instanceof ErroIntegridade) return erro.message;
    throw erro;
  }
}

/**
 * Cria um usuário com senha temporária e troca obrigatória (escopo §2 e §5.9).
 *
 * A senha temporária é devolvida em texto puro **uma única vez**. O que vai para
 * o banco é só o hash Argon2id — e é o hash **desta** senha, não de outra: quem
 * recebe a senha precisa conseguir entrar com ela.
 */
export async function criarUsuario(entrada: {
  username: string;
  nome: string;
  setorId: string;
  papel: Papel;
}): Promise<ResultadoSenhaTemporaria> {
  const sessao = await exigirRgq();

  const analise = usuarioCriarSchema.safeParse(entrada);
  if (!analise.success) {
    return {
      ok: false,
      mensagem: primeiraMensagem(analise.error, 'Não foi possível criar o usuário.'),
    };
  }

  const { username, nome, setorId, papel } = analise.data;

  // Duplicidade ANTES do Argon2id: o hash é caro por projeto e não há motivo
  // para pagá-lo por um cadastro que já se sabe que vai falhar.
  const existente = await prisma.usuario.findUnique({
    where: { username },
    select: { id: true },
  });

  if (existente) {
    return { ok: false, mensagem: `O usuário "${username}" já está cadastrado.` };
  }

  const senhaTemporaria = gerarSenhaTemporaria();
  // O hash é calculado FORA da transação: Argon2id é caro por projeto e manter
  // uma transação aberta durante centenas de milissegundos de CPU é o caminho
  // mais curto para contenção de lock no cadastro.
  const senhaHash = await gerarHash(senhaTemporaria);

  // §9 · "alteração de usuário". O que vai para o log é quem, o quê e para quem:
  // a senha temporária aparece **uma única vez**, no retorno, para o RGQ
  // entregar à pessoa (§2). Ela é credencial de vida curta, não de vida nenhuma.
  const auditoria = await carimboAuditoria(sessao.id, AcaoAuditoria.USUARIO_CRIADO, {
    alvoUsername: username,
    nome,
    setorId,
    papel,
  });

  await prisma.$transaction(async (tx) => {
    const criado = await tx.usuario.create({
      data: {
        username,
        nome,
        setorId,
        papel,
        ativo: true,
        senhaHash,
        // Escopo §2: a temporária força a troca no primeiro login.
        precisaTrocarSenha: true,
      },
    });

    await registrarAuditoria(tx, {
      ...auditoria,
      detalhe: { ...auditoria.detalhe, alvoId: criado.id },
    });
  });

  revalidatePath(ROTA_USUARIOS);
  return { ok: true, senhaTemporaria };
}

/**
 * Edita nome, setor, perfil e situação (escopo §5.9).
 *
 * `username` **não** faz parte do contrato — ver nota do módulo.
 */
export async function editarUsuario(entrada: {
  id: string;
  nome: string;
  setorId: string;
  papel: Papel;
  ativo: boolean;
}): Promise<ResultadoUsuario> {
  const sessao = await exigirRgq();

  const analise = usuarioEditarSchema.safeParse(entrada);
  if (!analise.success) {
    return {
      ok: false,
      mensagem: primeiraMensagem(analise.error, 'Não foi possível salvar o usuário.'),
    };
  }

  const { id, nome, setorId, papel, ativo } = analise.data;

  const atual = await lerSituacaoDoAlvo(id);
  if (!atual) return { ok: false, mensagem: USUARIO_NAO_ENCONTRADO };

  const barrado = await barradoPeloUltimoRgq(atual, { papel, ativo });
  if (barrado) return { ok: false, mensagem: barrado };

  // Antes/depois em jsonb (§9). Perfil e setor são o que muda **poder** dentro
  // do sistema: promover alguém a RGQ é a alteração mais sensível do cadastro
  // (§2), e sem o "antes" a trilha não diz de onde a pessoa veio.
  const auditoria = await carimboAuditoria(
    sessao.id,
    AcaoAuditoria.USUARIO_ALTERADO,
    detalheDeAlteracao(
      { nome: atual.nome, setorId: atual.setorId, papel: atual.papel, ativo: atual.ativo },
      { nome, setorId, papel, ativo },
      { alvoId: id, alvoUsername: atual.username },
    ),
  );

  await prisma.$transaction(async (tx) => {
    await tx.usuario.update({
      where: { id },
      // Campo a campo, nunca `...analise.data`: é o que garante que nem `id` nem
      // um eventual `username` forjado escorregue para dentro do `data`.
      data: { nome, setorId, papel, ativo },
    });

    await registrarAuditoria(tx, auditoria);
  });

  revalidatePath(ROTA_USUARIOS);
  return { ok: true };
}

/**
 * Inativa ou reativa um usuário (escopo §2 — nunca exclui).
 *
 * Inativar o último RGQ ativo é **bloqueio duro**, não aviso: sem RGQ ninguém
 * cria conta nem reseta senha, e não há autocadastro para sair do buraco.
 */
export async function definirSituacaoUsuario(entrada: {
  id: string;
  ativo: boolean;
}): Promise<ResultadoUsuario> {
  const sessao = await exigirRgq();

  const analise = situacaoUsuarioSchema.safeParse(entrada);
  if (!analise.success) {
    return {
      ok: false,
      mensagem: primeiraMensagem(analise.error, 'Não foi possível alterar o usuário.'),
    };
  }

  const { id, ativo } = analise.data;

  const atual = await lerSituacaoDoAlvo(id);
  if (!atual) return { ok: false, mensagem: USUARIO_NAO_ENCONTRADO };

  // Só a situação muda; o perfil segue o mesmo.
  const barrado = await barradoPeloUltimoRgq(atual, { papel: atual.papel, ativo });
  if (barrado) return { ok: false, mensagem: barrado };

  // Ações distintas: inativar é o que **corta o acesso** de alguém (§2), e uma
  // ação só obrigaria quem lê a trilha a abrir o detalhe de cada linha.
  const auditoria = await carimboAuditoria(
    sessao.id,
    ativo ? AcaoAuditoria.USUARIO_REATIVADO : AcaoAuditoria.USUARIO_INATIVADO,
    { alvoId: id, alvoUsername: atual.username, alvoNome: atual.nome },
  );

  await prisma.$transaction(async (tx) => {
    await tx.usuario.update({ where: { id }, data: { ativo } });
    await registrarAuditoria(tx, auditoria);
  });

  revalidatePath(ROTA_USUARIOS);
  return { ok: true };
}

/**
 * Reseta a senha de alguém, gerando uma temporária (escopo §2).
 *
 * A senha volta **uma única vez**, no retorno, para o RGQ entregar à pessoa.
 * `precisaTrocarSenha` vai a `true`, então o primeiro login já cai na tela de
 * troca.
 *
 * Não encerra sessões abertas do usuário: o cookie é stateless e vale até
 * vencer. Quem precisa cortar acesso na hora usa `definirSituacaoUsuario`, que
 * derruba a sessão no request seguinte (`lerSessao` confere `ativo` no banco).
 */
export async function resetarSenha(entrada: {
  id: string;
}): Promise<ResultadoSenhaTemporaria> {
  const sessao = await exigirRgq();

  const analise = alvoUsuarioSchema.safeParse(entrada);
  if (!analise.success) {
    return {
      ok: false,
      mensagem: primeiraMensagem(analise.error, 'Não foi possível resetar a senha.'),
    };
  }

  const { id } = analise.data;

  const alvo = await prisma.usuario.findUnique({
    where: { id },
    // `senhaHash` fora do `select`: a senha antiga não é lida nem comparada
    // aqui — ela simplesmente deixa de valer. `username` entra porque é ele que
    // identifica a pessoa na trilha anos depois.
    select: { id: true, username: true, nome: true },
  });

  if (!alvo) return { ok: false, mensagem: USUARIO_NAO_ENCONTRADO };

  const senhaTemporaria = gerarSenhaTemporaria();
  // Hash fora da transação — mesmo motivo de `criarUsuario`.
  const senhaHash = await gerarHash(senhaTemporaria);

  // Quem resetou e **para quem** — as duas pontas do ato. A senha entregue fica
  // de fora: gravá-la num log append-only daria a qualquer um com leitura no
  // banco a credencial de primeiro login de todo mundo.
  const auditoria = await carimboAuditoria(sessao.id, AcaoAuditoria.SENHA_RESETADA, {
    alvoId: alvo.id,
    alvoUsername: alvo.username,
    alvoNome: alvo.nome,
  });

  await prisma.$transaction(async (tx) => {
    await tx.usuario.update({
      where: { id },
      data: { senhaHash, precisaTrocarSenha: true },
    });

    await registrarAuditoria(tx, auditoria);
  });

  revalidatePath(ROTA_USUARIOS);
  return { ok: true, senhaTemporaria };
}
