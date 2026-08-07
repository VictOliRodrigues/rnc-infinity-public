/**
 * Schemas Zod do tratamento do RAC (§7.2 do módulo) — E11 · T11.4 e T11.5.
 *
 * O tratamento é em **duas etapas** (decisão 1 do plano), e há um schema para
 * cada — validação compartilhada cliente/servidor, como os schemas do RNC:
 *
 * - **Etapa 1** (`criarAcaoImediataSchema`): ação imediata (campo 3, uma ou mais)
 *   + análise da eficácia (campo 4). Move o RAC para `EM_TRATAMENTO`, sem
 *   assinatura.
 * - **Etapa 2** (`criarConclusaoTratamentoSchema(hojeIso)`): causa raiz (campo 5)
 *   e ao menos uma ação corretiva (campo 6) — **em todo RAC** —, mais os três
 *   desdobramentos ISO (campos 7, 8, 9), a assinatura do responsável e a transição
 *   para `AGUARDANDO_VERIFICACAO`.
 *
 * **Não há desvio no campo 4** (§4 do módulo — correção de 05/08/2026). O texto
 * impresso no FOR 005 sugere que os campos 5 e 6 só valem quando a ação imediata
 * **não** foi eficaz; está errado, e a Qualidade corrigiu. **Todo RAC determina a
 * causa raiz e propõe ações corretivas**, tenha a contenção segurado ou não — o
 * RAC atende à **ISO 9001 · 10.2**, que é sobre *eliminar a causa* para evitar
 * reincidência, e contenção eficaz estanca o sangramento sem eliminar causa
 * nenhuma. Não "corrija" isto de volta para uma condicional.
 *
 * A resposta do campo 4 continua **obrigatória** na etapa 1 e é gravada: ela
 * **registra o resultado da contenção**, informação de processo que o formulário
 * imprime. O que ela não faz mais é bifurcar a etapa 2 — por isso a fábrica não
 * recebe mais a eficácia, e `exigeCausaRaiz` não existe.
 *
 * `exigePodeOutrosProcessosDesc` é a **única** condicional que resta na etapa 2.
 *
 * O **path** de cada erro importa: é ele que põe a mensagem embaixo do campo certo.
 */

import { z } from 'zod';

import { ehDataIso } from '../datas';

/** Limite da descrição de uma ação do plano (campos 3 e 6). */
export const MAX_ACAO_DESCRICAO = 2000;
/**
 * Teto de itens dos arrays de ações (campos 3 e 6).
 *
 * Sem `.max`, os arrays aceitavam qualquer tamanho: um cliente forjado poderia
 * mandar milhares de itens e impor carga desproporcional (cada item é validado, e
 * na etapa 1 vira uma `RacAcao` no banco, uma a uma). 50 é folgado para qualquer
 * plano de ação real e barra o abuso. Teto **inclusivo**.
 */
export const MAX_ACOES_IMEDIATAS = 50;
/** Teto de ações corretivas (campo 6) — mesma razão do teto das imediatas. */
export const MAX_ACOES_CORRETIVAS = 50;
/** Limite da causa raiz (campo 5) — texto livre longo. */
export const MAX_CAUSA_RAIZ = 5000;
/** Limite das observações da análise (campo 4). */
export const MAX_ANALISE_OBS = 5000;
/** Limite da descrição do campo 8 ("pode ocorrer em outros processos"). */
export const MAX_PODE_OUTROS_DESC = 5000;

/**
 * `true` quando "pode ocorrer em outros processos?" (campo 8) é Sim e portanto a
 * descrição é exigida.
 */
export function exigePodeOutrosProcessosDesc(podeOutrosProcessos: boolean): boolean {
  return podeOutrosProcessos === true;
}

/** Uma ação imediata (campo 3): descrição, responsável e prazo. */
const acaoImediataItemSchema = z.object({
  descricao: z
    .string()
    .trim()
    .min(1, 'Descreva a ação imediata.')
    .max(MAX_ACAO_DESCRICAO, `A descrição deve ter no máximo ${MAX_ACAO_DESCRICAO} caracteres.`),
  responsavelId: z.string().trim().min(1, 'Selecione o responsável pela ação.'),
  // Prazo é data futura por natureza — só se exige que seja um dia real, não "não
  // futura" (ao contrário das datas de fato ocorrido).
  prazo: z.string().refine(ehDataIso, 'Informe um prazo válido para a ação.'),
});

/** Uma ação corretiva (campo 6): descrição, responsável, **setor** e prazo. */
const acaoCorretivaItemSchema = z.object({
  descricao: z
    .string()
    .trim()
    .min(1, 'Descreva a ação corretiva.')
    .max(MAX_ACAO_DESCRICAO, `A descrição deve ter no máximo ${MAX_ACAO_DESCRICAO} caracteres.`),
  responsavelId: z.string().trim().min(1, 'Selecione o responsável pela ação.'),
  setorId: z.string().trim().min(1, 'Selecione o setor da ação.'),
  prazo: z.string().refine(ehDataIso, 'Informe um prazo válido para a ação.'),
});

/**
 * Schema da etapa 1 do tratamento (campos 3 e 4), com a data injetada.
 *
 * @param hojeIso Data civil de hoje (`AAAA-MM-DD`) no fuso de São Paulo.
 */
