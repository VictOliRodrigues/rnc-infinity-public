'use server';

/**
 * Server actions de setor (E3 · T3.1): `criarSetor`, `renomearSetor` e
 * `definirSituacaoSetor`.
 *
 * Escopo §5.10 e matriz §6: gerir setores é **exclusivo do RGQ**, sem estado
 * exigido. Líder de setor só ganha visibilidade.
 *
 * Espinha de toda action daqui: `exigirSessao()` → `exigirPapelNaSessao(RGQ)` →
 * Zod compartilhado → checagem de duplicidade → Prisma → `revalidatePath`.
 * A ordem não é decorativa: sem sessão a action **lança** (quem chama
 * redireciona para `/login`), e a guarda de papel roda com o papel lido do
 * BANCO em `lerSessao()`, nunca com o que veio no cookie.
 *
 * Duas decisões que valem destacar:
 *
 * 1. **Nome duplicado é checado sem sensibilidade a caixa.** O `@unique` do
 *    Postgres é sensível a maiúsculas, então "Produção" e "produção"
 *    conviveriam alegremente e ninguém saberia qual é qual na hora de designar.
 * 2. **Inativar setor é AVISO com confirmação, não bloqueio** (§5.10: "não pode
 *    ser inativado *sem aviso*"). E a confirmação é **revalidada no servidor**:
 *    quando `confirmado: true` chega, a action reconta antes de gravar. Confiar
 *    num aviso já exibido no cliente não protegeria contra chamada direta nem
 *    contra dado que mudou entre o aviso e o clique. Reativar nunca avisa —
 *    não há impacto a comunicar.
 *
 * **Log de auditoria (E8 · T8.1):** §9 lista "alteração de setor" entre as ações
 * registradas — e é ele que responde *"quem renomeou e quando"*, porque `Setor`
 * **não tem** `atualizadoEm`: §7 define o modelo como `id · nome · ativo ·
 * criadoEm`, e E3 registrou a decisão de não acrescentar a coluna justamente por
 * causa disto. Cada escrita roda em `$transaction` junto do log: um setor
 * renomeado com o log falhando ficaria sem trilha, e um log gravado com o
 * `update` falhando registraria uma renomeação que não aconteceu.
 */

import { revalidatePath } from 'next/cache';

import {
  AcaoAuditoria,
  detalheDeAlteracao,
  impedimentosInativacaoSetor,
  renomearSetorSchema,
  setorSchema,
  situacaoSetorSchema,
  Papel,
  STATUS_EM_ABERTO,
  type ImpedimentoSetor,
} from '@rnc/core';
import { prisma } from '@rnc/db';
import { registrarAuditoria } from '@rnc/db/auditoria';

import { carimboAuditoria } from '@/lib/auditoria';
import { exigirPapelNaSessao, exigirSessao } from '@/lib/sessao';

/** Quantas coisas o setor ainda segura — o conteúdo do aviso de inativação. */
export type ContagensSetor = {
  usuariosAtivos: number;
  rncsEmAberto: number;
};

export type ResultadoSetor =
  | { ok: true }
  | { ok: false; mensagem: string }
  | {
      ok: false;
      confirmacaoNecessaria: true;
      mensagem: string;
      impedimentos: ImpedimentoSetor[];
      contagens: ContagensSetor;
    };

/** Rota que lista setores — revalidada a cada escrita. */
const ROTA_SETORES = '/setores';

/** Primeira mensagem de erro de um `safeParse`, com fallback seguro. */
function primeiraMensagem(
  erro: { issues: Array<{ message: string }> },
  padrao: string,
): string {
  return erro.issues[0]?.message ?? padrao;
}

/**
 * `true` se já existe outro setor com este nome, ignorando maiúsculas.
 *
 * @param exceto Id a desconsiderar — na renomeação o próprio setor não pode
 *   contar como duplicata de si mesmo, senão salvar sem mudar o nome falharia.
 */
async function nomeJaUsado(nome: string, exceto?: string): Promise<boolean> {
  const existente = await prisma.setor.findFirst({
    where: {
      nome: { equals: nome, mode: 'insensitive' },
      ...(exceto ? { NOT: { id: exceto } } : {}),
    },
    select: { id: true },
  });

  return existente !== null;
}

/** Garante sessão + perfil RGQ. Lança quando qualquer um dos dois falta. */
async function exigirRgq() {
  const sessao = await exigirSessao();
  exigirPapelNaSessao(sessao, [Papel.RGQ]);
  return sessao;
}

/** Cria um setor (escopo §5.10). */
export async function criarSetor(entrada: { nome: string }): Promise<ResultadoSetor> {
  const sessao = await exigirRgq();

  const analise = setorSchema.safeParse(entrada);
  if (!analise.success) {
    return { ok: false, mensagem: primeiraMensagem(analise.error, 'Nome de setor inválido.') };
  }

  const { nome } = analise.data;

  if (await nomeJaUsado(nome)) {
    return { ok: false, mensagem: `Já existe um setor com o nome "${nome}".` };
  }

  const auditoria = await carimboAuditoria(sessao.id, AcaoAuditoria.SETOR_CRIADO, {
    nome,
  });

  await prisma.$transaction(async (tx) => {
    const setor = await tx.setor.create({ data: { nome } });
    await registrarAuditoria(tx, { ...auditoria, detalhe: { ...auditoria.detalhe, setorId: setor.id } });
  });

  revalidatePath(ROTA_SETORES);
  return { ok: true };
}

