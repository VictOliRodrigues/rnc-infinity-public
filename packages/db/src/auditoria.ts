import type { Prisma } from '@prisma/client';
import { garantirSemSegredo, type AcaoAuditoria, type DetalheAuditoria } from '@rnc/core/auditoria';

/**
 * Registro do log de auditoria (E8 · T8.1) — a **única** função do sistema que
 * insere em `LogAuditoria`.
 *
 * Escopo §9 exige log **imutável**. A imutabilidade é sustentada em duas
 * camadas, e as duas importam por razões diferentes:
 *
 * 1. **No banco**, pela migration `log_auditoria_append_only`: uma função
 *    `plpgsql` mais um trigger `BEFORE UPDATE OR DELETE` que levantam exceção.
 *    É a garantia que o auditor consegue verificar sem ler uma linha de código —
 *    e a única que vale contra quem alcança o Postgres por fora da aplicação.
 * 2. **No código**, pela ausência: não existe função de update nem de delete
 *    para esta tabela, e não vai existir. `test/prisma-mock.ts` também não tem
 *    `delete`/`deleteMany`, de propósito.
 *
 * **O cliente vem por parâmetro, não do singleton.** É a indireção que permite à
 * mesma função gravar dentro de uma `$transaction` (recebendo `tx`) e fora dela
 * (recebendo `prisma`) — e é ela que faz o log entrar na **mesma transação da
 * escrita que o originou**. Um `import { prisma }` aqui dentro gravaria o log
 * numa transação própria, que sobreviveria ao rollback da escrita: *log que
 * sobrevive a um rollback é pior que log nenhum.*
 *
 * Por não depender do singleton, este módulo é exportado também como subpath
 * **`@rnc/db/auditoria`** — e é por ele que `apps/web` o importa nas três
 * actions que escrevem fora de `@rnc/db` (login, setores e usuários). O barrel
 * continua reexportando tudo; o subpath existe para que um
 * `vi.mock('@rnc/db', …)` de teste possa substituir o `prisma` **sem** trocar
 * também a função que grava o log, que é justamente o que os casos observam.
 */

/**
 * Uma linha do log, na forma que o Prisma aceita.
 *
 * `detalhe` é `InputJsonValue` (e não `Record<string, unknown>`) porque é o tipo
 * que o `Json` do Prisma exige; a conversão acontece num ponto só, dentro de
 * `registrarAuditoria`, depois de `garantirSemSegredo` ter aprovado o conteúdo.
 */
type DadosLog = {
  rncId: string | null;
  /** Trilha do RAC (E12) — anulável, mutuamente exclusivo com `rncId`. */
  racId: string | null;
  usuarioId: string;
  acao: string;
  detalhe: Prisma.InputJsonValue;
  ip: string;
};

/**
 * Qualquer coisa que saiba inserir em `LogAuditoria`.
 *
 * Forma **estrutural**, e não `PrismaClient`: é o que faz `prisma` e o `tx` de
 * uma `$transaction` servirem igual, sem esta função precisar conhecer a
 * diferença — e é o que mantém a assinatura honesta sobre o que ela usa (um
 * `create`, e só).
 */
export type ClienteLog = {
  logAuditoria: {
    create: (args: { data: DadosLog }) => unknown;
  };
};

/**
 * O que a camada de cima descreve sobre a ação.
 *
 * `rncId` é **opcional**: login, criação de usuário e renomeação de setor não
 * pertencem a RNC nenhuma. Ausente, ele é gravado como `null` explícito — e é
 * esse `null` que os mantém fora do histórico de qualquer documento, porque a
 * consulta de T8.2 filtra por **relação presente** (`rnc: { is: … }`).
 */
export type EntradaAuditoria = {
  rncId?: string | null;
  /**
   * Trilha do RAC (E12 · T12.3): a linha aponta para o RAC em vez do RNC. Ausente,
   * é gravado como `null` explícito — e é esse `null` que o mantém fora do
   * histórico de qualquer RAC, porque a consulta filtra por relação presente. Uma
   * linha nunca traz `rncId` e `racId` ao mesmo tempo.
   */
  racId?: string | null;
  /** Quem fez — da sessão, nunca do cliente. */
  usuarioId: string;
  acao: AcaoAuditoria;
  /** O que mudou, em jsonb. Nunca contém senha nem hash. */
  detalhe: DetalheAuditoria;
  /** De onde — cabeçalho do proxy, com marcador legível quando não há. */
  ip: string;
};

/**
 * Grava uma linha no log de auditoria.
 *
 * @param cliente `prisma` ou o `tx` da transação que originou a escrita.
 * @throws `ErroAuditoria` quando o `detalhe` carrega chave de senha ou hash —
 *   **antes** de gravar. A verificação é a última defesa contra um vazamento que
 *   não teria conserto: o trigger de append-only recusa `UPDATE` e `DELETE`,
 *   então uma senha gravada aqui fica gravada para sempre.
 */
export async function registrarAuditoria(
  cliente: ClienteLog,
  entrada: EntradaAuditoria,
): Promise<void> {
  garantirSemSegredo(entrada.detalhe);

  await cliente.logAuditoria.create({
    data: {
      // `null` explícito, nunca `undefined`: no `data` do Prisma, `undefined`
      // significa "não informe este campo", e a coluna ficaria à mercê do
      // default — que não existe.
      rncId: entrada.rncId ?? null,
      racId: entrada.racId ?? null,
      usuarioId: entrada.usuarioId,
      acao: entrada.acao,
      detalhe: entrada.detalhe as Prisma.InputJsonValue,
      ip: entrada.ip,
    },
  });
}
