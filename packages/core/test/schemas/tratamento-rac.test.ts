import { describe, it, expect } from 'vitest';

import {
  MAX_ACOES_CORRETIVAS,
  MAX_ACOES_IMEDIATAS,
  MAX_CAUSA_RAIZ,
  criarAcaoImediataSchema,
  criarConclusaoTratamentoSchema,
  exigePodeOutrosProcessosDesc,
} from '../../src/schemas/tratamento-rac';

/**
 * Testes TDD dos schemas do tratamento do RAC (@rnc/core,
 * src/schemas/tratamento-rac) — E11 · T11.4 e T11.5, reescritos pela **correção de
 * regra de 05/08/2026**.
 *
 * O tratamento é em **duas etapas** (decisão 1 do plano), e há um schema para
 * cada:
 *
 * - **Etapa 1** (`criarAcaoImediataSchema`): ação imediata (campo 3) + análise da
 *   eficácia (campo 4). Ao menos uma ação imediata, cada uma com descrição,
 *   responsável e prazo; a análise com eficaz Sim/Não, responsável e data.
 * - **Etapa 2** (`criarConclusaoTratamentoSchema(hojeIso)`): causa raiz (campo 5)
 *   e ações corretivas (campo 6) — **obrigatórias em todo RAC** — mais os três
 *   desdobramentos ISO (campos 7, 8, 9).
 *
 * **Não há desvio no campo 4.** O texto impresso no FOR 005 ("Eficaz → preencher o
 * campo 7 / Não Eficaz → verificar causa raiz e propor ações corretivas, campos 5 e
 * 6") **está errado** e foi corrigido pela Qualidade: **todo RAC determina a causa
 * raiz e propõe ações corretivas**, tenha a contenção segurado ou não. É o próprio
 * instrumento que exige isso — o RAC atende à ISO 9001 item 10.2 (ação corretiva),
 * que é sobre eliminar a causa para evitar reincidência, e uma contenção eficaz
 * estanca o sangramento sem tratar a doença.
 *
 * Consequências para estes testes: a eficácia **não entra mais na fábrica** da
 * etapa 2 (um argumento só), `exigeCausaRaiz` deixou de existir, e a **única**
 * condicional que resta na etapa 2 é a descrição do campo 8. O campo 4 continua
 * obrigatório na etapa 1 — os testes dela ficam intocados.
 *
 * O **path** de cada erro importa: é ele que põe a mensagem embaixo do campo certo.
 */

const HOJE_ISO = '2026-07-21';

/** Causa raiz (campo 5) de referência — comparada contra a saída do schema. */
const CAUSA_RAIZ = 'Falta de padrão de parâmetro de solda no setup.';

/** Uma ação corretiva (campo 6) de referência — com setor, que a imediata não tem. */
const CORRETIVA = {
  descricao: 'Criar instrução de trabalho para o setup.',
  responsavelId: 'u-eng',
  setorId: 's-engenharia',
  prazo: '2026-08-15',
};

/** Entrada válida da etapa 1; cada caso altera só o que testa. */
function entradaEtapa1(extra: Record<string, unknown> = {}) {
  return {
    acoesImediatas: [
      { descricao: 'Isolar o lote afetado.', responsavelId: 'u-op', prazo: '2026-07-25' },
    ],
    acaoImediataEficaz: true,
    analiseResponsavelId: 'u-resp',
    analiseData: '2026-07-20',
    analiseObs: 'Contenção conferida no turno seguinte.',
    ...extra,
  };
}

/**
 * Entrada válida da etapa 2 — todos os campos exigidos: causa raiz, ao menos uma
 * ação corretiva e os três desdobramentos.
 */
function entradaEtapa2(extra: Record<string, unknown> = {}) {
  return {
    causaRaiz: CAUSA_RAIZ,
    acoesCorretivas: [{ ...CORRETIVA }],
    atualizarRiscos: true,
    podeOutrosProcessos: false,
    necessitaMudancaSg: false,
    ...extra,
  };
}

