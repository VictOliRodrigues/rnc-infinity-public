import { describe, it, expect } from 'vitest';

import { DURACAO_SESSAO_MS, expiraEm, sessaoExpirada } from '../../src/autenticacao/sessao';

/**
 * Testes TDD da duração da sessão (@rnc/core, autenticacao/sessao).
 *
 * O escopo §9 fixa 8 horas de **inatividade** — não é idade absoluta da sessão.
 * A consequência prática é que `expiraEm` recebe o instante do acesso e devolve
 * o novo vencimento; cada navegação empurra o prazo para frente (a renovação
 * deslizante em si é do middleware, aqui só a aritmética pura).
 *
 * A regra é pura: `agora` é sempre **injetado por parâmetro**, nunca lido do
 * relógio dentro do core. Por isso todos os instantes abaixo são `Date` fixos
 * com offset explícito (-03:00), o que torna o resultado independente do fuso
 * do host que roda o teste.
 *
 * A borda que importa é o vencimento: um milissegundo antes ainda vale, e
 * exatamente no vencimento já não vale (`agora >= exp` expira). Expiração
 * ausente é tratada como expirada — negação por padrão, nunca "na dúvida,
 * deixa entrar".
 */

const HORA_MS = 60 * 60 * 1000;

describe('expiraEm', () => {
  it('expira oito horas após o instante informado', () => {
    const agora = new Date('2026-07-20T14:00:00-03:00');

    const resultado = expiraEm(agora);

    expect(resultado.getTime()).toBe(new Date('2026-07-20T22:00:00-03:00').getTime());
    expect(DURACAO_SESSAO_MS).toBe(8 * HORA_MS);
  });

  it('renova a expiração a partir do novo acesso (inatividade, não idade absoluta)', () => {
    const primeiroAcesso = new Date('2026-07-20T14:00:00-03:00');
    const acessoTresHorasDepois = new Date('2026-07-20T17:00:00-03:00');

    const primeiraExpiracao = expiraEm(primeiroAcesso);
    const segundaExpiracao = expiraEm(acessoTresHorasDepois);

    // O segundo acesso empurra o vencimento exatamente 3h para frente — se
    // fosse idade absoluta, as duas expirações seriam iguais.
    expect(segundaExpiracao.getTime()).toBeGreaterThan(primeiraExpiracao.getTime());
    expect(segundaExpiracao.getTime() - primeiraExpiracao.getTime()).toBe(3 * HORA_MS);
    expect(segundaExpiracao.getTime()).toBe(new Date('2026-07-21T01:00:00-03:00').getTime());
  });
});

describe('sessaoExpirada', () => {
  it('considera a sessão válida um milissegundo antes do vencimento', () => {
    const expiracao = new Date('2026-07-20T22:00:00-03:00');
    const umMilissegundoAntes = new Date(expiracao.getTime() - 1);

    const resultado = sessaoExpirada(expiracao, umMilissegundoAntes);

    expect(resultado).toBe(false);
  });

  it('considera a sessão expirada exatamente no vencimento', () => {
    const expiracao = new Date('2026-07-20T22:00:00-03:00');
    const noVencimento = new Date(expiracao.getTime());

    const resultado = sessaoExpirada(expiracao, noVencimento);

    expect(resultado).toBe(true);
  });

  it('trata expiração ausente como sessão expirada', () => {
    const agora = new Date('2026-07-20T14:00:00-03:00');

    const resultado = sessaoExpirada(undefined, agora);

    expect(resultado).toBe(true);
  });
});
