/**
 * Schema Zod da abertura do RAC (§7.1 do módulo) — E11 · T11.2.
 *
 * Espelha `schemas/abertura.ts` do RNC: **fábrica** `criarAberturaRacSchema(hojeIso)`
 * (a data de referência é injetada — o core não lê relógio), com um campo
 * condicional definido UMA vez e consumido pela UI e pela validação.
 *
 * O condicional aqui é a **forma de detecção** (§7.1): as formas com parêntese no
 * FOR 005 — Auditoria Interna (nº), Auditoria Externa (nº), Processo (qual) e
 * Outros (descrever) — exigem a referência em `formaDeteccaoRef`; "Registro de
 * Saídas Não Conformes" e "Análise de Desempenho" não. `exigeFormaDeteccaoRef` é a
 * regra única, e é **descartada** quando a forma não a pede (a tela esconde o
 * campo, mas o valor digitado antes continua no estado do formulário).
 *
 * A validação é **compartilhada** cliente/servidor, como a abertura do RNC. O
 * **path** de cada erro importa: é ele que põe a mensagem embaixo do campo certo.
 */

import { z } from 'zod';

import { ehDataIso } from '../datas';
import { FormaDeteccao } from '../enums';

/** Limite da descrição da não conformidade (campo 1) — texto longo. */
export const MAX_DESCRICAO_NC = 5000;
/** Limite da abrangência / efeito / impacto (campo 2) — texto longo. */
export const MAX_ABRANGENCIA = 5000;
/** Limite do nº da auditoria / processo / descrição da forma — texto curto. */
export const MAX_FORMA_DETECCAO_REF = 200;

/**
 * As formas que exigem a referência (o parêntese do FOR 005).
 *
 * `REGISTRO_SAIDAS_NAO_CONFORMES` e `ANALISE_DESEMPENHO` ficam de fora: a primeira
 * é a que acende o vínculo com o RNC (§8), a segunda não tem detalhe a informar.
 */
export const FORMAS_QUE_EXIGEM_REF: readonly FormaDeteccao[] = [
  FormaDeteccao.AUDITORIA_INTERNA,
  FormaDeteccao.AUDITORIA_EXTERNA,
  FormaDeteccao.PROCESSO,
  FormaDeteccao.OUTROS,
];

/**
 * `true` quando a forma escolhida exige a referência condicional.
 *
 * Exportada para a UI: é ela que decide se o campo aparece, com a mesma regra que
 * o schema usa para exigi-lo — mesmo papel de `exigeTerceiroEnvolvido` (RNC).
 */
export function exigeFormaDeteccaoRef(forma: FormaDeteccao): boolean {
  return FORMAS_QUE_EXIGEM_REF.includes(forma);
}

/**
 * O rótulo do campo condicional por forma — o que o FOR 005 pede em cada caso.
 *
 * `null` nas formas que não têm referência. Exaustivo por tipo
 * (`Record<FormaDeteccao, …>`): uma forma nova sem rótulo quebra a compilação.
 */
export const ROTULO_REF_POR_FORMA: Record<FormaDeteccao, string | null> = {
  [FormaDeteccao.AUDITORIA_INTERNA]: 'Nº da auditoria interna',
  [FormaDeteccao.AUDITORIA_EXTERNA]: 'Nº da auditoria externa',
  [FormaDeteccao.PROCESSO]: 'Qual processo',
  [FormaDeteccao.OUTROS]: 'Descreva a forma de detecção',
  [FormaDeteccao.REGISTRO_SAIDAS_NAO_CONFORMES]: null,
  [FormaDeteccao.ANALISE_DESEMPENHO]: null,
};

/**
 * Schema da abertura do RAC, com a data de referência injetada.
 *
 * @param hojeIso Data civil de hoje (`AAAA-MM-DD`) no fuso de São Paulo.
 */
export function criarAberturaRacSchema(hojeIso: string) {
  return z
    .object({
      /** Dia inteiro em ISO, calendário real e não futura (§7.1). */
      dataDeteccao: z
        .string()
        .refine(ehDataIso, 'Informe uma data de detecção válida.')
        .refine((valor) => valor <= hojeIso, 'A data da detecção não pode ser futura.'),

      /** Responsável pelo processo — escolhido entre os usuários ativos (§7.1). */
      responsavelProcessoId: z
        .string()
        .trim()
        .min(1, 'Selecione o responsável pelo processo.'),

      /** Setor do responsável — pré-preenchido pelo cadastro dele, editável. */
      responsavelProcessoSetorId: z
        .string()
        .trim()
        .min(1, 'Selecione o setor do responsável pelo processo.'),

      /** Escolha única (§7.1). */
      formaDeteccao: z.nativeEnum(FormaDeteccao, {
        errorMap: () => ({ message: 'Forma de detecção inválida.' }),
      }),

      /**
       * Referência condicional. `trim` antes de tudo, e vazio vira `undefined`:
       * espaço em branco satisfaria um `min(1)` cru. A obrigatoriedade é do
       * `superRefine`, porque depende da forma escolhida.
       */
      formaDeteccaoRef: z
        .string()
        .trim()
        .max(
          MAX_FORMA_DETECCAO_REF,
          `A referência deve ter no máximo ${MAX_FORMA_DETECCAO_REF} caracteres.`,
        )
        .optional()
        .transform((valor) => (valor === undefined || valor === '' ? undefined : valor)),

      /** Texto longo obrigatório (§7.1, campo 1). Pré-preenchido quando vem de RNC. */
      descricaoNc: z
        .string()
        .trim()
        .min(1, 'Informe a descrição da não conformidade.')
        .max(MAX_DESCRICAO_NC, `A descrição deve ter no máximo ${MAX_DESCRICAO_NC} caracteres.`),

      /** Texto longo obrigatório (§7.1, campo 2). */
      abrangencia: z
        .string()
        .trim()
        .min(1, 'Informe a abrangência / efeito / impacto.')
        .max(MAX_ABRANGENCIA, `A abrangência deve ter no máximo ${MAX_ABRANGENCIA} caracteres.`),

      /**
       * Vínculo com o RNC de origem (§8) — o RAC nascido de um RNC reprovado.
       * **Opcional** (RAC pode nascer direto), mas **não vazio quando presente**:
       * até a Fase D estes dois campos driblavam o Zod (não declarados, o
       * `z.object` os estripava) e a action lia o valor CRU da entrada — um id
       * forjado ou em branco descia direto para o `create`. Declarados, são
       * validados e chegam por `analise.data`, não por `entrada`.
       */
      rncOrigemId: z
        .string()
        .trim()
        .min(1, 'Vínculo de RNC de origem inválido.')
        .optional(),

      /** Vínculo da Nova Ação encadeada (§7.3) — opcional, não vazio quando presente. */
      novaAcaoDeId: z
        .string()
        .trim()
        .min(1, 'Vínculo de Nova Ação inválido.')
        .optional(),
    })
    .superRefine((valores, ctx) => {
      if (exigeFormaDeteccaoRef(valores.formaDeteccao) && !valores.formaDeteccaoRef) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['formaDeteccaoRef'],
          message: 'Informe a referência da forma de detecção.',
        });
      }
    })
    .transform((valores) => ({
      ...valores,
      // Resíduo de campo escondido não pode ser gravado — ver nota do módulo.
      formaDeteccaoRef: exigeFormaDeteccaoRef(valores.formaDeteccao)
        ? valores.formaDeteccaoRef
        : undefined,
    }));
}

/** Entrada já validada e normalizada da abertura do RAC. */
export type EntradaAberturaRac = z.infer<ReturnType<typeof criarAberturaRacSchema>>;
