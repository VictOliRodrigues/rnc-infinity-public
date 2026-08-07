import { describe, it, expect, vi, beforeEach } from 'vitest';

import { AcaoAuditoria } from '@rnc/core';

import { IP_DESCONHECIDO, carimboAuditoria, ipDaRequisicao } from '@/lib/auditoria';

/**
 * Testes TDD do carimbo de auditoria da web (@rnc/web, lib/auditoria) —
 * E8 · T8.1, **contrato reescrito na Fase B** (endurecimento para VPS + Traefik).
 *
 * §7 define a coluna `ip` do `LogAuditoria`, e ela é **`NOT NULL`**. Como o
 * endereço vem de cabeçalho HTTP, ele pode simplesmente não existir — em
 * chamada local, em teste, atrás de um proxy mal configurado. `ipDaRequisicao`
 * é a fronteira que garante que a inserção nunca falhe por causa disso.
 *
 * **O contrato MUDOU de propósito: leftmost → rightmost.** O Caddy do repo (LAN)
 * **sobrescrevia** o `X-Forwarded-For` com o IP do peer, então o *primeiro*
 * endereço era confiável. No Coolify, o **Traefik anexa** o IP observado ao FINAL
 * da cadeia (`header_up ... {remote_host}` com `+`), e qualquer valor que o
 * cliente tenha pré-injetado fica ANTES. Ler o *primeiro* passaria a gravar o que
 * o cliente forjou; a leitura correta, com **um** proxy confiável, é o **último**
 * endereço.
 *
 * Duas coisas que o novo contrato fixa:
 *
 * - **Pega o ÚLTIMO endereço do `x-forwarded-for`** (o hop do Traefik). Uma cadeia
 *   de um só endereço devolve esse endereço.
 * - **O ramo `x-real-ip` foi REMOVIDO.** Só `x-forwarded-for` → `IP_DESCONHECIDO`.
 *   Nunca devolve string vazia: um `''` gravado pareceria endereço registrado.
 *
 * **O cabeçalho é evidência, não identidade.** Quem fala direto com a aplicação o
 * forja à vontade; ele só passa a valer atrás do proxy. Quem responde "quem fez"
 * é o `usuarioId`, que sai da sessão e é conferido no banco a cada request.
 */

const { cabecalhos } = vi.hoisted(() => {
  const mapa = new Map<string, string>();

  return {
    cabecalhos: {
      get(nome: string): string | null {
        return mapa.get(nome.toLowerCase()) ?? null;
      },
      definir(nome: string, valor: string): void {
        mapa.set(nome.toLowerCase(), valor);
      },
      zerar(): void {
        mapa.clear();
      },
    },
  };
});

vi.mock('next/headers', () => ({
  headers: async () => cabecalhos,
}));

beforeEach(() => {
  vi.clearAllMocks();
  cabecalhos.zerar();
});

describe('ipDaRequisicao — último endereço do x-forwarded-for (1 proxy confiável)', () => {
  it('pega o último endereço do x-forwarded-for', async () => {
    cabecalhos.definir('x-forwarded-for', '8.8.8.8, 10.0.0.5');

    // Com um proxy só (Traefik), o cliente é o que o proxy ANEXOU ao final da
    // cadeia; os anteriores são o que ele mesmo mandou. Pegar o primeiro
    // registraria o valor forjado pelo cliente.
    await expect(ipDaRequisicao()).resolves.toBe('10.0.0.5');
  });

  it('devolve o próprio endereço numa cadeia de um só', async () => {
    cabecalhos.definir('x-forwarded-for', '203.0.113.9');

    // Modo reescrita/1 hop: um único endereço é ao mesmo tempo o primeiro e o
    // último — o contrato precisa devolvê-lo.
    await expect(ipDaRequisicao()).resolves.toBe('203.0.113.9');
  });

  it('não grava o XFF forjado pelo cliente (fica antes do hop do proxy)', async () => {
    // O cliente injeta `1.2.3.4` como primeiro; o Traefik anexa o IP real ao
    // final. A leitura rightmost devolve o real, nunca o forjado.
    cabecalhos.definir('x-forwarded-for', '1.2.3.4, 198.51.100.23');

    const ip = await ipDaRequisicao();

    expect(ip).toBe('198.51.100.23');
    expect(ip).not.toBe('1.2.3.4');
  });

  it('cai em desconhecido quando não há x-forwarded-for', async () => {
    // A coluna é `NOT NULL` (§7): sem fallback, a inserção do log estouraria e
    // derrubaria a transação da escrita que o originou — o login deixaria de
    // funcionar por causa do log.
    await expect(ipDaRequisicao()).resolves.toBe(IP_DESCONHECIDO);
    expect(IP_DESCONHECIDO).not.toBe('');
  });

  it('ignora x-real-ip (ramo removido no novo contrato)', async () => {
    // O ramo `x-real-ip` SAIU: atrás do Traefik ele não é a fonte de verdade, e
    // mantê-lo reabriria um caminho de IP não vindo do hop confiável. Sem
    // `x-forwarded-for`, cai direto no marcador — nunca no `x-real-ip`.
    cabecalhos.definir('x-real-ip', '192.168.15.40');

    const ip = await ipDaRequisicao();

    expect(ip).toBe(IP_DESCONHECIDO);
    expect(ip).not.toBe('192.168.15.40');
  });

  it('nunca devolve string vazia (cabeçalho presente mas em branco)', async () => {
    cabecalhos.definir('x-forwarded-for', '  ');

    // Um cabeçalho presente mas em branco é o caso que um `?? 'desconhecido'` cru
    // deixaria passar: `''` não é `null`, e a coluna guardaria um endereço que
    // parece registrado e não é.
    const ip = await ipDaRequisicao();

    expect(ip).toBe(IP_DESCONHECIDO);
    expect(ip.trim()).not.toBe('');
  });

  it('descarta espaços em volta do último endereço', async () => {
    cabecalhos.definir('x-forwarded-for', '  1.2.3.4 ,  198.51.100.23 ');

    await expect(ipDaRequisicao()).resolves.toBe('198.51.100.23');
  });
});

describe('carimboAuditoria', () => {
  it('monta a entrada com usuário, ação, detalhe e IP da requisição', async () => {
    // Um endereço só: o último da cadeia é ele mesmo.
    cabecalhos.definir('x-forwarded-for', '10.0.0.7');

    const carimbo = await carimboAuditoria('u-rgq', AcaoAuditoria.RNC_CANCELADA, {
      statusAnterior: 'ABERTA',
    });

    // É esta a carga que desce até `@rnc/db` e entra na transação da escrita.
    // `rncId` **não** vem daqui: quem o conhece é a própria escrita.
    expect(carimbo).toEqual({
      usuarioId: 'u-rgq',
      acao: AcaoAuditoria.RNC_CANCELADA,
      detalhe: { statusAnterior: 'ABERTA' },
      ip: '10.0.0.7',
    });
  });

  it('aceita detalhe vazio sem inventar conteúdo', async () => {
    const carimbo = await carimboAuditoria('u-admin', AcaoAuditoria.LOGIN);

    // Ação sem antes/depois (login) é caso legítimo: o fato de ter acontecido já
    // é o registro. Um detalhe fabricado seria ruído numa tabela append-only.
    expect(carimbo.detalhe).toEqual({});
    expect(carimbo.acao).toBe(AcaoAuditoria.LOGIN);
    expect(carimbo.ip).toBe(IP_DESCONHECIDO);
  });
});
