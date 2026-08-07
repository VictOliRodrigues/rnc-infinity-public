/**
 * Mock centralizado do Prisma para as camadas consumidoras (@rnc/db).
 *
 * Exportado como subpath `@rnc/db/test/prisma-mock`. As server actions de
 * `apps/web` fazem `vi.mock('@rnc/db', () => ({ prisma: createPrismaMock() }))`
 * e asserem sobre os delegates daqui.
 *
 * Por que centralizado e não inline em cada teste (regra do reference doc
 * `rnc-db.md`): mock inline duplicado é a forma mais barata de os testes
 * divergirem do schema real sem ninguém perceber. Um lugar só para ajustar
 * quando um modelo ganhar campo ou método.
 *
 * **`delete`/`deleteMany` não existem aqui de propósito.** O escopo §9 e o
 * reference doc são explícitos: `Usuario` e `Setor` inativam, `Rnc` no máximo
 * vira `CANCELADA` e `LogAuditoria` é append-only. Nada no sistema apaga linha.
 * Um teste que precisasse de `delete` estaria cobrindo algo que não deveria
 * existir — melhor que ele nem compile.
 */

import { vi } from 'vitest';

/** Métodos de leitura/escrita que os delegates expõem nos testes. */
export type DelegateMock = {
  findUnique: ReturnType<typeof vi.fn>;
  findUniqueOrThrow: ReturnType<typeof vi.fn>;
  findFirst: ReturnType<typeof vi.fn>;
  findMany: ReturnType<typeof vi.fn>;
  create: ReturnType<typeof vi.fn>;
  update: ReturnType<typeof vi.fn>;
  /**
   * Escrita condicional — a **guarda otimista de estado** (E6).
   *
   * `update` casa por chave única e grava sempre; `updateMany` aceita o estado
   * esperado dentro do `where` (`{ id, status }`, e na tratativa também
   * `responsavelId`) e devolve `{ count }`. É a diferença entre gravar e gravar
   * *se nada mudou*: entre ler a RNC para autorizar e escrever, outro request
   * pode ter redesignado o responsável, e sem essa condição um envio atrasado
   * sobrescreveria a designação nova em silêncio. `count === 1` é o que a camada
   * de dados converte em `true`; `count === 0` vira mensagem, nunca sucesso.
   *
   * Está no delegate genérico (e não só em `rnc`) porque o mock espelha a forma
   * do `PrismaClient`, não o uso de um modelo específico.
   */
  updateMany: ReturnType<typeof vi.fn>;
  upsert: ReturnType<typeof vi.fn>;
  count: ReturnType<typeof vi.fn>;
};

function criarDelegate(): DelegateMock {
  return {
    findUnique: vi.fn(),
    findUniqueOrThrow: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
    upsert: vi.fn(),
    count: vi.fn(),
  };
}

export type PrismaMock = {
  usuario: DelegateMock;
  setor: DelegateMock;
  rnc: DelegateMock;
  logAuditoria: DelegateMock;
  // RAC (E11 · T11.1): os dois modelos novos, na MESMA forma dos demais. `rac`
  // é asserido por `test/rac.test.ts` (numeração transacional) e por
  // `apps/web/test/consulta-rac.test.ts` (lista de RAC originados).
  rac: DelegateMock;
  racAcao: DelegateMock;
  $transaction: ReturnType<typeof vi.fn>;
  /**
   * SQL cru sem retorno de linhas. Existe por causa da **trava de numeração**
   * (E4 · T4.1): `pg_advisory_xact_lock` não tem equivalente na API tipada do
   * Prisma, e é ela que impede dois envios simultâneos receberem o mesmo número
   * depois de a pessoa já ter assinado.
   *
   * É chamado como *tagged template*, então a `vi.fn()` recebe
   * `(trechos, ...valores)` — o que permite asserir tanto o SQL quanto o ano.
   */
  $executeRaw: ReturnType<typeof vi.fn>;
  /** Par de `$executeRaw`, por simetria: SQL cru que devolve linhas. */
  $queryRaw: ReturnType<typeof vi.fn>;
  $disconnect: ReturnType<typeof vi.fn>;
};

/**
 * Cria um `PrismaClient` falso com os seis modelos do schema (E11 · T11.1
 * acrescentou `rac` e `racAcao` aos quatro do RNC).
 *
 * `$transaction` já vem configurado nas duas formas que o Prisma aceita:
 * - **callback** — recebe o PRÓPRIO mock como `tx`, então `tx.rnc.create(...)`
 *   e `prisma.rnc.create(...)` registram na mesma `vi.fn()`. É o que permite
 *   asserir a escrita transacional (numeração em T4.1, estado + log em T8.1)
 *   sem montar um segundo mock para dentro da transação;
 * - **array** — resolve com `Promise.all`.
 *
 * Cada chamada devolve uma instância nova e independente.
 */
export function createPrismaMock(): PrismaMock {
  const mock: PrismaMock = {
    usuario: criarDelegate(),
    setor: criarDelegate(),
    rnc: criarDelegate(),
    logAuditoria: criarDelegate(),
    rac: criarDelegate(),
    racAcao: criarDelegate(),
    $transaction: vi.fn(),
    $executeRaw: vi.fn(),
    $queryRaw: vi.fn(),
    $disconnect: vi.fn(),
  };

  mock.$transaction.mockImplementation(async (argumento: unknown) => {
    if (typeof argumento === 'function') {
      return (argumento as (tx: PrismaMock) => unknown)(mock);
    }
    return Promise.all(argumento as readonly unknown[]);
  });

  return mock;
}