function paths(resultado: { success: boolean; error?: { issues: { path: (string | number)[] }[] } }) {
  if (resultado.success) return [];
  return resultado.error!.issues.map((issue) => issue.path.join('.'));
}

describe('exigePodeOutrosProcessosDesc', () => {
  it('a descrição do campo 8 é exigida só quando "pode ocorrer em outros" é Sim', () => {
    // A última condicional da etapa 2 — `exigeCausaRaiz` não existe mais.
    expect(exigePodeOutrosProcessosDesc(true)).toBe(true);
    expect(exigePodeOutrosProcessosDesc(false)).toBe(false);
  });
});

describe('criarAcaoImediataSchema — etapa 1', () => {
  it('aceita a etapa 1 com ao menos uma ação imediata e a análise', () => {
    // Caso 29 — caminho feliz.
    const resultado = criarAcaoImediataSchema(HOJE_ISO).safeParse(entradaEtapa1());

    expect(resultado.success).toBe(true);
    if (resultado.success) {
      expect(resultado.data.acoesImediatas).toHaveLength(1);
      expect(resultado.data.acaoImediataEficaz).toBe(true);
    }
  });

  it('recusa a etapa 1 sem nenhuma ação imediata', () => {
    // Caso 30. Campo 3 exige "uma ou mais" — a contenção é o que a etapa 1 grava.
    const resultado = criarAcaoImediataSchema(HOJE_ISO).safeParse(
      entradaEtapa1({ acoesImediatas: [] }),
    );

    expect(resultado.success).toBe(false);
    expect(paths(resultado)).toContain('acoesImediatas');
  });
});

