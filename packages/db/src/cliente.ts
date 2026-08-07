import { PrismaClient } from '@prisma/client';

/**
 * PrismaClient singleton (reexportado por `@rnc/db`).
 *
 * Em desenvolvimento o Next.js recarrega os módulos a cada alteração (HMR),
 * o que criaria uma nova conexão a cada reload e esgotaria o pool. Guardamos a
 * instância no `globalThis` para reaproveitá-la entre reloads. Em produção há
 * uma única instância por processo.
 *
 * **Por que este arquivo existe separado de `index.ts`** (E4 · T4.1): a partir
 * de `src/rnc.ts`, o pacote passou a ter módulos internos que consomem o
 * cliente. Se eles o importassem de `./index` — que por sua vez reexporta
 * `./rnc` — haveria ciclo de importação, e o teste de `criarRnc` não teria um
 * alvo estável para o `vi.mock` (mockar o barrel apagaria a própria função sob
 * teste). Com o singleton em módulo próprio, `src/rnc.ts` importa `./cliente`,
 * o teste mocka `./cliente`, e `@rnc/db` continua exportando `prisma` como
 * sempre — nenhum consumidor muda.
 */
const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log:
      process.env.NODE_ENV === 'development'
        ? ['query', 'warn', 'error']
        : ['warn', 'error'],
  });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}
