import { describe, it, expect } from 'vitest';

import { TipoNaoConformidade } from '@rnc/core';

import { rotuloTipo, rotulosDosTipos, TIPOS_SELECIONAVEIS } from '../lib/tipos-rnc';

/**
 * Testes do mapeamento de `TipoNaoConformidade` para a UI (@rnc/web,
 * lib/tipos-rnc) — E5, fase 3.
 *
 * O módulo nasceu promovido de dentro de `form-abertura.tsx` justamente porque
 * a coluna "Tipo" da lista (§5.2) e o filtro de tipo precisam do **mesmo** texto
 * que a abertura mostra. Ele atravessou a entrega sem nenhuma asserção, e são
 * duas invariantes concretas que ficavam descobertas:
 *
 * 1. **O ramo de fallback.** O mapa é `Record<TipoNaoConformidade, string>`, o
 *    que torna o `?? 'Tipo desconhecido'` inalcançável *pelos tipos* — ele
 *    existe exatamente para o caso que o tipo não descreve: valor fora do enum
 *    vindo do banco (dado migrado do papel em T10.3, coluna alterada à mão).
 *    É o ramo que sustenta a política declarada no docblock do módulo, "nada
 *    aqui lança". Só se alcança por cast, como em `status-rnc.test.ts`.
 * 2. **O pareamento enum ↔ rótulo é completo.** `TIPOS_SELECIONAVEIS` é
 *    `Object.values(enum)` para que um tipo novo em `@rnc/core` apareça nas duas
 *    telas em vez de sumir em silêncio numa delas — mas nada verificava que todo
 *    membro tem rótulo **próprio**. Sem isso, um tipo novo sem entrada no mapa
 *    renderizaria "Tipo desconhecido" no formulário e ninguém seria avisado.
 *
 * Funções puras: sem React, sem DOM, sem mock.
 */

/**
 * Âncora de cardinalidade: os quatro tipos do FOR 004.
 *
 * Literal de propósito. Toda varredura abaixo itera `TIPOS_SELECIONAVEIS` ou
 * `Object.values(TipoNaoConformidade)`, e um tamanho esperado derivado da mesma
 * lista iterada passaria com a lista vazia — isto é, com o enum inteiro apagado.
 */
const TIPOS_DO_FOR_004 = 4;

/**
 * Valor fora do enum, como o banco pode devolver. O cast duplo é a única forma
 * de alcançar o `??` do módulo, e é o mesmo formato usado em
 * `status-rnc.test.ts` para o fallback de `estiloStatus`.
 */
const TIPO_FORA_DO_ENUM = 'XPTO' as unknown as TipoNaoConformidade;

/**
 * Os quatro rótulos na ordem em que o FOR 004 os imprime — escopo §5.4,
 * "Produto/Serviço · Provedores Externos · Reclamação de Clientes · Falha de
 * Processos Internos".
 *
 * Literal de propósito, e é ele que fixa o **texto**. Comparar
 * `TIPOS_SELECIONAVEIS` com `Object.values(TipoNaoConformidade)` é comparar a
 * implementação com a própria expressão que a define: passa em qualquer ordem,
 * desde que as duas continuem sendo a mesma coisa. E percorrer os rótulos
 * checando `typeof === 'string'` num `Record<TipoNaoConformidade, string>` é
 * asserção que o tipo já garante — não pode falhar, logo não testa.
 *
 * O espaçamento de "Produto/Serviço" é o do escopo, sem espaços em volta da
 * barra: na linha do §5.4 o separador entre as quatro opções é "·", então a
 * barra colada faz parte do nome da opção, não é compactação de tabela. O
 * módulo divergia disso ("Produto / Serviço") e foi alinhado ao escopo — quem
 * confere a tela contra o FOR 004 impresso lê os dois lado a lado.
 */
const ROTULOS_NA_ORDEM_DO_FOR_004 = [
  'Produto/Serviço',
  'Provedores Externos',
  'Reclamação de Clientes',
  'Falha de Processos Internos',
];

describe('rotuloTipo', () => {
  it('traduz o tipo para o texto do formulário em papel', () => {
    // Contra a string literal, e não só contra "é string não vazia": um mapa que
    // devolvesse o mesmo texto para tudo passaria em qualquer teste mais frouxo.
    expect(rotuloTipo(TipoNaoConformidade.RECLAMACAO_CLIENTES)).toBe(
      'Reclamação de Clientes',
    );
    expect(rotuloTipo(TipoNaoConformidade.PRODUTO_SERVICO)).toBe('Produto/Serviço');
  });

  it('usa rótulo neutro de fallback para valor desconhecido, sem lançar', () => {
    // A política do módulo em uma linha: valor inesperado vindo do banco não
    // pode quebrar a renderização da lista.
    expect(() => rotuloTipo(TIPO_FORA_DO_ENUM)).not.toThrow();

    const padrao = rotuloTipo(TIPO_FORA_DO_ENUM);
    expect(typeof padrao).toBe('string');
    expect(padrao.length).toBeGreaterThan(0);
    expect(padrao).toMatch(/desconhecid/i);

    // E o fallback precisa ser distinguível de um tipo real — senão o dado
    // corrompido se disfarçaria de tipo legítimo na tela.
    const reais = Object.values(TipoNaoConformidade).map((tipo) => rotuloTipo(tipo));
    expect(reais).toHaveLength(TIPOS_DO_FOR_004);
    expect(reais).not.toContain(padrao);
  });
});

