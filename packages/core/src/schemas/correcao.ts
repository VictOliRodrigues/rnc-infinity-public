/**
 * Schema Zod da correção pós-assinatura (escopo §3 e §6) — E8 · T8.3.
 *
 * §3 fixa a regra transversal: *"campo assinado não é mais editável. Correção
 * depois da assinatura só pelo RGQ, com justificativa obrigatória e registro no
 * log de auditoria."* §6 põe a linha na matriz de permissões: *"Editar após
 * assinatura | RGQ (com justificativa, gera log) | qualquer"* — a única linha
 * cujo estado exigido é literalmente **qualquer**, encerrados inclusive.
 *
 * Validação **compartilhada** cliente/servidor, como a abertura, a tratativa e a
 * verificação. E, como elas, é uma **fábrica**: `criarCorrecaoSchema(hojeIso)`
 * recebe a data de referência de fora porque as regras de "data não futura"
 * continuam valendo na correção — corrigir não pode ser a porta por onde entra o
 * que a abertura recusa — e o core não lê relógio.
 *
 * Quatro decisões que este módulo sustenta:
 *
 * 1. **Justificativa obrigatória, senha nenhuma.** §4 lista três assinaturas
 *    (abertura, tratativa e verificação) e corrigir não é nenhuma delas. É a
 *    mesma decisão já tomada no cancelamento em E7: ato administrativo do RGQ
 *    protegido pela justificativa e pela confirmação explícita da tela. Não
 *    "conserte" a ausência.
 * 2. **Todo campo de conteúdo é opcional.** A correção conserta o que estiver
 *    errado, um campo ou onze. Exigir o documento inteiro obrigaria o RGQ a
 *    reenviar seções que ele não quer tocar, e cada reenvio viraria "alteração"
 *    no log ao divergir por um espaço.
 * 3. **As condicionais do escopo são REUSADAS, não reescritas.**
 *    `exigeTerceiroEnvolvido` (§5.4) e `exigeDisposicaoOutro` (§5.6) vêm dos
 *    schemas de E4 e E6. Tirar "Provedores Externos" da marcação e deixar o
 *    cliente preenchido é recusado pelo mesmo predicado que recusa na abertura.
 *    Elas só são avaliadas quando o campo que as governa **está sendo
 *    corrigido**: o schema não conhece o documento, e assumir os tipos atuais
 *    aqui seria inventar dado.
 * 4. **O que a correção NUNCA alcança** não está neste schema, e o `strip` do
 *    `z.object` é o que garante isso em runtime — a lista completa, com o motivo
 *    de cada item, está em `camposCorrigiveis` logo abaixo.
 *
 * O **path** de cada erro importa: é ele que põe a mensagem embaixo do campo
 * certo no formulário.
 */

import { z } from 'zod';

import { ehDataIso } from '../datas';
import { Disposicao, TipoNaoConformidade } from '../enums';
import {
  MAX_DESCRICAO,
  MAX_TERCEIRO_ENVOLVIDO,
  exigeTerceiroEnvolvido,
} from './abertura';
import {
  MAX_DESCRICAO_DISPOSICAO,
  MAX_DISPOSICAO_OUTRO,
  exigeDisposicaoOutro,
} from './tratativa';
import { MAX_OBSERVACOES } from './verificacao';

/**
 * Limite da justificativa da correção.
 *
 * O mesmo do cancelamento (E7), e pela mesma razão: é um motivo administrativo
 * ("data lançada com o mês trocado"), não uma seção do FOR 004.
 */
export const MAX_JUSTIFICATIVA_CORRECAO = 1000;

/** Os quatro campos de conteúdo da seção 1 (§5.4). */
const CAMPOS_SECAO_EMITENTE = [
  'dataOcorrido',
  'tipos',
  'terceiroEnvolvido',
  'descricao',
] as const;

/** Os quatro campos de conteúdo da seção 2 (§5.6). */
const CAMPOS_SECAO_TRATATIVA = [
  'disposicoes',
  'disposicaoOutro',
  'descricaoDisposicao',
  'dataResolucao',
] as const;

/**
 * Os campos de conteúdo da seção 3 (§5.7).
 *
 * `solucaoAdequada` **não** está aqui: trocar a resposta de "a solução foi
 * adequada?" mudaria o desfecho gravado (`ENCERRADA_EFICAZ` ↔
 * `ENCERRADA_INEFICAZ`) e seria reabertura pela porta dos fundos (§3, sem
 * reabertura). Correção conserta **registro**, não **decisão**.
 *
 * `numeroRacLegado` **também saiu** (§8/T11.3): a verificação não coleta mais o
 * número, que virou vínculo real (`Rac.rncOrigemId`). O campo é somente-leitura
 * legado — exibido quando presente, nunca corrigível por aqui.
 */
