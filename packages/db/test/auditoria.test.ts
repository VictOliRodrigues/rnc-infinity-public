import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';

import { AcaoAuditoria, ErroAuditoria } from '@rnc/core/auditoria';

import { prisma } from '../src/cliente';
import { registrarAuditoria } from '../src/auditoria';

import { createPrismaMock, type DelegateMock, type PrismaMock } from './prisma-mock';

/**
 * Testes TDD do registro do log de auditoria (@rnc/db, src/auditoria) —
 * E8 · T8.1.
 *
 * `registrarAuditoria` é a **única** função do sistema que insere em
 * `LogAuditoria`. Não existe par de update/delete, e não vai existir: o log é
 * append-only nas duas camadas — no código, pela ausência da função; no banco,
 * pelo trigger que recusa `UPDATE` e `DELETE` (migration
 * `log_auditoria_append_only`).
 *
 * Três invariantes que os casos abaixo protegem:
 *
 * - **O cliente vem por PARÂMETRO, não do singleton.** É isso que permite à
 *   mesma função gravar dentro de uma `$transaction` (`tx`) e fora dela
 *   (`prisma`) — e é o que faz o log entrar na mesma transação da escrita que o
 *   originou. *Log que sobrevive a um rollback é pior que log nenhum.*
 * - **`rncId` é opcional e nasce `null` quando ausente.** Login e cadastros não
 *   pertencem a RNC nenhuma, e é o `null` que os mantém fora do histórico de
 *   qualquer documento (a consulta de T8.2 filtra por relação).
 * - **Segredo no `detalhe` LANÇA antes de gravar.** Uma senha em jsonb
 *   append-only é irreversível por construção — não há `UPDATE` que a remova.
 *
 * O Prisma vem do mock central `createPrismaMock()` (regra do reference doc
 * `rnc-db.md` — nunca mock inline). O mock **não mudou** para E8: o delegate
 * `logAuditoria` e o `$transaction` em callback existem desde E2/E4 exatamente
 * para este momento.
 */

vi.mock('../src/cliente', async () => {
  const { createPrismaMock } = await import('./prisma-mock');
  return { prisma: createPrismaMock() };
});

const singleton = prisma as unknown as PrismaMock;
const logDoSingleton = () => singleton.logAuditoria as unknown as DelegateMock;

/** Um cliente de transação independente do singleton — o `tx` do Prisma. */
let tx: PrismaMock;
const logDaTransacao = () => tx.logAuditoria as unknown as DelegateMock;

const ENTRADA_COMPLETA = {
  rncId: 'rnc-1',
  usuarioId: 'u-rgq',
  acao: AcaoAuditoria.RNC_CANCELADA,
  detalhe: { statusAnterior: 'ABERTA', justificativa: 'Aberta em duplicidade.' },
  ip: '10.0.0.7',
};

/** Primeiro argumento da primeira chamada de um mock, com guarda explícita. */
function primeiroArgumento<T>(mock: Mock): T {
  const chamada = mock.mock.calls[0];
  if (!chamada) {
    throw new Error('esperava ao menos uma chamada ao mock, e não houve nenhuma');
  }
  return chamada[0] as T;
}

beforeEach(() => {
  vi.clearAllMocks();
  tx = createPrismaMock();
});

describe('registrarAuditoria', () => {
  it('grava a linha do log com usuário, ação, detalhe e IP', async () => {
    await registrarAuditoria(tx, ENTRADA_COMPLETA);

    const argumento = primeiroArgumento<{ data: Record<string, unknown> }>(
      logDaTransacao().create as Mock,
    );

    // Os cinco campos de §7 (`criadoEm` é `@default(now())`). Sem o `ip` a
    // coluna é `NOT NULL` e a inserção estoura; sem o `usuarioId` a linha não
    // responde "quem", que é a primeira pergunta de qualquer auditoria.
    expect(argumento.data).toMatchObject({
      rncId: 'rnc-1',
      usuarioId: 'u-rgq',
      acao: AcaoAuditoria.RNC_CANCELADA,
      ip: '10.0.0.7',
    });
    expect(argumento.data.detalhe).toEqual({
      statusAnterior: 'ABERTA',
      justificativa: 'Aberta em duplicidade.',
    });
  });

  it('grava com rncId nulo quando a ação não é de RNC', async () => {
    await registrarAuditoria(tx, {
      usuarioId: 'u-admin',
      acao: AcaoAuditoria.LOGIN,
      detalhe: { username: 'admin' },
      ip: '10.0.0.9',
    });

    const argumento = primeiroArgumento<{ data: Record<string, unknown> }>(
      logDaTransacao().create as Mock,
    );

    // `null` **explícito**, não `undefined`: o histórico de T8.2 filtra por
    // relação (`rnc: { is: … }`), e é a ausência de relação que mantém login e
    // cadastros fora do histórico de qualquer documento.
    expect(argumento.data.rncId).toBeNull();
    expect(argumento.data.acao).toBe(AcaoAuditoria.LOGIN);
  });

  it('usa o cliente de transação recebido, não o singleton', async () => {
    await registrarAuditoria(tx, ENTRADA_COMPLETA);

    // É esta indireção que torna a atomicidade possível: quem escreve o log é o
    // MESMO cliente que fez o `updateMany`, então um rollback leva os dois. Uma
    // implementação que importasse `prisma` daqui gravaria o log numa transação
    // **própria**, que sobreviveria ao rollback da escrita que o originou.
    expect(logDaTransacao().create).toHaveBeenCalledTimes(1);
    expect(logDoSingleton().create).not.toHaveBeenCalled();
  });

  it('recusa detalhe com senha', async () => {
    // A guarda é `garantirSemSegredo` do core, chamada ANTES do `create`.
    // Ancorado por tipo: um `rejects.toThrow()` solto seria satisfeito por um
    // `TypeError` de implementação incompleta.
    await expect(
      registrarAuditoria(tx, {
        usuarioId: 'u-rgq',
        acao: AcaoAuditoria.SENHA_RESETADA,
        detalhe: { senha: 'x' },
        ip: '10.0.0.7',
      }),
    ).rejects.toThrow(ErroAuditoria);

    // E nada foi gravado: uma senha em jsonb append-only não tem como sair
    // depois — o trigger do banco recusa `UPDATE` e `DELETE`.
    expect(logDaTransacao().create).not.toHaveBeenCalled();
    expect(logDoSingleton().create).not.toHaveBeenCalled();
  });

  it('não expõe atualização nem exclusão do log', async () => {
    await registrarAuditoria(tx, ENTRADA_COMPLETA);

    // Append-only na camada de código: `registrarAuditoria` é a única porta, e
    // ela só insere. `update`/`updateMany` no delegate do log só poderiam ser
    // chamados por uma função que não existe — e não deve existir.
    expect(logDaTransacao().update).not.toHaveBeenCalled();
    expect(logDaTransacao().updateMany).not.toHaveBeenCalled();
    expect(logDaTransacao().upsert).not.toHaveBeenCalled();

    // O mock também não tem `delete`/`deleteMany`, de propósito (ver
    // `prisma-mock.ts`): um teste que precisasse deles estaria cobrindo algo que
    // não deveria existir.
    expect('delete' in logDaTransacao()).toBe(false);
  });
});