/** Renomeia um setor (escopo §5.10). */
export async function renomearSetor(entrada: {
  id: string;
  nome: string;
}): Promise<ResultadoSetor> {
  const sessao = await exigirRgq();

  const analise = renomearSetorSchema.safeParse(entrada);
  if (!analise.success) {
    return { ok: false, mensagem: primeiraMensagem(analise.error, 'Nome de setor inválido.') };
  }

  const { id, nome } = analise.data;

  if (await nomeJaUsado(nome, id)) {
    return { ok: false, mensagem: `Já existe um setor com o nome "${nome}".` };
  }

  // O nome anterior é lido ANTES do `update`: depois dele não existe mais em
  // lugar nenhum — `Setor` não guarda histórico e não tem `atualizadoEm`.
  const atual = await prisma.setor.findUnique({ where: { id }, select: { nome: true } });

  const auditoria = await carimboAuditoria(
    sessao.id,
    AcaoAuditoria.SETOR_RENOMEADO,
    detalheDeAlteracao({ nome: atual?.nome ?? null }, { nome }, { setorId: id }),
  );

  await prisma.$transaction(async (tx) => {
    await tx.setor.update({ where: { id }, data: { nome } });
    await registrarAuditoria(tx, auditoria);
  });

  revalidatePath(ROTA_SETORES);
  return { ok: true };
}

/**
 * Conta o que a inativação de um setor impactaria.
 *
 * O `count` de RNC filtra por `STATUS_EM_ABERTO` (constante do domínio, nunca
 * uma lista reescrita aqui) e cobre os **dois** lados: o setor prende a RNC
 * tanto como emitente quanto como responsável. Cobrir só um deixaria metade do
 * trabalho pendente invisível no aviso.
 */
async function contarImpactoDoSetor(id: string): Promise<ContagensSetor> {
  const [usuariosAtivos, rncsEmAberto] = await Promise.all([
    prisma.usuario.count({ where: { setorId: id, ativo: true } }),
    prisma.rnc.count({
      where: {
        // Espalhado porque o Prisma exige array mutável no `in`, e
        // `STATUS_EM_ABERTO` é `readonly` de propósito: é um singleton de
        // módulo compartilhado por todo consumidor do domínio. A cópia fica
        // aqui, na fronteira com o Prisma, em vez de afrouxar a declaração.
        status: { in: [...STATUS_EM_ABERTO] },
        OR: [{ emitenteSetorId: id }, { responsavelSetorId: id }],
      },
    }),
  ]);

  return { usuariosAtivos, rncsEmAberto };
}

/**
 * Ativa ou inativa um setor (escopo §5.10).
 *
 * Nunca apaga: o histórico das RNC daquele setor precisa sobreviver (§2).
 *
 * Inativar com impacto devolve `confirmacaoNecessaria` **sem gravar**; o cliente
 * mostra o aviso e reenvia com `confirmado: true`, e então a action **reconta**
 * antes de gravar. Reativar não pede confirmação nem gasta consulta.
 */
export async function definirSituacaoSetor(entrada: {
  id: string;
  ativo: boolean;
  confirmado?: boolean;
}): Promise<ResultadoSetor> {
  const sessao = await exigirRgq();

  const analise = situacaoSetorSchema.safeParse(entrada);
  if (!analise.success) {
    return {
      ok: false,
      mensagem: primeiraMensagem(analise.error, 'Não foi possível alterar o setor.'),
    };
  }

  const { id, ativo, confirmado } = analise.data;

  /** As contagens do aviso — só existem no caminho de inativação. */
  let contagens: ContagensSetor | null = null;

  if (!ativo) {
    // Recontado SEMPRE, inclusive quando a confirmação já vem junto: é o que
    // protege contra chamada direta e contra dado que mudou desde o aviso.
    contagens = await contarImpactoDoSetor(id);
    const impedimentos = impedimentosInativacaoSetor(contagens);

    if (impedimentos.length > 0 && confirmado !== true) {
      return {
        ok: false,
        confirmacaoNecessaria: true,
        mensagem: 'Este setor ainda tem vínculos ativos. Confirme para inativar mesmo assim.',
        impedimentos,
        contagens,
      };
    }
  }

  // Inativar e reativar são fatos diferentes, e ganham ações diferentes: uma
  // ação só obrigaria quem lê a trilha a abrir o `detalhe` de cada linha para
  // saber o que aconteceu — e inativar é o que tira o setor das seleções.
  const auditoria = await carimboAuditoria(
    sessao.id,
    ativo ? AcaoAuditoria.SETOR_REATIVADO : AcaoAuditoria.SETOR_INATIVADO,
    {
      setorId: id,
      // §5.10 faz da inativação com vínculos um ato **consciente**: o aviso
      // mostra quantos usuários e quantas RNC ficam presos, e a pessoa confirma
      // mesmo assim. Guardar as contagens é o que permite, depois, entender por
      // que a decisão foi tomada — os números mudam no minuto seguinte.
      ...(contagens ?? {}),
    },
  );

  await prisma.$transaction(async (tx) => {
    await tx.setor.update({ where: { id }, data: { ativo } });
    await registrarAuditoria(tx, auditoria);
  });

  revalidatePath(ROTA_SETORES);
  return { ok: true };
}
