/**
 * Enums compartilhados do domínio do Sistema de RNC.
 *
 * Fonte de verdade única: estes enums são replicados **idênticos** no
 * `schema.prisma` de `@rnc/db`. O Prisma grava o *nome* do membro no banco,
 * portanto o valor de cada membro precisa ser igual ao seu nome
 * (ex.: `ABERTA = 'ABERTA'`) para que os dois lados casem. Os testes de
 * `test/enums.test.ts` fixam essa invariante, e
 * `apps/web/test/enums-interop.test.ts` compara este arquivo com o enum que o
 * Prisma **efetivamente gerou** — é lá que a divergência entre os dois arquivos
 * é pega, e não mais só por leitura atenta.
 *
 * **Por que `const` object + `type` derivado, e não `enum` do TypeScript:**
 * esta é exatamente a forma que o client do Prisma emite para os enums do
 * schema (`export const Papel = {…}` + `type Papel = (typeof Papel)[keyof typeof Papel]`).
 * Igualar a forma faz os dois lados serem o *mesmo* union de literais, mutuamente
 * atribuível. `enum` do TypeScript é tipo **nominal**: um union de literais não
 * entra num `enum`, então todo dado que vem do banco era recusado na fronteira
 * banco → domínio e o `pnpm --filter @rnc/web build` quebrava. **Não trocar de
 * volta por `enum`** — é escolha de interoperabilidade, não de estilo.
 *
 * O par `const` + `type` de mesmo nome é declaration merging legítimo:
 * `Papel.RGQ` continua valendo como valor e `Papel` continua valendo como tipo.
 * O que se perde é usar um membro em posição de tipo (`p: Papel.RGQ`), que o
 * sistema não usa em lugar nenhum.
 *
 * Referência: escopo seção 7 (Modelo de dados / Enums).
 */

/** Perfis de acesso (escopo seção 2). Vários RGQ podem coexistir. */
export const Papel = {
  COMUM: 'COMUM',
  LIDER_SETOR: 'LIDER_SETOR',
  RGQ: 'RGQ',
} as const;
export type Papel = (typeof Papel)[keyof typeof Papel];

/**
 * Estados do ciclo de vida do RNC (escopo seção 3).
 * Todo caminho termina em estado fechado — **não existe reabertura**.
 * EFICAZ, INEFICAZ e CANCELADA são terminais (sem saída).
 */
export const StatusRnc = {
  ABERTA: 'ABERTA',
  EM_TRATATIVA: 'EM_TRATATIVA',
  AGUARDANDO_VERIFICACAO: 'AGUARDANDO_VERIFICACAO',
  ENCERRADA_EFICAZ: 'ENCERRADA_EFICAZ',
  ENCERRADA_INEFICAZ: 'ENCERRADA_INEFICAZ',
  CANCELADA: 'CANCELADA',
} as const;
export type StatusRnc = (typeof StatusRnc)[keyof typeof StatusRnc];

/** Tipos de não conformidade do FOR 004 (múltipla escolha na abertura). */
export const TipoNaoConformidade = {
  PRODUTO_SERVICO: 'PRODUTO_SERVICO',
  PROVEDORES_EXTERNOS: 'PROVEDORES_EXTERNOS',
  RECLAMACAO_CLIENTES: 'RECLAMACAO_CLIENTES',
  FALHA_PROCESSOS_INTERNOS: 'FALHA_PROCESSOS_INTERNOS',
} as const;
export type TipoNaoConformidade =
  (typeof TipoNaoConformidade)[keyof typeof TipoNaoConformidade];

/** Disposições da tratativa (múltipla escolha; OUTRO exige texto livre). */
export const Disposicao = {
  CORRECAO: 'CORRECAO',
  DEVOLUCAO_FORNECEDOR: 'DEVOLUCAO_FORNECEDOR',
  RETORNO_SUSPENSAO_SERVICOS: 'RETORNO_SUSPENSAO_SERVICOS',
  INFORMACAO_CLIENTE: 'INFORMACAO_CLIENTE',
  OUTRO: 'OUTRO',
} as const;
export type Disposicao = (typeof Disposicao)[keyof typeof Disposicao];

// ─────────────────────────── Enums do RAC (FOR 005) — E11 · T11.1 ───────────────────────────
//
// Mesma forma `const object as const` dos quatro do RNC, e replicados IDÊNTICOS
// no `schema.prisma`. Referência: escopo do módulo RAC §10 (Modelo de dados /
// Enums). A sincronia com o client gerado é cobrada por
// `apps/web/test/enums-interop.test.ts`, que passa a comparar SETE enums.

/**
 * Estados do ciclo de vida do RAC (escopo do módulo RAC §4 e §10).
 * Como o RNC, todo caminho termina em estado fechado — **não existe reabertura**;
 * reprovar na verificação **encadeia** um novo RAC (Nova Ação), não reabre este.
 * ENCERRADO_EFICAZ, ENCERRADO_INEFICAZ e CANCELADO são terminais.
 */
export const StatusRac = {
  ABERTO: 'ABERTO',
  EM_TRATAMENTO: 'EM_TRATAMENTO',
  AGUARDANDO_VERIFICACAO: 'AGUARDANDO_VERIFICACAO',
  ENCERRADO_EFICAZ: 'ENCERRADO_EFICAZ',
  ENCERRADO_INEFICAZ: 'ENCERRADO_INEFICAZ',
  CANCELADO: 'CANCELADO',
} as const;
export type StatusRac = (typeof StatusRac)[keyof typeof StatusRac];

/**
 * Forma de detecção da não conformidade (FOR 005, escolha única).
 * `REGISTRO_SAIDAS_NAO_CONFORMES` é a forma que acende o vínculo com o RNC (§7.1
 * / §8); as demais são as origens de um RAC aberto direto (auditoria, análise de
 * desempenho, processo ou outros).
 */
export const FormaDeteccao = {
  AUDITORIA_INTERNA: 'AUDITORIA_INTERNA',
  AUDITORIA_EXTERNA: 'AUDITORIA_EXTERNA',
  REGISTRO_SAIDAS_NAO_CONFORMES: 'REGISTRO_SAIDAS_NAO_CONFORMES',
  ANALISE_DESEMPENHO: 'ANALISE_DESEMPENHO',
  PROCESSO: 'PROCESSO',
  OUTROS: 'OUTROS',
} as const;
export type FormaDeteccao = (typeof FormaDeteccao)[keyof typeof FormaDeteccao];

/**
 * Tipo de ação do plano do RAC (campos 3 e 6 do FOR 005).
 * `IMEDIATA` é a contenção (campo 3); `CORRETIVA` é a que elimina a causa raiz
 * (campo 6). Distingue as linhas de `RacAcao` sem uma tabela por tipo.
 */
export const TipoAcaoRac = {
  IMEDIATA: 'IMEDIATA',
  CORRETIVA: 'CORRETIVA',
} as const;
export type TipoAcaoRac = (typeof TipoAcaoRac)[keyof typeof TipoAcaoRac];