describe('criarConclusaoTratamentoSchema — etapa 2, campos 5 e 6 sempre obrigatórios', () => {
  it('aceita a conclusão com causa raiz e ao menos uma ação corretiva', () => {
    // Caso 1 — caminho feliz. A fábrica recebe UM argumento: a eficácia do campo 4
    // não governa mais nada aqui.
    const resultado = criarConclusaoTratamentoSchema(HOJE_ISO).safeParse(entradaEtapa2());

    expect(resultado.success).toBe(true);
    if (resultado.success) {
      expect(resultado.data.causaRaiz).toBe(CAUSA_RAIZ);
      expect(resultado.data.acoesCorretivas).toHaveLength(1);
      expect(resultado.data.acoesCorretivas?.[0]).toMatchObject({
        descricao: CORRETIVA.descricao,
        responsavelId: CORRETIVA.responsavelId,
        setorId: CORRETIVA.setorId,
      });
    }
  });

  it('exige a causa raiz mesmo quando a ação imediata foi eficaz', () => {
    // Caso 2 — é a correção pedida. Este mesmo input passava antes: com o campo 4
    // "eficaz", o schema aceitava a causa raiz em branco e a descartava. Agora a
    // exigência é incondicional (ISO 10.2 — o RAC existe para eliminar a causa),
    // e só espaços não são causa raiz nenhuma.
    const resultado = criarConclusaoTratamentoSchema(HOJE_ISO).safeParse(
      entradaEtapa2({ causaRaiz: '   ' }),
    );

    expect(resultado.success).toBe(false);
    expect(paths(resultado)).toContain('causaRaiz');
  });

  it('exige ao menos uma ação corretiva mesmo quando a ação imediata foi eficaz', () => {
    // Caso 3 — a outra metade da correção. Concluir o tratamento sem propor nenhuma
    // ação corretiva deixava o RAC encerrar sem plano de eliminação da causa.
    const resultado = criarConclusaoTratamentoSchema(HOJE_ISO).safeParse(
      entradaEtapa2({ acoesCorretivas: [] }),
    );

    expect(resultado.success).toBe(false);
    expect(paths(resultado)).toContain('acoesCorretivas');
  });

  it('não descarta a causa raiz nem as ações corretivas informadas', () => {
    // Caso 4 — borda que ancora a morte do `.transform()` que apagava os dois
    // campos na trilha "eficaz". Substitui o antigo `"eficaz" descarta causa raiz e
    // ações corretivas`: o que o responsável digitou tem de chegar ao banco, e
    // "não descartar" é chegar com CONTEÚDO — nem `undefined`, nem `''`, nem `[]`.
    //
    // A entrada é de propósito diferente da do caso 1: a causa raiz vem com espaços
    // nas bordas (o `trim` normaliza, não apaga) e são DUAS corretivas (a lista
    // atravessa inteira, não só o primeiro item).
    const SEGUNDA_CORRETIVA = {
      descricao: 'Treinar o turno da tarde no novo padrão.',
      responsavelId: 'u-rh',
      setorId: 's-producao',
      prazo: '2026-08-30',
    };

    const resultado = criarConclusaoTratamentoSchema(HOJE_ISO).safeParse(
      entradaEtapa2({
        causaRaiz: `   ${CAUSA_RAIZ}   `,
        acoesCorretivas: [{ ...CORRETIVA }, { ...SEGUNDA_CORRETIVA }],
      }),
    );

    expect(resultado.success).toBe(true);
    if (resultado.success) {
      expect(resultado.data.causaRaiz).toBe(CAUSA_RAIZ);
      expect(resultado.data.acoesCorretivas).toEqual([
        expect.objectContaining({
          descricao: CORRETIVA.descricao,
          setorId: CORRETIVA.setorId,
          // O `prazo` é o campo que a web converte para `Date` depois — ancorar
          // que o schema o entrega como string ISO intacta.
          prazo: CORRETIVA.prazo,
        }),
        expect.objectContaining({
          descricao: SEGUNDA_CORRETIVA.descricao,
          setorId: SEGUNDA_CORRETIVA.setorId,
          prazo: SEGUNDA_CORRETIVA.prazo,
        }),
      ]);
    }
  });

  it('recusa a causa raiz acima do limite de caracteres', () => {
    // Caso 5 — borda: o `.max()` sobrevive à troca de `.optional()` por `.min(1)`.
    const resultado = criarConclusaoTratamentoSchema(HOJE_ISO).safeParse(
      entradaEtapa2({ causaRaiz: 'x'.repeat(MAX_CAUSA_RAIZ + 1) }),
    );

    expect(resultado.success).toBe(false);
    expect(paths(resultado)).toContain('causaRaiz');
  });

  it('recusa a ação corretiva sem setor', () => {
    // Caso 6 — borda: o setor é o que distingue a corretiva (campo 6) da imediata
    // (campo 3). A validação de cada item já existia enquanto a lista estivesse
    // presente; o que muda é que a lista deixa de poder chegar vazia ou ser
    // descartada, então esta regra passa a valer para todo RAC concluído.
    const resultado = criarConclusaoTratamentoSchema(HOJE_ISO).safeParse(
      entradaEtapa2({ acoesCorretivas: [{ ...CORRETIVA, setorId: '' }] }),
    );

    expect(resultado.success).toBe(false);
    expect(paths(resultado)).toContain('acoesCorretivas.0.setorId');
  });

  it('o campo 8 exige a descrição quando "pode ocorrer em outros" é Sim', () => {
    // Caso 7 (era o 33). A outra condicional do schema não foi arrastada junto com
    // o desvio do campo 4 — ela é a única que sobra na etapa 2.
    const resultado = criarConclusaoTratamentoSchema(HOJE_ISO).safeParse(
      entradaEtapa2({ podeOutrosProcessos: true, podeOutrosProcessosDesc: '' }),
    );

    expect(resultado.success).toBe(false);
    expect(paths(resultado)).toContain('podeOutrosProcessosDesc');
  });

  it('os três desdobramentos aceitam Sim/Não', () => {
    // Caso 8 (era o 34). Campos 7, 8, 9 são Sim/Não que todo RAC responde. Com
    // "pode ocorrer em outros" = Sim, a descrição do campo 8 acompanha.
    const comSim = criarConclusaoTratamentoSchema(HOJE_ISO).safeParse(
      entradaEtapa2({
        atualizarRiscos: true,
        podeOutrosProcessos: true,
        podeOutrosProcessosDesc: 'Aplica-se também à linha 3.',
        necessitaMudancaSg: true,
      }),
    );

    expect(comSim.success).toBe(true);
    if (comSim.success) {
      expect(comSim.data.atualizarRiscos).toBe(true);
      expect(comSim.data.podeOutrosProcessos).toBe(true);
      expect(comSim.data.necessitaMudancaSg).toBe(true);
    }

    // E o "Não" nos três — sem descrição do campo 8, que só o "Sim" exige. Sem
    // esta metade, um schema que coagisse os três para `true` passaria o arquivo
    // inteiro: este é o único ponto que assere os campos 7, 8 e 9.
    const comNao = criarConclusaoTratamentoSchema(HOJE_ISO).safeParse(
      entradaEtapa2({
        atualizarRiscos: false,
        podeOutrosProcessos: false,
        necessitaMudancaSg: false,
      }),
    );

    expect(comNao.success).toBe(true);
    if (comNao.success) {
      expect(comNao.data.atualizarRiscos).toBe(false);
      expect(comNao.data.podeOutrosProcessos).toBe(false);
      expect(comNao.data.necessitaMudancaSg).toBe(false);
    }
  });
});

