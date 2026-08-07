/**
 * Schemas Zod da seção 2 do FOR 004 (escopo §5.5 e §5.6) — E6 · T6.1 a T6.4.
 *
 * Dois schemas, uma épica:
 *
 * - `criarTratativaSchema(hojeIso)` — o preenchimento da tratativa (§5.6):
 *   disposição em múltipla marcação, descrição obrigatória e data da resolução.
 * - `designacaoSchema` — o modal simples de designação/redesignação (§5.5):
 *   **pessoa responsável** e setor, nada mais.
 *
 * Validação **compartilhada** cliente/servidor, como a abertura: o formulário
 * valida antes de enviar e a server action revalida o mesmo objeto. Se os dois
 * lados divergissem, a validação do cliente viraria decoração.
 *
 * **A tratativa é fábrica, não schema pronto.** `criarTratativaSchema(hojeIso)`
 * recebe a data de referência de fora — pelo mesmo motivo da abertura: a regra
 * "data da resolução não futura" precisa saber que dia é hoje, e o core não lê
 * relógio. Quem produz o `hojeIso` é `apps/web/lib/format.ts`
 * (`dataIsoEmSaoPaulo`), no fuso fixo do Brasil; o servidor é o valor que vale.
 *
 * **Premissa assumida — data da resolução não futura.** O escopo §5.6 diz apenas
 * que a data é "selecionável" e não impõe limite. A regra entra aqui por
 * coerência com `dataOcorrido` (§5.4): quem assina a tratativa declara que a
 * disposição **foi executada**, e uma data futura mandaria para a reinspeção do
 * RGQ algo que ainda não aconteceu. **Não** se exige `dataResolucao >=
 * dataAbertura`: uma correção pode ter sido feita antes de a RNC ser formalmente
 * registrada, e §5.4 já admite ocorrido anterior à abertura. Fácil de reverter
 * se o RGQ discordar.
 *
 * Dois pontos que condicionam o resto:
 *
 * - **`disposicaoOutro` é condicional nos dois sentidos**, como o
 *   `terceiroEnvolvido` da abertura. Vira obrigatório quando a marcação inclui
 *   `OUTRO` e é **descartado** quando não inclui — a tela esconde o campo, mas o
 *   valor digitado antes continua no estado do formulário, e gravá-lo poria no
 *   FOR 004 impresso uma disposição "Outro" que ninguém marcou.
 * - **A condicional é definida uma vez**, em `exigeDisposicaoOutro`, e a UI
 *   consome a mesma função para decidir se mostra o campo. Duplicar a regra
 *   produziria campo obrigatório invisível (ou o contrário).
 *
 * `designacaoSchema` **não tem `designadoPorId` nem `status`**: os dois vêm do
 * servidor, e o `strip` do `z.object` é o que impede a versão forjada de chegar
 * ao `data` do Prisma por chamada direta da action.
 *
 * O **path** de cada erro importa: é ele que põe a mensagem embaixo do campo
 * certo no formulário.
 */

import { z } from 'zod';

import { ehDataIso } from '../datas';
import { Disposicao } from '../enums';

/** Limite da descrição detalhada da disposição — texto longo, não um anexo. */
export const MAX_DESCRICAO_DISPOSICAO = 5000;
/** Limite do texto livre do "Outro". */
export const MAX_DISPOSICAO_OUTRO = 200;

/**
 * `true` quando a marcação inclui `OUTRO` e portanto exige o texto livre.
 *
 * Exportada para a UI: é ela que decide se o campo "Outro" aparece, com a mesma
 * regra que o schema usa para exigi-lo. A marcação é múltipla, então basta uma
 * das caixas ser `OUTRO`.
 */
export function exigeDisposicaoOutro(
  disposicoes: readonly Disposicao[],
): boolean {
  return disposicoes.includes(Disposicao.OUTRO);
}

