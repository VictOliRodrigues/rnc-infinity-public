/**
 * Schemas Zod da seção 3 do FOR 004 e do cancelamento (escopo §5.7 e §6) —
 * E7 · T7.1 e T7.3.
 *
 * Dois schemas, uma épica — as **duas saídas** do ciclo (§3):
 *
 * - `criarVerificacaoSchema(hojeIso)` — a verificação da eficácia (§5.7), que
 *   encerra a RNC como `ENCERRADA_EFICAZ` ou `ENCERRADA_INEFICAZ`.
 * - `cancelamentoSchema` — o cancelamento pelo RGQ (§6), que exige
 *   **justificativa**.
 *
 * Validação **compartilhada** cliente/servidor, como a abertura e a tratativa: o
 * formulário valida antes de enviar e a server action revalida o mesmo objeto.
 * Se os dois lados divergissem, a validação do cliente viraria decoração.
 *
 * **A verificação é fábrica, não schema pronto.** `criarVerificacaoSchema(hojeIso)`
 * recebe a data de referência de fora, pelo mesmo motivo da abertura e da
 * tratativa: a regra "data da reinspeção não futura" precisa saber que dia é
 * hoje, e o core não lê relógio. Quem produz o `hojeIso` é
 * `apps/web/lib/format.ts` (`dataIsoEmSaoPaulo`), no fuso fixo do Brasil; **o
 * servidor é o valor que vale**.
 *
 * **Premissa assumida — data da reinspeção não futura.** §5.7 diz apenas
 * "selecionável". A regra entra por coerência com `dataOcorrido` (§5.4) e
 * `dataResolucao` (§5.6): quem assina a seção 3 declara que a reinspeção
 * **aconteceu**, e uma data futura encerraria o documento com uma verificação
 * que ainda não foi feita — sem reabertura para corrigir (§3). **Não** se exige
 * `dataReinspecao >= dataResolucao`, pela mesma razão que a tratativa não exige
 * `>= dataAbertura`.
 *
 * **Premissa assumida — observações opcionais.** §5.7 não as marca como
 * obrigatórias. Teto de 5000, o mesmo das demais descrições longas.
 *
 * **§8 (T11.3) — o "Não" deixa de exigir um número digitado.** Até E11 · T11.1 a
 * verificação inadequada exigia `numeroRacLegado` (renomeado de `numeroRac`, mas
 * com o comportamento do E7 preservado). Com o módulo RAC, o vínculo vira real
 * (`Rac.rncOrigemId`): ao reprovar, o RNC encerra ineficaz **direto**, e o sistema
 * **oferece abrir/vincular um RAC** (abertura opcional, §5.1 do módulo). Por isso
 * `numeroRacLegado` e `exigeNumeroRac` **saíram deste schema** — a verificação não
 * coleta mais número nenhum. O campo permanece no modelo como **somente-leitura
 * legado**: some das telas de escrita, mas segue exibido no detalhe/PDF quando já
 * preenchido (registros legados; o banco novo não os tem).
 *
 * `cancelamentoSchema` **não tem `canceladoPorId` nem `status`**: os dois vêm do
 * servidor (sessão e máquina de estados), e o `strip` do `z.object` é o que
 * impede a versão forjada de chegar ao `data` do Prisma por chamada direta da
 * action. Também **não tem senha**: cancelar não é assinatura do formulário
 * (§4 lista três — abertura, tratativa e verificação), é ato administrativo do
 * RGQ, como a designação. O que o protege é a justificativa obrigatória mais a
 * confirmação explícita no modal.
 *
 * O **path** de cada erro importa: é ele que põe a mensagem embaixo do campo
 * certo no formulário.
 */

import { z } from 'zod';

import { ehDataIso } from '../datas';

/** Limite das observações da verificação — texto longo, não um anexo. */
export const MAX_OBSERVACOES = 5000;

/**
 * Limite do texto legado do nº da RAC (`Rnc.numeroRacLegado`) — texto **curto**.
 *
 * O campo **não é mais coletado** na verificação (§8/T11.3): o vínculo virou
 * `Rac.rncOrigemId`. A constante permanece exportada porque o valor legado, quando
 * já gravado, ainda é **exibido** no detalhe e no PDF, e o teto explica sua forma
 * (§12: só o número era referenciado como texto).
 */
export const MAX_NUMERO_RAC = 50;

/**
 * Limite da justificativa do cancelamento.
 *
 * Menor que o das descrições do formulário de propósito: é um motivo
 * administrativo ("aberta em duplicidade da 0012/2026"), não uma seção do
 * FOR 004.
 */
export const MAX_JUSTIFICATIVA_CANCELAMENTO = 1000;

/**
 * Schema da verificação da eficácia, com a data de referência injetada.
 *
 * §8 (T11.3): o "Não" **não coleta mais número** — o RNC encerra ineficaz direto
 * e o vínculo com o RAC é oferecido à parte (`Rac.rncOrigemId`). Sem campo
 * condicional, o schema é o objeto direto.
 *
 * @param hojeIso Data civil de hoje (`AAAA-MM-DD`) no fuso de São Paulo.
 */
export function criarVerificacaoSchema(hojeIso: string) {
  return z.object({
    /**
     * Dia inteiro em ISO. As duas verificações são separadas de propósito: a
     * primeira recusa o que não existe no calendário (`2026-02-31` casa com o
     * formato e mesmo assim não existe), a segunda o que existe mas ainda não
     * aconteceu. Em ISO, `<=` de string já é a comparação cronológica — e o
     * limite é **inclusivo**, porque reinspecionar e encerrar no mesmo dia é o
     * caso comum.
     */
    dataReinspecao: z
      .string()
      .refine(ehDataIso, 'Informe uma data de reinspeção válida.')
      .refine((valor) => valor <= hojeIso, 'A data da reinspeção não pode ser futura.'),

    /** "Solução foi adequada?" Sim/Não (§5.7) — é ela que decide o desfecho. */
    solucaoAdequada: z.boolean({
      required_error: 'Informe se a solução foi adequada.',
      invalid_type_error: 'Informe se a solução foi adequada.',
    }),

    /** Texto longo **opcional** (§5.7 não a marca como obrigatória). */
    observacoes: z
      .string()
      .trim()
      .max(
        MAX_OBSERVACOES,
        `As observações devem ter no máximo ${MAX_OBSERVACOES} caracteres.`,
      )
      .optional()
      .transform((valor) => (valor === undefined || valor === '' ? undefined : valor)),
  });
}

/**
 * Schema do cancelamento (§6) — o modal do detalhe.
 *
 * `rncId` e `justificativa`, ambos obrigatórios, ambos com `trim` antes do
 * `min(1)`. Sem `canceladoPorId`, sem `status` e sem senha — ver nota do módulo.
 */
export const cancelamentoSchema = z.object({
  // Sem `rncId` o `where` do `updateMany` perderia a única condição que
  // identifica a linha, e uma escrita condicional sem id é uma escrita em massa.
  rncId: z.string().trim().min(1, 'RNC inválida.'),
  justificativa: z
    .string()
    .trim()
    .min(1, 'Informe a justificativa do cancelamento.')
    .max(
      MAX_JUSTIFICATIVA_CANCELAMENTO,
      `A justificativa deve ter no máximo ${MAX_JUSTIFICATIVA_CANCELAMENTO} caracteres.`,
    ),
});

/** Entrada já validada e normalizada da verificação da eficácia. */
export type EntradaVerificacao = z.infer<ReturnType<typeof criarVerificacaoSchema>>;

/** Entrada já validada do cancelamento. */
export type EntradaCancelamento = z.infer<typeof cancelamentoSchema>;
