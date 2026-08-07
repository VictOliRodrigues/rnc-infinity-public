/**
 * Schema Zod da abertura do FOR 004 (escopo §5.4) — E4 · T4.2 e T4.3.
 *
 * Validação **compartilhada** cliente/servidor: o formulário valida antes de
 * enviar e a server action revalida o mesmo objeto. Se os dois lados
 * divergissem, a validação do cliente viraria decoração.
 *
 * **É uma fábrica, não um schema pronto.** `criarAberturaSchema(hojeIso)` recebe
 * a data de referência de fora porque a regra "data do ocorrido não futura"
 * precisa saber que dia é hoje — e o core não lê relógio. Quem produz o
 * `hojeIso` é `apps/web/lib/format.ts` (`dataIsoEmSaoPaulo`), no fuso fixo do
 * Brasil; o servidor é o valor que vale.
 *
 * Dois pontos que condicionam o resto:
 *
 * - **`terceiroEnvolvido` é condicional nos dois sentidos.** Vira obrigatório
 *   com `PROVEDORES_EXTERNOS` ou `RECLAMACAO_CLIENTES` (§5.4) e é **descartado**
 *   quando nenhum tipo o exige — a tela esconde o campo, mas o valor digitado
 *   antes continua no estado do formulário, e gravá-lo poria um fornecedor no
 *   FOR 004 de uma não conformidade que não envolve terceiro.
 * - **A condicional é definida uma vez**, em `exigeTerceiroEnvolvido`, e a UI
 *   consome a mesma função para decidir se mostra o campo. Duplicar a regra
 *   produziria campo obrigatório invisível (ou o contrário).
 *
 * O **path** de cada erro importa: é ele que põe a mensagem embaixo do campo
 * certo no formulário.
 */

import { z } from 'zod';

import { ehDataIso } from '../datas';
import { TipoNaoConformidade } from '../enums';

/** Limite da descrição detalhada — texto longo, mas não um anexo disfarçado. */
export const MAX_DESCRICAO = 5000;
/** Limite do nome do cliente/fornecedor envolvido. */
export const MAX_TERCEIRO_ENVOLVIDO = 200;

/**
 * Tipos que tornam o cliente/fornecedor obrigatório (escopo §5.4).
 *
 * Os dois falam de alguém **fora** da empresa: sem identificar quem, a RNC não
 * consegue ser tratada nem respondida.
 */
export const TIPOS_QUE_EXIGEM_TERCEIRO: readonly TipoNaoConformidade[] = [
  TipoNaoConformidade.PROVEDORES_EXTERNOS,
  TipoNaoConformidade.RECLAMACAO_CLIENTES,
];

/**
 * `true` quando a marcação exige informar o cliente/fornecedor envolvido.
 *
 * Exportada para a UI: é ela que decide se o campo aparece, com a mesma regra
 * que o schema usa para exigi-lo.
 */
export function exigeTerceiroEnvolvido(
  tipos: readonly TipoNaoConformidade[],
): boolean {
  return tipos.some((tipo) => TIPOS_QUE_EXIGEM_TERCEIRO.includes(tipo));
}

/**
 * Schema da abertura, com a data de referência injetada.
 *
 * @param hojeIso Data civil de hoje (`AAAA-MM-DD`) no fuso de São Paulo.
 */
export function criarAberturaSchema(hojeIso: string) {
  return z
    .object({
      /**
       * Dia inteiro em ISO. As duas verificações são separadas de propósito: a
       * primeira recusa o que não existe no calendário, a segunda o que existe
       * mas ainda não aconteceu (§5.4 — "não pode ser futura nem posterior à
       * abertura"). Em ISO, `<=` de string já é a comparação cronológica.
       */
      dataOcorrido: z
        .string()
        .refine(ehDataIso, 'Informe uma data válida para o ocorrido.')
        .refine(
          (valor) => valor <= hojeIso,
          'A data do ocorrido não pode ser futura.',
        ),

      /**
       * Múltipla escolha, ao menos uma (§5.4). O `dedupe` protege a chamada
       * direta da action: a tela não consegue marcar a mesma caixa duas vezes,
       * mas o campo `tipos[]` do Prisma gravaria o repetido, que apareceria
       * duplicado no FOR 004 impresso.
       */
      tipos: z
        .array(
          z.nativeEnum(TipoNaoConformidade, {
            errorMap: () => ({ message: 'Tipo de não conformidade inválido.' }),
          }),
        )
        .min(1, 'Marque ao menos um tipo de não conformidade.')
        .transform((tipos) => [...new Set(tipos)]),

      /**
       * Texto livre. `trim` antes de tudo, e vazio vira `undefined`: espaço em
       * branco satisfaria um `min(1)` cru e gravaria um fornecedor
       * "preenchido" que não identifica ninguém.
       */
      terceiroEnvolvido: z
        .string()
        .trim()
        .max(
          MAX_TERCEIRO_ENVOLVIDO,
          `O cliente/fornecedor deve ter no máximo ${MAX_TERCEIRO_ENVOLVIDO} caracteres.`,
        )
        .optional()
        .transform((valor) => (valor === undefined || valor === '' ? undefined : valor)),

      /** Texto longo obrigatório (§5.4). O `min` roda depois do `trim`. */
      descricao: z
        .string()
        .trim()
        .min(1, 'Informe a descrição detalhada da não conformidade.')
        .max(
          MAX_DESCRICAO,
          `A descrição deve ter no máximo ${MAX_DESCRICAO} caracteres.`,
        ),
    })
    .superRefine((valores, ctx) => {
      if (exigeTerceiroEnvolvido(valores.tipos) && !valores.terceiroEnvolvido) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['terceiroEnvolvido'],
          message: 'Informe o cliente ou fornecedor envolvido.',
        });
      }
    })
    .transform((valores) => ({
      ...valores,
      // Resíduo de campo escondido não pode ser gravado — ver nota do módulo.
      terceiroEnvolvido: exigeTerceiroEnvolvido(valores.tipos)
        ? valores.terceiroEnvolvido
        : undefined,
    }));
}

/** Entrada já validada e normalizada da abertura. */
export type EntradaAbertura = z.infer<ReturnType<typeof criarAberturaSchema>>;
