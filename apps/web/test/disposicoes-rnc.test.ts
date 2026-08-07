import { describe, it, expect } from 'vitest';

import { Disposicao } from '@rnc/core';

import { rotuloDisposicao, DISPOSICOES_SELECIONAVEIS } from '../lib/disposicoes-rnc';

/**
 * Testes do mapeamento de `Disposicao` para a UI (@rnc/web,
 * lib/disposicoes-rnc) — E5, seção 2 do detalhe (§5.6).
 *
 * O módulo entrou em E5 para a **seção 2 do detalhe** exibir as disposições
 * marcadas, e já nasceu em `lib/` porque o formulário de tratativa de E6 vai
 * consumir os mesmos textos. Atravessou a entrega sem nenhuma asserção, e são as
 * mesmas duas invariantes de `lib/tipos-rnc.ts` que ficavam descobertas:
 *
 * 1. **O ramo de fallback.** O mapa é `Record<Disposicao, string>`, o que torna
 *    o `?? 'Disposição desconhecida'` inalcançável *pelos tipos* — ele existe
 *    exatamente para o caso que o tipo não descreve: valor fora do enum vindo do
 *    banco. É o ramo que sustenta a política declarada no docblock do módulo,
 *    "nada aqui lança". Só se alcança por cast, como em `status-rnc.test.ts`.
 * 2. **O pareamento enum ↔ rótulo é completo.** `DISPOSICOES_SELECIONAVEIS` é
 *    `Object.values(enum)` para que uma disposição nova em `@rnc/core` apareça
 *    sozinha na tela de tratativa — mas nada verificava que todo membro tem
 *    rótulo **próprio**. Se E6 acrescentar uma `Disposicao` e esquecer o mapa, a
 *    UI passa a oferecer uma opção chamada "Disposição desconhecida" e nada acusa.
 *
 * Funções puras: sem React, sem DOM, sem mock.
 */

/**
 * Âncora de cardinalidade: as cinco disposições da tratativa, `OUTRO` incluído.
 *
 * Literal de propósito. Toda varredura abaixo itera `DISPOSICOES_SELECIONAVEIS`
 * ou `Object.values(Disposicao)`, e um tamanho esperado derivado da mesma lista
 * iterada passaria com a lista vazia — isto é, com o enum inteiro apagado.
 */
const DISPOSICOES_DA_TRATATIVA = 5;

/**
 * Valor fora do enum, como o banco pode devolver. O cast duplo é a única forma
 * de alcançar o `??` do módulo, e é o mesmo formato usado em
 * `status-rnc.test.ts` para o fallback de `estiloStatus`.
 */
const DISPOSICAO_FORA_DO_ENUM = 'XPTO' as unknown as Disposicao;

/**
 * As cinco disposições na ordem em que o FOR 004 as imprime — escopo §5.6,
 * "Correção da Não Conformidade · Devolução ao Fornecedor · Retorno ou Suspensão
 * dos Serviços · Informação ao Cliente · Outro".
 *
 * Literal de propósito, e é ele que fixa o **texto**. Comparar
 * `DISPOSICOES_SELECIONAVEIS` com `Object.values(Disposicao)` é comparar a
 * implementação com a própria expressão que a define: passa em qualquer ordem,
 * desde que as duas continuem sendo a mesma coisa. E percorrer os rótulos
 * checando `typeof === 'string'` num `Record<Disposicao, string>` é asserção que
 * o tipo já garante — não pode falhar, logo não testa.
 */
const ROTULOS_NA_ORDEM_DO_FOR_004 = [
  'Correção da Não Conformidade',
  'Devolução ao Fornecedor',
  'Retorno ou Suspensão dos Serviços',
  'Informação ao Cliente',
  'Outro',
];

