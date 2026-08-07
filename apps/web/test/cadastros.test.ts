import { describe, it, expect } from 'vitest';

import { Papel } from '@rnc/core';

import {
  PAPEIS_SELECIONAVEIS,
  opcoesSetor,
  rotuloPapel,
  type OpcaoSetor,
} from '../lib/cadastros';

/**
 * Testes TDD dos helpers das telas de cadastro (@rnc/web, lib/cadastros).
 *
 * `rotuloPapel` traduz o perfil para pt-BR (o mapa que estava inline em
 * `(app)/layout.tsx` mudou de casa) e `opcoesSetor` monta a lista do seletor de
 * setor. Puros: mapeamento e filtro, sem React, sem DOM, sem mock.
 *
 * As duas regras que os testes ancoram vêm do backlog T3.3:
 *
 * - "Inativos somem das seleções" — um setor inativo não pode ser oferecido para
 *   novos vínculos.
 * - **Com uma exceção**: o setor atual do usuário que está sendo editado
 *   continua na lista mesmo inativo. Sem isso o formulário de edição não
 *   consegue representar o valor corrente e o `Select` abriria vazio, fazendo o
 *   RGQ trocar o setor de alguém sem querer.
 *
 * O fallback de `rotuloPapel` segue a mesma política de `rotuloStatus`: não
 * lança em valor desconhecido vindo do banco.
 */

const ALMOXARIFADO: OpcaoSetor = { id: 's-a', nome: 'Almoxarifado', ativo: true };
const PRODUCAO: OpcaoSetor = { id: 's-b', nome: 'Produção', ativo: true };
const EXPEDICAO: OpcaoSetor = { id: 's-d', nome: 'Expedição', ativo: true };
const COMPRAS_INATIVO: OpcaoSetor = { id: 's-c', nome: 'Compras', ativo: false };

describe('rotuloPapel', () => {
  it('devolve o rótulo pt-BR de cada perfil', () => {
    expect(rotuloPapel(Papel.COMUM)).toBe('Usuário comum');
    expect(rotuloPapel(Papel.LIDER_SETOR)).toBe('Líder de setor');
    expect(rotuloPapel(Papel.RGQ)).toBe('Gestão da Qualidade');

    // Os três perfis do escopo §2 são exatamente os que o RGQ pode atribuir na
    // tela §5.9 — nem a mais, nem a menos.
    expect([...PAPEIS_SELECIONAVEIS].sort()).toEqual([...Object.values(Papel)].sort());
  });

  it('devolve rótulo neutro para perfil desconhecido', () => {
    // Cast como em `status-rnc.test.ts`: a assinatura é `rotuloPapel(papel: Papel)`,
    // e o cenário sendo coberto é um valor fora do enum vindo do banco. Sem o
    // cast, o teste imporia silenciosamente a assinatura `(papel: string)` e o
    // `pnpm typecheck` (que compila `test/**`) quebraria contra a implementação
    // que segue o precedente da casa.
    const desconhecido = 'INEXISTENTE' as unknown as Papel;

    // Um valor inesperado vindo do banco não pode quebrar a renderização.
    expect(() => rotuloPapel(desconhecido)).not.toThrow();

    const rotulo = rotuloPapel(desconhecido);
    expect(typeof rotulo).toBe('string');
    expect(rotulo.trim().length).toBeGreaterThan(0);

    // E o fallback é neutro: não pode se passar por um dos perfis reais, senão
    // a tela mostraria alguém como "Gestão da Qualidade" por acidente.
    const rotulosReais = Object.values(Papel).map((papel) => rotuloPapel(papel));
    expect(rotulosReais).not.toContain(rotulo);
  });
});

describe('opcoesSetor', () => {
  it('a seleção de setores lista apenas os ativos', () => {
    const opcoes = opcoesSetor([ALMOXARIFADO, PRODUCAO, EXPEDICAO, COMPRAS_INATIVO]);

    expect(opcoes.map((opcao) => opcao.id)).toEqual([
      ALMOXARIFADO.id,
      PRODUCAO.id,
      EXPEDICAO.id,
    ]);
    expect(opcoes.every((opcao) => opcao.ativo)).toBe(true);
  });

  it('a seleção inclui o setor atual do usuário mesmo se estiver inativo', () => {
    const opcoes = opcoesSetor([ALMOXARIFADO, PRODUCAO], COMPRAS_INATIVO);

    expect(opcoes.map((opcao) => opcao.id)).toEqual([
      ALMOXARIFADO.id,
      PRODUCAO.id,
      COMPRAS_INATIVO.id,
    ]);

    // Ele entra, mas continua marcado como inativo — a tela precisa poder
    // sinalizar isso, senão o setor parece disponível para todo mundo.
    const atual = opcoes.find((opcao) => opcao.id === COMPRAS_INATIVO.id);
    expect(atual?.ativo).toBe(false);
  });

  it('não duplica o setor atual quando ele já está ativo', () => {
    const opcoes = opcoesSetor([ALMOXARIFADO, PRODUCAO], ALMOXARIFADO);

    expect(opcoes.map((opcao) => opcao.id)).toEqual([ALMOXARIFADO.id, PRODUCAO.id]);
    expect(opcoes.filter((opcao) => opcao.id === ALMOXARIFADO.id)).toHaveLength(1);
  });
});
