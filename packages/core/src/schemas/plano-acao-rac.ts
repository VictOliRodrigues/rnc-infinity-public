/**
 * Schema Zod da conclusão de uma ação do plano do RAC (§7.4 do módulo) — E12.
 *
 * O responsável de uma linha do plano (imediata ou corretiva) marca a **própria
 * ação** como concluída. É a validação mais enxuta do sistema — só os dois ids
 * que identificam a linha (`racId` e `racAcaoId`). Não há campo de conteúdo:
 *
 * - **Quem concluiu e quando vêm do servidor** (a sessão e o relógio), como
 *   `canceladoPorId`/`canceladoEm` no cancelamento.
 * - O `strip` do `z.object` impede um `concluidaPorId` ou `concluidaEm` forjado
 *   de chegar ao `data` do Prisma por chamada direta da action.
 *
 * A autorização (é responsável por ≥1 ação em aberto) é `podeExecutarRac`; a
 * guarda **fina** — a linha exata, do dono, não concluída, RAC ainda em
 * tratamento — fica no `where` do `updateMany` do `@rnc/db`.
 *
 * O **path** de cada erro importa: é ele que sinaliza qual id faltou.
 */

import { z } from 'zod';

/**
 * Schema da conclusão de ação — só os dois ids.
 *
 * `racId` acompanha `racAcaoId` porque a action revalida a rota do RAC e monta a
 * trilha (`RAC_ACAO_CONCLUIDA`) apontando para ele — a linha do tempo é do
 * documento, não da ação isolada.
 */
export const concluirAcaoRacSchema = z.object({
  racId: z.string().trim().min(1, 'RAC inválido.'),
  racAcaoId: z.string().trim().min(1, 'Ação inválida.'),
});

/** Entrada já validada da conclusão de ação. */
export type EntradaConcluirAcaoRac = z.infer<typeof concluirAcaoRacSchema>;