const CAMPOS_SECAO_EFICACIA = ['dataReinspecao', 'observacoes'] as const;

/** Um campo que a correção pode alcançar. */
export type CampoCorrigivel =
  | (typeof CAMPOS_SECAO_EMITENTE)[number]
  | (typeof CAMPOS_SECAO_TRATATIVA)[number]
  | (typeof CAMPOS_SECAO_EFICACIA)[number];

/**
 * O RNC como `camposCorrigiveis` o enxerga: os três carimbos e o desfecho.
 *
 * Tipo próprio e estreito (não `RncDetalhe`): permite testar a regra sem montar
 * um documento inteiro, e impede a lista de passar a depender de um campo novo
 * sem que alguém perceba.
 */
export type RncCorrigivel = {
  assinadoEmitenteEm: Date | null;
  assinadoResponsavelEm: Date | null;
  assinadoRgqEm: Date | null;
  solucaoAdequada: boolean | null;
};

/**
 * Os campos que esta RNC aceita corrigir, na ordem do formulário.
 *
 * **O critério é a ASSINATURA, não o status.** Não há o que *corrigir* onde
 * ninguém assinou: a seção 2 em branco de uma RNC `ABERTA` é o **fluxo normal**,
 * e quem a preenche é o responsável designado, com a assinatura dele (§4).
 * Corrigi-la por aqui gravaria a seção sem carimbo nenhum.
 *
 * **O que nunca aparece nesta lista, e por quê:**
 *
 * | Nunca corrigível | Motivo |
 * |---|---|
 * | `numero`, `ano`, `sequencial` | Identificação do documento (§7): alterar duplica ou fura a série. |
 * | `status` | Correção não é transição — §3, sem reabertura. |
 * | `dataAbertura`, `criadoEm` | Imutável por definição (§5.4). |
 * | `assinado*Em` | O carimbo é o **fato** de alguém ter assinado; reescrevê-lo é falsificar assinatura (§4). |
 * | `emitenteId`, `responsavelId`, `rgqId`, `designadoPorId`, `canceladoPorId` e os setores | Quem fez continua sendo quem fez. Trocar responsável é **redesignação** (T6.2), que tem fluxo próprio. |
 * | `solucaoAdequada` | Mudaria o desfecho encerrado — ver `CAMPOS_SECAO_EFICACIA`. |
 * | `justificativaCancelamento`, `canceladoEm` | Registro do ato, não conteúdo do formulário. |
 *
 * `numeroRacLegado` **não é mais corrigível** (§8/T11.3): a verificação não o
 * coleta e o vínculo virou `Rac.rncOrigemId`. Ele fica somente-leitura legado —
 * exibido no detalhe/PDF quando já preenchido, nunca editável por aqui.
 */
export function camposCorrigiveis(rnc: RncCorrigivel): CampoCorrigivel[] {
  const campos: CampoCorrigivel[] = [];

  if (rnc.assinadoEmitenteEm !== null) campos.push(...CAMPOS_SECAO_EMITENTE);
  if (rnc.assinadoResponsavelEm !== null) campos.push(...CAMPOS_SECAO_TRATATIVA);
  if (rnc.assinadoRgqEm !== null) campos.push(...CAMPOS_SECAO_EFICACIA);

  return campos;
}

/**
 * Schema da correção, com a data de referência injetada.
 *
 * @param hojeIso Data civil de hoje (`AAAA-MM-DD`) no fuso de São Paulo.
 */
