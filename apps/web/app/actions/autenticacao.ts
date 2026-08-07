'use server';

/**
 * Server actions de autenticação (T2.1 e T2.3): `entrar`, `sair`, `trocarSenha`.
 *
 * Escopo §5.1: sem autocadastro e sem recuperação por e-mail. Reset de senha é
 * do RGQ (E3 · T3.2). Bloqueio temporário após 5 erros em 15 minutos.
 *
 * Duas invariantes de segurança que valem a pena não perder de vista:
 *
 * 1. **Mensagem genérica sempre.** Usuário inexistente, senha errada e conta
 *    inativa devolvem a MESMA string. Distinguir os casos entregaria de graça
 *    a lista de quem tem conta no sistema.
 * 2. **`senhaHash` não sai.** Ele é lido em `select` explícito, comparado e
 *    descartado; nenhum retorno de action o carrega.
 * 3. **Tempo constante (anti-enumeração por tempo).** Usuário inexistente também
 *    paga o custo do Argon2id — verificado contra o `HASH_DUMMY` — para o tempo
 *    de resposta não denunciar QUAL conta não existe. Iguala o TEMPO, nunca o
 *    RESULTADO: a recusa continua genérica e sem sessão.
 *
 * **Log de auditoria (E8 · T8.1):** §9 lista `login` entre as ações registradas
 * — e **só o login**, não a tentativa. O que trata credencial errada é o rate
 * limit (5/15min); registrar cada erro encheria uma tabela append-only com o
 * ruído de quem digitou a senha errada, e uma linha de falha com o `usuarioId`
 * do alvo entregaria de graça a lista de quem tem conta — a mesma informação que
 * a mensagem genérica esconde.
 *
 * A troca de senha grava `SENHA_ALTERADA` com `detalhe` **vazio**: o fato de ter
 * acontecido é o registro. Nem a senha nem o hash entram ali — `garantirSemSegredo`
 * lança ao encontrar qualquer um dos dois, e num jsonb append-only o vazamento
 * não teria conserto.
 */

import {
  AcaoAuditoria,
  SENHAS_COMUNS,
  loginSchema,
  trocaSenhaSchema,
  validarPolitica,
} from '@rnc/core';
import { prisma } from '@rnc/db';
import { registrarAuditoria } from '@rnc/db/auditoria';

import { HASH_DUMMY } from '@/app/actions/autenticacao.constants';
import { gerarHash, verificarSenha } from '@/lib/auth';
import { carimboAuditoria } from '@/lib/auditoria';
import {
  ErroBloqueio,
  chaveLogin,
  garantirNaoBloqueado,
  limpar,
  registrarFalha,
} from '@/lib/rate-limit';
import { criarSessao, encerrarSessao, exigirSessao } from '@/lib/sessao';

/**
 * Mensagem única de falha de credencial.
 *
 * Uma constante, e não uma string repetida em cada `return`: é o que garante
 * que os três caminhos de falha sejam byte a byte indistinguíveis.
 */
const FALHA_CREDENCIAL = 'Usuário ou senha inválidos.';

export type ResultadoEntrar =
  | { ok: true; destino: string }
  | { ok: false; mensagem: string };

export type ResultadoTrocaSenha = { ok: true } | { ok: false; mensagem: string };

/** Primeira mensagem de erro de um `safeParse`, com fallback seguro. */
function primeiraMensagem(
  erro: { issues: Array<{ message: string }> },
  padrao: string,
): string {
  return erro.issues[0]?.message ?? padrao;
}

/**
 * Autentica e abre a sessão.
 *
 * Ordem: validar → rate limit → buscar → verificar senha → conferir `ativo` →
 * zerar tentativas → gravar `ultimoLoginEm` → emitir cookie. O rate limit vem
 * ANTES do Argon2id de propósito: a verificação é cara por projeto, e uma conta
 * sob ataque não pode continuar consumindo CPU a cada tentativa.
 */