describe('rotuloDisposicao', () => {
  it('traduz a disposição para o texto do formulário em papel', () => {
    // Contra a string literal, e não só contra "é string não vazia": um mapa que
    // devolvesse o mesmo texto para tudo passaria em qualquer teste mais frouxo.
    expect(rotuloDisposicao(Disposicao.CORRECAO)).toBe('Correção da Não Conformidade');
    expect(rotuloDisposicao(Disposicao.DEVOLUCAO_FORNECEDOR)).toBe(
      'Devolução ao Fornecedor',
    );
  });

  it('usa rótulo neutro de fallback para valor desconhecido, sem lançar', () => {
    // A política do módulo em uma linha: valor inesperado vindo do banco não
    // pode quebrar a renderização do detalhe.
    expect(() => rotuloDisposicao(DISPOSICAO_FORA_DO_ENUM)).not.toThrow();

    const padrao = rotuloDisposicao(DISPOSICAO_FORA_DO_ENUM);
    expect(typeof padrao).toBe('string');
    expect(padrao.length).toBeGreaterThan(0);
    expect(padrao).toMatch(/desconhecid/i);

    // E o fallback precisa ser distinguível de uma disposição real — senão o
    // dado corrompido se disfarçaria de disposição legítima na seção 2.
    const reais = Object.values(Disposicao).map((disposicao) =>
      rotuloDisposicao(disposicao),
    );
    expect(reais).toHaveLength(DISPOSICOES_DA_TRATATIVA);
    expect(reais).not.toContain(padrao);
  });
});

describe('DISPOSICOES_SELECIONAVEIS', () => {
  it('oferece as cinco disposições da tratativa, na ordem do enum', () => {
    // Âncora primeiro: sem ela, a igualdade abaixo compara duas listas vazias.
    expect(DISPOSICOES_SELECIONAVEIS).toHaveLength(DISPOSICOES_DA_TRATATIVA);

    // A lista vem do enum e não de uma cópia escrita à mão — é isto, e só isto,
    // que a igualdade verifica: `DISPOSICOES_SELECIONAVEIS` *é*
    // `Object.values(Disposicao)`, então os dois lados derivam da mesma fonte e a
    // ordem do papel não está sendo conferida aqui. Quem prova que essa ordem é a
    // do FOR 004 é `ROTULOS_NA_ORDEM_DO_FOR_004`, no último caso.
    expect([...DISPOSICOES_SELECIONAVEIS]).toEqual(Object.values(Disposicao));
  });

  it('OUTRO continua entre as opções oferecidas', () => {
    // `OUTRO` é a disposição que exige texto livre (§5.6). Uma lista escrita à
    // mão que o esquecesse deixaria a tratativa sem saída para o caso que não
    // cabe nas quatro categorias — e é por isso que a lista vem do enum.
    expect([...DISPOSICOES_SELECIONAVEIS]).toContain(Disposicao.OUTRO);
    expect(rotuloDisposicao(Disposicao.OUTRO)).toBe('Outro');
  });

  it('toda disposição selecionável tem rótulo próprio, nenhuma colapsa no fallback', () => {
    const rotulos = DISPOSICOES_SELECIONAVEIS.map((disposicao) =>
      rotuloDisposicao(disposicao),
    );
    const padrao = rotuloDisposicao(DISPOSICAO_FORA_DO_ENUM);

    // Âncora literal: `toHaveLength(DISPOSICOES_SELECIONAVEIS.length)` seria
    // verde com a lista vazia, e é esse o buraco que este caso existe para tapar.
    expect(rotulos).toHaveLength(DISPOSICOES_DA_TRATATIVA);

    // O texto de cada uma, na ordem do papel (§5.6). Esta é a linha que recusa o
    // rótulo ERRADO, e não apenas o ausente: sem ela,
    // `RETORNO_SUSPENSAO_SERVICOS` e `INFORMACAO_CLIENTE` podiam estar mapeados
    // para qualquer string distinta das demais e todo o resto continuaria verde.
    expect(rotulos).toEqual(ROTULOS_NA_ORDEM_DO_FOR_004);

    // O caso que carrega o peso: membro novo sem entrada no mapa vira "Disposição
    // desconhecida" na tela de tratativa, e sem esta linha nada avisaria.
    expect(rotulos).not.toContain(padrao);

    // Cinco rótulos distintos provam que nenhum membro caiu no mesmo texto de
    // outro — inclusive por copiar/colar uma entrada do mapa sem trocar o valor.
    expect(new Set(rotulos).size).toBe(DISPOSICOES_DA_TRATATIVA);
  });
});