export function criarAcaoImediataSchema(hojeIso: string) {
  return z.object({
    /** Campo 3: uma ou mais ações de contenção (com teto para barrar abuso). */
    acoesImediatas: z
      .array(acaoImediataItemSchema)
      .min(1, 'Informe ao menos uma ação imediata.')
      .max(MAX_ACOES_IMEDIATAS, `Informe no máximo ${MAX_ACOES_IMEDIATAS} ações imediatas.`),

    /**
     * Campo 4: a ação imediata foi eficaz? Sim/Não. Obrigatório — **registra o
     * resultado da contenção**; não governa mais o que a etapa 2 exige.
     */
    acaoImediataEficaz: z.boolean({
      required_error: 'Informe se a ação imediata foi eficaz.',
      invalid_type_error: 'Informe se a ação imediata foi eficaz.',
    }),

    /** Responsável pela análise (campo 4). */
    analiseResponsavelId: z.string().trim().min(1, 'Selecione o responsável pela análise.'),

    /** Data da análise — dia inteiro em ISO, calendário real e não futura. */
    analiseData: z
      .string()
      .refine(ehDataIso, 'Informe uma data de análise válida.')
      .refine((valor) => valor <= hojeIso, 'A data da análise não pode ser futura.'),

    /** Observações da análise — opcionais. */
    analiseObs: z
      .string()
      .trim()
      .max(MAX_ANALISE_OBS, `As observações devem ter no máximo ${MAX_ANALISE_OBS} caracteres.`)
      .optional()
      .transform((valor) => (valor === undefined || valor === '' ? undefined : valor)),
  });
}

/**
 * Schema da etapa 2 do tratamento (campos 5, 6, 7, 8, 9), com a data injetada.
 *
 * Os campos 5 e 6 são obrigatórios **sempre** — a eficácia da ação imediata não
 * entra aqui, porque não decide nada (ver o cabeçalho do arquivo).
 *
 * @param hojeIso Data civil de hoje (não usada em regra de data aqui, mantida por
 *   simetria com os demais schemas-fábrica e para futuras validações de prazo).
 */
export function criarConclusaoTratamentoSchema(hojeIso: string) {
  void hojeIso;

  return z
    .object({
      /**
       * Campo 5 — causa raiz. Obrigatória em todo RAC: é ela que o plano corretivo
       * elimina (ISO 9001 · 10.2). O `trim` roda **antes** do `min(1)`, então texto
       * só com espaços é recusado.
       */
      causaRaiz: z
        .string()
        .trim()
        .min(1, 'Informe a causa raiz da não conformidade.')
        .max(MAX_CAUSA_RAIZ, `A causa raiz deve ter no máximo ${MAX_CAUSA_RAIZ} caracteres.`),

      /**
       * Campo 6 — ações corretivas. **Piso e teto**: ao menos uma, em todo RAC
       * (concluir sem plano deixaria a verificação do RGQ, campo 10, sem nada a
       * verificar), e no máximo `MAX_ACOES_CORRETIVAS` (um cliente forjado não
       * impõe carga desproporcional). Deixa de ser `.optional()` — não há mais
       * trilha que dispense o plano corretivo.
       */
      acoesCorretivas: z
        .array(acaoCorretivaItemSchema)
        .min(1, 'Informe ao menos uma ação corretiva.')
        .max(MAX_ACOES_CORRETIVAS, `Informe no máximo ${MAX_ACOES_CORRETIVAS} ações corretivas.`),

      /** Campo 7 — precisa atualizar Riscos e Oportunidades? (Sim/Não) */
      atualizarRiscos: z.boolean({
        required_error: 'Responda ao desdobramento de riscos.',
        invalid_type_error: 'Responda ao desdobramento de riscos.',
      }),

      /** Campo 8 — pode ocorrer em outros processos? (Sim/Não) */
      podeOutrosProcessos: z.boolean({
        required_error: 'Responda ao desdobramento de outros processos.',
        invalid_type_error: 'Responda ao desdobramento de outros processos.',
      }),

      /** Descrição do campo 8 — condicional ao "Sim". */
      podeOutrosProcessosDesc: z
        .string()
        .trim()
        .max(
          MAX_PODE_OUTROS_DESC,
          `A descrição deve ter no máximo ${MAX_PODE_OUTROS_DESC} caracteres.`,
        )
        .optional()
        .transform((valor) => (valor === undefined || valor === '' ? undefined : valor)),

      /** Campo 9 — precisa de mudança no Sistema de Gestão? (Sim/Não) */
      necessitaMudancaSg: z.boolean({
        required_error: 'Responda ao desdobramento de mudança no SG.',
        invalid_type_error: 'Responda ao desdobramento de mudança no SG.',
      }),
    })
    .superRefine((valores, ctx) => {
      // A descrição do campo 8 é a ÚNICA condicional da etapa 2. Os campos 5 e 6
      // são obrigatórios pelo próprio schema — não há trilha que os dispense.
      if (
        exigePodeOutrosProcessosDesc(valores.podeOutrosProcessos) &&
        !valores.podeOutrosProcessosDesc
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['podeOutrosProcessosDesc'],
          message: 'Descreva onde mais pode ocorrer.',
        });
      }
    })
    .transform((valores) => ({
      ...valores,
      // A causa raiz e as ações corretivas atravessam INTACTAS — o que o
      // responsável digitou tem de chegar ao banco. Só o resíduo do campo 8 é
      // descartado (a tela esconde a descrição ao trocar "Sim" por "Não", mas o
      // texto continua no estado do formulário).
      podeOutrosProcessosDesc: exigePodeOutrosProcessosDesc(valores.podeOutrosProcessos)
        ? valores.podeOutrosProcessosDesc
        : undefined,
    }));
}

/** Entrada já validada da etapa 1 (ação imediata + análise). */
export type EntradaAcaoImediata = z.infer<ReturnType<typeof criarAcaoImediataSchema>>;

/** Entrada já validada da etapa 2 (conclusão do tratamento). */
export type EntradaConclusaoTratamento = z.infer<
  ReturnType<typeof criarConclusaoTratamentoSchema>
>;