export function criarCorrecaoSchema(hojeIso: string) {
  /** Data civil ISO opcional, com calendário real e limite de "não futura". */
  const dataCivilOpcional = (mensagemInvalida: string, mensagemFutura: string) =>
    z
      .string()
      .refine(ehDataIso, mensagemInvalida)
      .refine((valor) => valor <= hojeIso, mensagemFutura)
      .optional();

  /** Texto longo opcional que, se vier, não pode ser só espaço. */
  const textoLongoOpcional = (max: number, mensagemVazio: string, mensagemMax: string) =>
    z.string().trim().min(1, mensagemVazio).max(max, mensagemMax).optional();

  /** Texto curto opcional: vazio vira ausente, como nos schemas condicionais. */
  const textoCurtoOpcional = (max: number, mensagemMax: string) =>
    z
      .string()
      .trim()
      .max(max, mensagemMax)
      .optional()
      .transform((valor) => (valor === undefined || valor === '' ? undefined : valor));

  return z
    .object({
      // Sem `rncId` o `where` do `updateMany` perderia a única condição que
      // identifica a linha, e escrita condicional sem id é escrita em massa.
      rncId: z.string().trim().min(1, 'RNC inválida.'),

      /** §6: obrigatória. É ela — e não uma senha — que protege o ato. */
      justificativa: z
        .string()
        .trim()
        .min(1, 'Informe a justificativa da correção.')
        .max(
          MAX_JUSTIFICATIVA_CORRECAO,
          `A justificativa deve ter no máximo ${MAX_JUSTIFICATIVA_CORRECAO} caracteres.`,
        ),

      // ── Seção 1 — Emitente (§5.4) ────────────────────────
      dataOcorrido: dataCivilOpcional(
        'Informe uma data válida para o ocorrido.',
        'A data do ocorrido não pode ser futura.',
      ),
      tipos: z
        .array(
          z.nativeEnum(TipoNaoConformidade, {
            errorMap: () => ({ message: 'Tipo de não conformidade inválido.' }),
          }),
        )
        .min(1, 'Marque ao menos um tipo de não conformidade.')
        .transform((tipos) => [...new Set(tipos)])
        .optional(),
      terceiroEnvolvido: textoCurtoOpcional(
        MAX_TERCEIRO_ENVOLVIDO,
        `O cliente/fornecedor deve ter no máximo ${MAX_TERCEIRO_ENVOLVIDO} caracteres.`,
      ),
      descricao: textoLongoOpcional(
        MAX_DESCRICAO,
        'Informe a descrição detalhada da não conformidade.',
        `A descrição deve ter no máximo ${MAX_DESCRICAO} caracteres.`,
      ),

      // ── Seção 2 — Tratativa (§5.6) ───────────────────────
      disposicoes: z
        .array(
          z.nativeEnum(Disposicao, {
            errorMap: () => ({ message: 'Disposição inválida.' }),
          }),
        )
        .min(1, 'Marque ao menos uma disposição.')
        .transform((disposicoes) => [...new Set(disposicoes)])
        .optional(),
      disposicaoOutro: textoCurtoOpcional(
        MAX_DISPOSICAO_OUTRO,
        `O detalhe do "Outro" deve ter no máximo ${MAX_DISPOSICAO_OUTRO} caracteres.`,
      ),
      descricaoDisposicao: textoLongoOpcional(
        MAX_DESCRICAO_DISPOSICAO,
        'Informe a descrição detalhada da disposição.',
        `A descrição deve ter no máximo ${MAX_DESCRICAO_DISPOSICAO} caracteres.`,
      ),
      dataResolucao: dataCivilOpcional(
        'Informe uma data de resolução válida.',
        'A data da resolução não pode ser futura.',
      ),

      // ── Seção 3 — Eficácia (§5.7) ────────────────────────
      dataReinspecao: dataCivilOpcional(
        'Informe uma data de reinspeção válida.',
        'A data da reinspeção não pode ser futura.',
      ),
      observacoes: textoCurtoOpcional(
        MAX_OBSERVACOES,
        `As observações devem ter no máximo ${MAX_OBSERVACOES} caracteres.`,
      ),
    })
    .superRefine((valores, ctx) => {
      // As condicionais só são avaliadas quando o campo que as governa está
      // sendo corrigido: o schema não conhece o documento, e assumir os tipos
      // (ou as disposições) atuais aqui seria inventar dado.
      if (
        valores.tipos !== undefined &&
        exigeTerceiroEnvolvido(valores.tipos) &&
        !valores.terceiroEnvolvido
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['terceiroEnvolvido'],
          message: 'Informe o cliente ou fornecedor envolvido.',
        });
      }

      if (
        valores.disposicoes !== undefined &&
        exigeDisposicaoOutro(valores.disposicoes) &&
        !valores.disposicaoOutro
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['disposicaoOutro'],
          message: 'Descreva a disposição "Outro".',
        });
      }
    })
    .transform((valores) => ({
      ...valores,
      // Resíduo de campo escondido não vira conteúdo: a tela esconde o campo ao
      // desmarcar o tipo, mas o texto continua no estado do formulário.
      terceiroEnvolvido:
        valores.tipos !== undefined && !exigeTerceiroEnvolvido(valores.tipos)
          ? undefined
          : valores.terceiroEnvolvido,
      disposicaoOutro:
        valores.disposicoes !== undefined && !exigeDisposicaoOutro(valores.disposicoes)
          ? undefined
          : valores.disposicaoOutro,
    }));
}

/** Entrada já validada e normalizada da correção. */
export type EntradaCorrecao = z.infer<ReturnType<typeof criarCorrecaoSchema>>;