export async function entrar(entrada: {
  username: string;
  senha: string;
}): Promise<ResultadoEntrar> {
  const analise = loginSchema.safeParse(entrada);
  if (!analise.success) {
    // Campo vazio também sai como falha genérica: o formulário já validou com o
    // mesmo schema, então chegar aqui inválido é entrada forjada.
    return { ok: false, mensagem: FALHA_CREDENCIAL };
  }

  const { username, senha } = analise.data;
  const chave = chaveLogin(username);

  try {
    garantirNaoBloqueado(chave);
  } catch (erro) {
    if (erro instanceof ErroBloqueio) return { ok: false, mensagem: erro.message };
    throw erro;
  }

  const usuario = await prisma.usuario.findUnique({
    where: { username },
    select: { id: true, senhaHash: true, ativo: true, precisaTrocarSenha: true },
  });

  // SEMPRE verifica o Argon2id — contra o hash real ou, se a conta não existe,
  // contra o `HASH_DUMMY`. Sem o curto-circuito `usuario ? … : false`, o tempo de
  // resposta deixa de denunciar quais contas não existem (anti-enumeração).
  const senhaConfere = await verificarSenha(usuario?.senhaHash ?? HASH_DUMMY, senha);

  if (!usuario || !senhaConfere || !usuario.ativo) {
    registrarFalha(chave);
    return { ok: false, mensagem: FALHA_CREDENCIAL };
  }

  // Acertou: o histórico de erros anteriores não pode continuar pesando.
  limpar(chave);

  const auditoria = await carimboAuditoria(usuario.id, AcaoAuditoria.LOGIN, {
    username,
  });

  // `ultimoLoginEm` e o log na MESMA transação (T8.1): as duas escritas contam o
  // mesmo fato, e um log que sobrevivesse ao rollback da outra registraria um
  // acesso que não foi concluído.
  await prisma.$transaction(async (tx) => {
    await tx.usuario.update({
      where: { id: usuario.id },
      data: { ultimoLoginEm: new Date() },
    });

    await registrarAuditoria(tx, auditoria);
  });

  await criarSessao(usuario.id);

  // Senha temporária do seed (ou reset do RGQ) leva direto para a troca —
  // escopo §5.1. O guarda de verdade está em `app/(app)/layout.tsx`; isto aqui
  // só evita uma navegação a mais.
  return { ok: true, destino: usuario.precisaTrocarSenha ? '/trocar-senha' : '/' };
}

/**
 * Encerra a sessão.
 *
 * Só apaga o cookie e devolve — a navegação é de quem chamou. Redirecionar aqui
 * dentro tornaria a action impossível de compor (e de testar) sem tratar o
 * `NEXT_REDIRECT`.
 */
export async function sair(): Promise<void> {
  await encerrarSessao();
}

/**
 * Troca a senha do próprio usuário (escopo §5.11).
 *
 * Exige sessão — sem ela **lança**, porque não é erro de formulário: é alguém
 * chamando a action sem estar logado, e quem trata isso é o redirecionamento
 * para `/login`.
 */
export async function trocarSenha(entrada: {
  senhaAtual: string;
  novaSenha: string;
  confirmacao: string;
}): Promise<ResultadoTrocaSenha> {
  const sessao = await exigirSessao();

  const analise = trocaSenhaSchema.safeParse(entrada);
  if (!analise.success) {
    return {
      ok: false,
      mensagem: primeiraMensagem(analise.error, 'Não foi possível trocar a senha.'),
    };
  }

  const { senhaAtual, novaSenha } = analise.data;

  // Revalidação da política COM o username real E com o dicionário de senhas
  // comuns (endurecimento T10.5 · Fase E). O schema compartilhado que roda no
  // formulário não sabe quem está logado (não barra "senha igual ao nome de
  // usuário") NEM carrega o dicionário — a autoridade das ~milhares de senhas
  // vazadas é só do servidor, para o bundle do cliente ficar leve. `SENHAS_COMUNS`
  // é offline (sem HIBP/rede) e injetado aqui, na borda.
  const problemas = validarPolitica(novaSenha, {
    username: sessao.username,
    senhasComuns: SENHAS_COMUNS,
  });
  if (problemas.length > 0) {
    return { ok: false, mensagem: problemas[0] ?? 'Senha fora da política.' };
  }

  const usuario = await prisma.usuario.findUnique({
    where: { id: sessao.id },
    select: { id: true, senhaHash: true },
  });

  if (!usuario) {
    return { ok: false, mensagem: 'Não foi possível trocar a senha.' };
  }

  if (!(await verificarSenha(usuario.senhaHash, senhaAtual))) {
    return { ok: false, mensagem: 'A senha atual está incorreta.' };
  }

  const senhaHash = await gerarHash(novaSenha);
  const auditoria = await carimboAuditoria(usuario.id, AcaoAuditoria.SENHA_ALTERADA);

  // O carimbo da troca. `lib/sessao` recusa tokens com `iat < senhaAlteradaEm` —
  // é o que corta as sessões abertas com a senha antiga (revogação).
  const senhaAlteradaEm = new Date();

  await prisma.$transaction(async (tx) => {
    await tx.usuario.update({
      where: { id: usuario.id },
      data: { senhaHash, precisaTrocarSenha: false, senhaAlteradaEm },
    });

    // `detalhe` vazio, de propósito: o fato de ter acontecido é o registro. A
    // senha e o hash NUNCA entram — `garantirSemSegredo` lança, e num jsonb
    // append-only o vazamento não teria conserto.
    await registrarAuditoria(tx, auditoria);
  });

  // Reemite a sessão de quem trocou: o token novo nasce com `iat` >= o carimbo,
  // então ELE sobrevive à revogação enquanto as demais sessões (tokens antigos,
  // `iat` menor) caem. Sem isto, o próprio usuário seria deslogado na hora — e o
  // middleware, que só confere a assinatura, o mandaria de volta ao detalhe num
  // laço com o `/login` até o token expirar.
  await criarSessao(usuario.id);

  return { ok: true };
}