describe('TIPOS_SELECIONAVEIS', () => {
  it('oferece os quatro tipos do FOR 004, na ordem do enum', () => {
    // Âncora primeiro: sem ela, a igualdade abaixo compara duas listas vazias.
    expect(TIPOS_SELECIONAVEIS).toHaveLength(TIPOS_DO_FOR_004);

    // A lista vem do enum e não de uma cópia escrita à mão — é isto, e só isto,
    // que a igualdade abaixo verifica: `TIPOS_SELECIONAVEIS` *é*
    // `Object.values(TipoNaoConformidade)`, então os dois lados derivam da mesma
    // fonte e a ordem do papel não está sendo conferida aqui. Quem prova que essa
    // ordem é a do FOR 004 é `ROTULOS_NA_ORDEM_DO_FOR_004`, no caso seguinte.
    expect([...TIPOS_SELECIONAVEIS]).toEqual(Object.values(TipoNaoConformidade));
  });

  it('todo tipo selecionável tem rótulo próprio, nenhum colapsa no fallback', () => {
    const rotulos = TIPOS_SELECIONAVEIS.map((tipo) => rotuloTipo(tipo));
    const padrao = rotuloTipo(TIPO_FORA_DO_ENUM);

    // Âncora literal: `toHaveLength(TIPOS_SELECIONAVEIS.length)` seria verde com
    // a lista vazia, e é exatamente esse o buraco que este caso existe para tapar.
    expect(rotulos).toHaveLength(TIPOS_DO_FOR_004);

    // O texto de cada um, na ordem do papel (§5.4). Esta é a linha que recusa o
    // rótulo ERRADO, e não apenas o rótulo ausente: sem ela,
    // `FALHA_PROCESSOS_INTERNOS` podia estar mapeado para qualquer string
    // distinta das outras três e todo o resto deste caso continuaria verde.
    expect(rotulos).toEqual(ROTULOS_NA_ORDEM_DO_FOR_004);

    // O caso que carrega o peso: se E6 acrescentar um `TipoNaoConformidade` e
    // esquecer o mapa, a UI passa a mostrar "Tipo desconhecido" e nada acusa.
    expect(rotulos).not.toContain(padrao);

    // Quatro rótulos distintos provam que nenhum membro caiu no mesmo texto de
    // outro — inclusive por copiar/colar uma entrada do mapa sem trocar o valor.
    expect(new Set(rotulos).size).toBe(TIPOS_DO_FOR_004);
  });
});

describe('rotulosDosTipos', () => {
  it('traduz os tipos marcados preservando a ordem recebida', () => {
    const marcados = [
      TipoNaoConformidade.RECLAMACAO_CLIENTES,
      TipoNaoConformidade.PRODUTO_SERVICO,
    ];

    // Ordem deliberadamente diferente da ordem do enum (RECLAMAÇÃO é o 3º
    // membro, PRODUTO é o 1º): a saída acompanha o que veio do documento, não o
    // enum. Uma implementação que varresse o enum e filtrasse os marcados
    // devolveria a ordem trocada e passaria por qualquer comparação de conjunto.
    expect(rotulosDosTipos(marcados)).toEqual([
      'Reclamação de Clientes',
      'Produto/Serviço',
    ]);
  });

  it('RNC sem tipo nenhum devolve lista vazia em vez de quebrar a coluna', () => {
    // O docblock promete os três casos, e quem renderiza depende disso para
    // mostrar o traço — `null` e `undefined` chegam de um `select` que não trouxe
    // a coluna ou de dado antigo.
    expect(rotulosDosTipos([])).toEqual([]);
    expect(rotulosDosTipos(null)).toEqual([]);
    expect(rotulosDosTipos(undefined)).toEqual([]);
  });

  it('tipo desconhecido no meio da lista não some nem derruba os demais', () => {
    const rotulos = rotulosDosTipos([
      TipoNaoConformidade.PRODUTO_SERVICO,
      TIPO_FORA_DO_ENUM,
      TipoNaoConformidade.PROVEDORES_EXTERNOS,
    ]);

    // Um item por tipo marcado: descartar o desconhecido faria a coluna mentir
    // sobre quantos tipos o documento tem, e lançar derrubaria a linha inteira.
    expect(rotulos).toHaveLength(3);
    expect(rotulos[0]).toBe('Produto/Serviço');
    // Conteúdo primeiro: `toBe(rotuloTipo(TIPO_FORA_DO_ENUM))` sozinho compara a
    // função com ela mesma e sobreviveria a qualquer fallback, inclusive string
    // vazia. A regex é a exigência; a igualdade só documenta que
    // `rotulosDosTipos` delega a `rotuloTipo` em vez de ter fallback próprio.
    expect(rotulos[1]).toMatch(/desconhecid/i);
    expect(rotulos[1]).toBe(rotuloTipo(TIPO_FORA_DO_ENUM));
    expect(rotulos[2]).toBe('Provedores Externos');
  });
});
