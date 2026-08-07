import { describe, it, expect, beforeEach } from 'vitest';

import { MAX_TENTATIVAS } from '@rnc/core';

import {
  ErroBloqueio,
  chaveCriacao,
  chaveLogin,
  chavePdf,
  garantirNaoBloqueado,
  limpar,
  limparTudo,
  registrarFalha,
} from '@/lib/rate-limit';

/**
 * Testes TDD das chaves novas de rate limit (@rnc/web, lib/rate-limit) — Fase C
 * (DoS de exportação e de escrita).
 *
 * A REGRA (teto em `MAX_TENTATIVAS` numa janela) é pura, do `@rnc/core`; aqui só
 * moram o armazenamento (`Map` de módulo) e as CHAVES por finalidade. A Fase C
 * acrescenta duas, com namespaces próprios e separados do login/assinatura:
 *
 * - **`pdf:<usuarioId>`** — teto de exportações de PDF por usuário. Bloqueia após
 *   o teto na janela.
 * - **`criacao:<usuarioId>`** — teto de ESCRITA (abertura de RNC/RAC). Ao
 *   contrário do login, **não é zerada pelo sucesso**: cada abertura bem-sucedida
 *   conta, e a taxa bloqueia ao exceder — é o que barra criação em massa.
 *
 * `limparTudo()` roda no `beforeEach` (o `Map` sobrevive entre casos), e o
 * `agora` é injetado fixo para todos os eventos caírem na mesma janela.
 */

/** Instante fixo — tudo dentro da mesma janela. */
const AGORA = new Date('2026-07-21T12:00:00-03:00');

beforeEach(() => {
  limparTudo();
});

describe('chaves de rate limit — namespaces separados', () => {
  it('pdf: e criacao: são chaves próprias, distintas de login e entre si', () => {
    expect(chavePdf('u1')).toBe('pdf:u1');
    expect(chaveCriacao('u1')).toBe('criacao:u1');

    // Namespaces distintos: exceder um não pode travar o outro nem o login (errar
    // a senha não pode barrar a exportação de quem já está dentro, e vice-versa).
    expect(chavePdf('u1')).not.toBe(chaveLogin('u1'));
    expect(chaveCriacao('u1')).not.toBe(chaveLogin('u1'));
    expect(chavePdf('u1')).not.toBe(chaveCriacao('u1'));
  });
});

describe('pdf:<id> — teto de exportações', () => {
  it('bloqueia após o teto de exportações na janela', () => {
    const chave = chavePdf('u-emit');

    // Até o teto - 1, ainda não bloqueia.
    for (let i = 0; i < MAX_TENTATIVAS - 1; i += 1) {
      registrarFalha(chave, AGORA);
    }
    expect(() => garantirNaoBloqueado(chave, AGORA)).not.toThrow();

    // A que fecha o teto bloqueia — e a próxima exportação é barrada por tipo.
    registrarFalha(chave, AGORA);
    expect(() => garantirNaoBloqueado(chave, AGORA)).toThrow(ErroBloqueio);
  });
});

describe('criacao:<id> — taxa de escrita não zerada pelo sucesso', () => {
  it('acumula aberturas bem-sucedidas e bloqueia ao exceder a taxa', () => {
    const chave = chaveCriacao('u-emit');

    // Cada abertura BEM-SUCEDIDA conta — ao contrário do login, que zera no
    // acerto. A taxa de escrita não é reiniciada pelo sucesso: intercalamos um
    // login bem-sucedido (limpar da chave de login) no meio da sequência e a
    // contagem de criação segue subindo até estourar.
    for (let i = 0; i < MAX_TENTATIVAS; i += 1) {
      registrarFalha(chave, AGORA);
      limpar(chaveLogin('u-emit')); // sucesso de login não pode zerar a criação
    }

    expect(() => garantirNaoBloqueado(chave, AGORA)).toThrow(ErroBloqueio);
  });

  it('o sucesso de login (limpar da chave de login) não zera a taxa de criação', () => {
    const criacao = chaveCriacao('u-emit');
    for (let i = 0; i < MAX_TENTATIVAS; i += 1) {
      registrarFalha(criacao, AGORA);
    }

    // Um login bem-sucedido do MESMO usuário limpa APENAS a chave de login.
    limpar(chaveLogin('u-emit'));

    // A taxa de criação sobrevive — as chaves são independentes.
    expect(() => garantirNaoBloqueado(criacao, AGORA)).toThrow(ErroBloqueio);

    // E só o reset explícito DELA a limpa (par de controle: prova que estava
    // bloqueada por acúmulo, não por engano de configuração).
    limpar(criacao);
    expect(() => garantirNaoBloqueado(criacao, AGORA)).not.toThrow();
  });
});
