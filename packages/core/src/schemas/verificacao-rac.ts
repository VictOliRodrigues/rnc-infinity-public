/**
 * Schemas Zod da verificação (campo 10) e do cancelamento do RAC (§7.3 e §9 do
 * módulo) — E12.
 *
 * As **duas saídas** do ciclo do RAC pelo RGQ, no mesmo módulo (como
 * `schemas/verificacao.ts` no RNC):
 *
 * - `criarVerificacaoRacSchema(hojeIso)` — a verificação da eficácia (§7.3), que
 *   encerra o RAC como `ENCERRADO_EFICAZ` ou `ENCERRADO_INEFICAZ`.
 * - `cancelamentoRacSchema` — o cancelamento pelo RGQ (§9), que exige
 *   **justificativa**.
 *
 * Validação **compartilhada** cliente/servidor, como todos os schemas do sistema.
 *
 * **A verificação é fábrica, não schema pronto** — por simetria com os demais
 * schemas-fábrica (a data de referência fica disponível para validações futuras;
 * o campo 10 não tem data de fato hoje). §7.3 traz apenas três campos: Implementação
 * (Sim/Não), Eficaz (Sim/Não) e Observações (texto longo).
 *
 * **A "Nova Ação" NÃO é campo do schema.** Ela é consequência do `eficaz = false`
 * (o RAC encerra ineficaz e o sistema oferece encadear um novo RAC), como o
 * desfecho da verificação do RNC decorre de "solução adequada?". Registrar isso
 * evita que uma revisão futura acrescente um booleano redundante.
 *
 * `cancelamentoRacSchema` **não tem `canceladoPorId` nem `status`** (vêm do
 * servidor) e **não tem senha** — cancelar não é assinatura (§4 do módulo lista
 * duas: a do responsável pelo processo e a do RGQ na verificação). O `strip` do
 * `z.object` impede a versão forjada de chegar ao `data` do Prisma.
 *
 * O **path** de cada erro importa: é ele que põe a mensagem embaixo do campo certo.
 */

import { z } from 'zod';

/** Limite das observações da verificação — texto longo, não um anexo. */
export const MAX_VERIFICACAO_RAC_OBS = 5000;

/**
 * Limite da justificativa do cancelamento.
 *
 * Menor que o das descrições do formulário de propósito: é um motivo
 * administrativo ("aberto em duplicidade do RAC 0012/2026"), não uma seção do
 * FOR 005.
 */
export const MAX_JUSTIFICATIVA_CANCELAMENTO_RAC = 1000;

/**
 * Schema da verificação da eficácia (campo 10), com a data de referência injetada.
 *
 * @param hojeIso Data civil de hoje (`AAAA-MM-DD`) no fuso de São Paulo. Mantida
 *   por simetria com os demais schemas-fábrica.
 */
export function criarVerificacaoRacSchema(hojeIso: string) {
  void hojeIso;

  return z.object({
    /** Implementação — Sim/Não (§7.3). */
    implementado: z.boolean({
      required_error: 'Informe se a ação foi implementada.',
      invalid_type_error: 'Informe se a ação foi implementada.',
    }),

    /** Eficaz — Sim/Não (§7.3). É a resposta que decide o desfecho e a Nova Ação. */
    eficaz: z.boolean({
      required_error: 'Informe se a ação foi eficaz.',
      invalid_type_error: 'Informe se a ação foi eficaz.',
    }),

    /** Texto longo **opcional** — vazio vira ausência. */
    observacoes: z
      .string()
      .trim()
      .max(
        MAX_VERIFICACAO_RAC_OBS,
        `As observações devem ter no máximo ${MAX_VERIFICACAO_RAC_OBS} caracteres.`,
      )
      .optional()
      .transform((valor) => (valor === undefined || valor === '' ? undefined : valor)),
  });
}

/**
 * Schema do cancelamento (§9) — o modal do detalhe.
 *
 * `racId` e `justificativa`, ambos obrigatórios, ambos com `trim` antes do
 * `min(1)`. Sem `canceladoPorId`, sem `status` e sem senha — ver nota do módulo.
 */
export const cancelamentoRacSchema = z.object({
  // Sem `racId` o `where` do `updateMany` perderia a única condição que
  // identifica a linha, e uma escrita condicional sem id é uma escrita em massa.
  racId: z.string().trim().min(1, 'RAC inválido.'),
  justificativa: z
    .string()
    .trim()
    .min(1, 'Informe a justificativa do cancelamento.')
    .max(
      MAX_JUSTIFICATIVA_CANCELAMENTO_RAC,
      `A justificativa deve ter no máximo ${MAX_JUSTIFICATIVA_CANCELAMENTO_RAC} caracteres.`,
    ),
});

/** Entrada já validada e normalizada da verificação da eficácia. */
export type EntradaVerificacaoRac = z.infer<ReturnType<typeof criarVerificacaoRacSchema>>;

/** Entrada já validada do cancelamento do RAC. */
export type EntradaCancelamentoRac = z.infer<typeof cancelamentoRacSchema>;
