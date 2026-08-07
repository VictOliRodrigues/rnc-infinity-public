/**
 * Ponto de entrada de `@rnc/db`.
 *
 * O singleton do `PrismaClient` saiu daqui para `./cliente` em E4 · T4.1 — ver
 * a nota naquele arquivo sobre o ciclo de importação que a extração evita. Os
 * consumidores continuam importando `prisma` de `@rnc/db`, sem mudança.
 */
export { prisma } from './cliente';

// Acesso a dados por domínio.
export * from './rnc';

// Escritas do RAC: criação transacional (E11 · T11.1, trava 4712) e tratamento
// (E11 · T11.4/T11.5); verificação/encerramento, cancelamento e conclusão de ação
// (E12 · T12.1/T12.2). Todas deixam trilha desde a E12 (LogAuditoria.racId).
export * from './rac';

// Registro append-only do log de auditoria (E8 · T8.1). É a ÚNICA função que
// insere em `LogAuditoria`, e não existe par de update/delete — a imutabilidade
// é sustentada aqui pela ausência e no Postgres pelo trigger da migration
// `log_auditoria_append_only`.
export * from './auditoria';

// Reexporta os tipos e enums gerados pelo Prisma para os consumidores de @rnc/db.
// Disponível após `prisma generate`.
export * from '@prisma/client';