/**
 * Limites de tamanho dos arrays de ações (Fase D — DoS de escrita).
 *
 * Os arrays `acoesImediatas` (campo 3) e `acoesCorretivas` (campo 6) hoje só têm
 * piso (`min(1)`); sem teto, uma requisição forjada com milhares de itens vira
 * carga desproporcional. `.max(N)` fecha isso. Os testes importam as constantes
 * exportadas para não fixar `N` à mão — a ausência delas hoje é o que deixa os
 * casos vermelhos até a implementação.
 */
describe('limites de tamanho dos arrays de ações', () => {
  it('recusa acoesImediatas acima do máximo', () => {
    // Vermelho até a implementação exportar a constante.
    expect(typeof MAX_ACOES_IMEDIATAS).toBe('number');

    const excesso = Array.from({ length: MAX_ACOES_IMEDIATAS + 1 }, (_, i) => ({
      descricao: `Ação imediata ${i}`,
      responsavelId: 'u-op',
      prazo: '2026-07-25',
    }));

    const resultado = criarAcaoImediataSchema(HOJE_ISO).safeParse(
      entradaEtapa1({ acoesImediatas: excesso }),
    );

    expect(resultado.success).toBe(false);
    expect(paths(resultado)).toContain('acoesImediatas');
  });

  it('aceita acoesImediatas exatamente no máximo (o teto é inclusivo)', () => {
    expect(typeof MAX_ACOES_IMEDIATAS).toBe('number');

    const noLimite = Array.from({ length: MAX_ACOES_IMEDIATAS }, (_, i) => ({
      descricao: `Ação imediata ${i}`,
      responsavelId: 'u-op',
      prazo: '2026-07-25',
    }));

    const resultado = criarAcaoImediataSchema(HOJE_ISO).safeParse(
      entradaEtapa1({ acoesImediatas: noLimite }),
    );

    // Par do caso acima: prova que a recusa não é vacuosa — no teto ainda passa.
    expect(resultado.success).toBe(true);
  });

  it('recusa acoesCorretivas acima do máximo', () => {
    expect(typeof MAX_ACOES_CORRETIVAS).toBe('number');

    const excesso = Array.from({ length: MAX_ACOES_CORRETIVAS + 1 }, (_, i) => ({
      descricao: `Ação corretiva ${i}`,
      responsavelId: 'u-eng',
      setorId: 's-engenharia',
      prazo: '2026-08-15',
    }));

    // A fábrica recebe só a data: com o fim do desvio do campo 4, as corretivas
    // são exigidas e validadas em todo RAC — não há mais trilha a escolher.
    const resultado = criarConclusaoTratamentoSchema(HOJE_ISO).safeParse(
      entradaEtapa2({ acoesCorretivas: excesso }),
    );

    expect(resultado.success).toBe(false);
    expect(paths(resultado)).toContain('acoesCorretivas');
  });
});