/**
 * Schema da tratativa, com a data de referência injetada.
 *
 * @param hojeIso Data civil de hoje (`AAAA-MM-DD`) no fuso de São Paulo.
 */
export function criarTratativaSchema(hojeIso: string) {
  return z
    .object({
      /**
       * Múltipla escolha, ao menos uma (§5.6). O `dedupe` protege a chamada
       * direta da action: a tela não consegue marcar a mesma caixa duas vezes,
       * mas o campo `disposicoes[]` do Prisma gravaria o repetido, que
       * apareceria duplicado no FOR 004 impresso.
       */
      disposicoes: z
        .array(
          z.nativeEnum(Disposicao, {
            errorMap: () => ({ message: 'Disposição inválida.' }),
          }),
        )
        .min(1, 'Marque ao menos uma disposição.')
        .transform((disposicoes) => [...new Set(disposicoes)]),

      /**
       * Texto livre do "Outro". `trim` antes de tudo, e vazio vira `undefined`:
       * espaço em branco satisfaria um `min(1)` cru e gravaria um "Outro"
       * preenchido que não descreve nada.
       */
      disposicaoOutro: z
        .string()
        .trim()
        .max(
          MAX_DISPOSICAO_OUTRO,
          `O detalhe do "Outro" deve ter no máximo ${MAX_DISPOSICAO_OUTRO} caracteres.`,
        )
        .optional()
        .transform((valor) => (valor === undefined || valor === '' ? undefined : valor)),

      /** Texto longo obrigatório (§5.6). O `min` roda depois do `trim`. */
      descricaoDisposicao: z
        .string()
        .trim()
        .min(1, 'Informe a descrição detalhada da disposição.')
        .max(
          MAX_DESCRICAO_DISPOSICAO,
          `A descrição deve ter no máximo ${MAX_DESCRICAO_DISPOSICAO} caracteres.`,
        ),

      /**
       * Dia inteiro em ISO. As duas verificações são separadas de propósito: a
       * primeira recusa o que não existe no calendário, a segunda o que existe
       * mas ainda não aconteceu (premissa assumida — ver nota do módulo). Em
       * ISO, `<=` de string já é a comparação cronológica.
       */
      dataResolucao: z
        .string()
        .refine(ehDataIso, 'Informe uma data de resolução válida.')
        .refine(
          (valor) => valor <= hojeIso,
          'A data da resolução não pode ser futura.',
        ),
    })
    .superRefine((valores, ctx) => {
      if (exigeDisposicaoOutro(valores.disposicoes) && !valores.disposicaoOutro) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['disposicaoOutro'],
          message: 'Descreva a disposição "Outro".',
        });
      }
    })
    .transform((valores) => ({
      ...valores,
      // Resíduo de campo escondido não pode ser gravado — ver nota do módulo.
      disposicaoOutro: exigeDisposicaoOutro(valores.disposicoes)
        ? valores.disposicaoOutro
        : undefined,
    }));
}

/**
 * Schema da designação (§5.5) — o modal simples.
 *
 * `rncId`, `responsavelId` e `responsavelSetorId`, todos obrigatórios. Sem
 * `designadoPorId` (quem designou vem da sessão) e sem `status` (o servidor
 * decide o estado resultante a partir do estado autorizado). O `strip` do
 * `z.object` descarta qualquer chave a mais — ver nota do módulo.
 */
export const designacaoSchema = z.object({
  rncId: z.string().trim().min(1, 'RNC inválida.'),
  responsavelId: z.string().trim().min(1, 'Selecione a pessoa responsável.'),
  responsavelSetorId: z.string().trim().min(1, 'Selecione o setor do responsável.'),
});

/** Entrada já validada e normalizada da tratativa. */
export type EntradaTratativa = z.infer<ReturnType<typeof criarTratativaSchema>>;

/** Entrada já validada da designação. */
export type EntradaDesignacao = z.infer<typeof designacaoSchema>;
