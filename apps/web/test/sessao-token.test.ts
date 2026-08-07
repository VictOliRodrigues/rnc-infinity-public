import { describe, it, expect, vi, afterEach } from 'vitest';

import {
  criarAssinador,
  nomeCookieSessao,
  opcoesCookieSessao,
} from '@/lib/sessao-token';

/**
 * Testes TDD do assinador do token de sessão (@rnc/web, lib/sessao-token).
 *
 * O cookie `rnc_sessao` carrega apenas `{ sub, iat, exp }` assinado com
 * HMAC-SHA256 (`SESSION_SECRET`). Papel, setor e `ativo` NÃO vão no token —
 * vêm do banco em `exigirSessao()`. Portanto o que precisa ser inviolável aqui
 * é: (a) só valida o que este segredo assinou, (b) qualquer adulteração cai,
 * (c) token vencido não vale, (d) entrada malformada devolve `null` em vez de
 * derrubar o request (o middleware roda em toda navegação).
 *
 * `verificar` NUNCA lança: assinatura inválida, segredo errado, string
 * malformada e token vencido devolvem `null`. Quem lança é `criarAssinador`,
 * e só na configuração (segredo curto demais) — falha explícita no boot vale
 * mais do que uma sessão fraca em produção.
 *
 * Determinismo: o instante `agora` é sempre injetado em `verificar(token,
 * agora)`; nenhum teste lê o relógio. Todas as datas têm offset explícito
 * (`-03:00`), então independem do fuso do host.
 */

// O Vitest iça este bloco acima dos imports: o módulo de produção cria uma
// instância a partir de `SESSION_SECRET` no topo do arquivo, e o Vitest não
// carrega o `.env` do monorepo. Sem isto o import falharia antes do primeiro
// teste rodar. O valor aqui é irrelevante — os testes usam os segredos abaixo.
vi.hoisted(() => {
  process.env.SESSION_SECRET = 'segredo-de-sessao-apenas-para-teste-0000';
  process.env.SESSION_COOKIE_SECURE = 'false';
});

/** Dois segredos distintos, ambos acima do mínimo de 16 caracteres. */
const SEGREDO = 'segredo-de-sessao-para-teste-0001';
const OUTRO_SEGREDO = 'segredo-de-sessao-para-teste-0002';

/** Emissão e vencimento fixos: 8 horas de sessão, com offset explícito. */
const EMISSAO = new Date('2026-07-20T14:00:00-03:00');
const VENCIMENTO = new Date('2026-07-20T22:00:00-03:00');

/** Payload padrão dos testes — o mesmo formato que o cookie carrega. */
const PAYLOAD = {
  sub: 'u1',
  iat: EMISSAO.getTime(),
  exp: VENCIMENTO.getTime(),
};

/** Instante seguro para verificar um token válido (metade da janela). */
const DURANTE_A_SESSAO = new Date('2026-07-20T18:00:00-03:00');

/** Decodifica um payload base64url para o objeto que ele carrega. */
function decodificar(payloadCodificado: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(payloadCodificado, 'base64url').toString('utf8'));
}

/** Codifica um objeto de payload em base64url. */
function codificar(payload: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

/** Quebra o token nas suas duas partes, falhando cedo se o formato mudar. */
function partesDoToken(token: string): { payload: string; assinatura: string } {
  const partes = token.split('.');
  if (partes.length !== 2 || !partes[0] || !partes[1]) {
    throw new Error(`token fora do formato "<payload>.<assinatura>": ${token}`);
  }
  return { payload: partes[0], assinatura: partes[1] };
}

describe('criarAssinador — assinatura e verificação do token de sessão', () => {
  it('verifica um token que ele mesmo assinou', async () => {
    const assinador = criarAssinador(SEGREDO);

    const token = await assinador.assinar(PAYLOAD);
    const payload = await assinador.verificar(token, DURANTE_A_SESSAO);

    // Formato acordado: "<payloadBase64url>.<assinaturaBase64url>".
    expect(token.split('.')).toHaveLength(2);
    expect(payload).not.toBeNull();
    expect(payload?.sub).toBe('u1');
    expect(payload?.iat).toBe(EMISSAO.getTime());
    expect(payload?.exp).toBe(VENCIMENTO.getTime());
  });

  it('recusa token com o payload adulterado', async () => {
    const assinador = criarAssinador(SEGREDO);
    const token = await assinador.assinar(PAYLOAD);
    const { payload: payloadCodificado, assinatura } = partesDoToken(token);

    // Adulteração REALISTA — o ataque que importa: trocar o `sub` para se
    // passar por outro usuário, mantendo a assinatura original. Não basta
    // corromper caracteres soltos: isso quebraria o base64/JSON e cairia no
    // caminho de "entrada malformada" (já coberto no caso `recusa string
    // malformada`), sem nunca chegar à comparação do HMAC — o teste passaria
    // por um motivo diferente do que o nome anuncia.
    const payloadAdulterado = codificar({ ...decodificar(payloadCodificado), sub: 'u2' });
    const tokenAdulterado = `${payloadAdulterado}.${assinatura}`;

    // Controle 1: o payload adulterado é base64url + JSON perfeitamente
    // válidos. A ÚNICA razão possível para a recusa é o HMAC não bater.
    expect(decodificar(payloadAdulterado)).toMatchObject({ sub: 'u2', exp: PAYLOAD.exp });
    expect(tokenAdulterado).not.toBe(token);

    const resultado = await assinador.verificar(tokenAdulterado, DURANTE_A_SESSAO);
    expect(resultado).toBeNull();

    // Controle 2: o token intacto continua válido no mesmo instante — prova
    // que o `null` acima veio da adulteração e não de outra causa.
    const controle = await assinador.verificar(token, DURANTE_A_SESSAO);
    expect(controle?.sub).toBe('u1');
  });

  it('recusa token assinado com outro segredo', async () => {
    const assinadorLegitimo = criarAssinador(SEGREDO);
    const assinadorIntruso = criarAssinador(OUTRO_SEGREDO);

    const tokenIntruso = await assinadorIntruso.assinar(PAYLOAD);

    const resultado = await assinadorLegitimo.verificar(tokenIntruso, DURANTE_A_SESSAO);

    expect(resultado).toBeNull();

    // Controle: o mesmo payload assinado com o segredo certo passa.
    const tokenLegitimo = await assinadorLegitimo.assinar(PAYLOAD);
    const controle = await assinadorLegitimo.verificar(tokenLegitimo, DURANTE_A_SESSAO);
    expect(controle?.sub).toBe('u1');
  });

  it('recusa token vencido', async () => {
    const assinador = criarAssinador(SEGREDO);
    const token = await assinador.assinar(PAYLOAD);

    const umMilissegundoDepois = new Date(VENCIMENTO.getTime() + 1);
    const exatamenteNoVencimento = new Date(VENCIMENTO.getTime());

    expect(await assinador.verificar(token, umMilissegundoDepois)).toBeNull();
    // `agora >= exp` já é expirado: o vencimento em ponto não vale.
    expect(await assinador.verificar(token, exatamenteNoVencimento)).toBeNull();
  });

  it('aceita token um milissegundo antes de vencer', async () => {
    const assinador = criarAssinador(SEGREDO);
    const token = await assinador.assinar(PAYLOAD);

    const umMilissegundoAntes = new Date(VENCIMENTO.getTime() - 1);
    const payload = await assinador.verificar(token, umMilissegundoAntes);

    expect(payload).not.toBeNull();
    expect(payload?.sub).toBe('u1');
    expect(payload?.exp).toBe(VENCIMENTO.getTime());
  });

  it('recusa string malformada', async () => {
    const assinador = criarAssinador(SEGREDO);

    const entradasInvalidas = [
      'lixo-sem-ponto',
      '',
      '.',
      'apenas-payload.',
      '.apenas-assinatura',
      'AAAA.BBBB',
      'a.b.c',
    ];

    for (const entrada of entradasInvalidas) {
      // `verificar` roda no middleware a cada navegação: precisa devolver
      // `null` em vez de lançar, senão um cookie corrompido derruba o site.
      const resultado = await assinador.verificar(entrada, DURANTE_A_SESSAO);
      expect(resultado).toBeNull();
    }
  });

  it('recusa segredo com 16..31 caracteres no boot (piso de 32)', () => {
    // O piso subiu de 16 para 32 no endurecimento para exposição pública: com a
    // aplicação na internet, um segredo curto de HMAC vira alvo de força bruta.
    // Falha explícita de configuração — melhor não subir do que servir sessões
    // assinadas por um segredo trivial de adivinhar.
    expect(() => criarAssinador('')).toThrow();
    expect(() => criarAssinador('curto')).toThrow();
    expect(() => criarAssinador('x'.repeat(16))).toThrow();
    expect(() => criarAssinador('x'.repeat(24))).toThrow();
    // Um a menos que o piso ainda é recusado — prova que o corte é em 32.
    expect(() => criarAssinador('x'.repeat(31))).toThrow();
  });

  it('aceita segredo com 32 caracteres ou mais', () => {
    // Limite aceito: exatamente 32 caracteres, e qualquer valor acima.
    expect(() => criarAssinador('x'.repeat(32))).not.toThrow();
    expect(() => criarAssinador(SEGREDO)).not.toThrow(); // 33 caracteres
  });
});

/**
 * Modo `secure` e nome do cookie (Fase A — bloqueadores de go-live público).
 *
 * O cookie de sessão precisa de duas mudanças para viver na internet:
 *
 * - **`secure` com fail-safe em produção.** Hoje `secure` sai puro de
 *   `SESSION_COOKIE_SECURE === 'true'`; a variável ausente valia `false`, o que é
 *   correto na LAN/HTTP (T10.2) mas perigoso exposto: um esquecimento serviria o
 *   cookie sem `Secure` sobre a internet. `NODE_ENV === 'production'` liga o
 *   `Secure` sozinho, mesmo sem a variável.
 * - **Nome `__Host-rnc_sessao` no modo secure.** O prefixo `__Host-` é uma trava
 *   do navegador: só aceita o cookie com `Secure`, `Path=/` e sem `Domain`, e o
 *   descarta sobre HTTP. Por isso o nome acompanha o modo — `__Host-rnc_sessao`
 *   quando secure, `rnc_sessao` (o simples da LAN) quando não.
 *
 * `opcoesCookieSessao()` e `nomeCookieSessao()` leem o ambiente a cada chamada, e
 * cada caso `stub`a `NODE_ENV`/`SESSION_COOKIE_SECURE`; o `afterEach` desfaz os
 * stubs para não contaminar os demais testes do arquivo.
 */
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('opcoesCookieSessao e nomeCookieSessao — modo secure', () => {
  it('secure é true em produção mesmo sem SESSION_COOKIE_SECURE (fail-safe)', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('SESSION_COOKIE_SECURE', ''); // variável ausente / não definida como 'true'

    // Fail-safe: na internet, a ausência da variável NÃO pode significar cookie
    // sem `Secure`. Em produção o `Secure` liga sozinho.
    expect(opcoesCookieSessao().secure).toBe(true);
  });

  it('secure é false em desenvolvimento quando a variável não é "true"', () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('SESSION_COOKIE_SECURE', 'false');

    // Caminho LAN/HTTP (T10.2): sem HTTPS, `Secure` descartaria o cookie em
    // silêncio e quebraria o login sem mensagem de erro.
    expect(opcoesCookieSessao().secure).toBe(false);
  });

  it('secure é true fora de produção quando SESSION_COOKIE_SECURE="true"', () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('SESSION_COOKIE_SECURE', 'true');

    // A variável explícita continua valendo — é como se liga o HTTPS na LAN.
    expect(opcoesCookieSessao().secure).toBe(true);
  });

  it('o nome do cookie vira __Host-rnc_sessao quando secure', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('SESSION_COOKIE_SECURE', 'true');

    // Par obrigatório com o modo inseguro abaixo: o nome é DERIVADO do modo, não
    // uma constante fixa. `__Host-` exige `Secure` + `Path=/` + sem `Domain`.
    expect(opcoesCookieSessao().secure).toBe(true);
    expect(nomeCookieSessao()).toBe('__Host-rnc_sessao');
  });

  it('o nome do cookie é rnc_sessao no modo inseguro', () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('SESSION_COOKIE_SECURE', 'false');

    // Sem `Secure`, o `__Host-` seria descartado pelo navegador: no modo inseguro
    // o nome continua o simples da LAN.
    expect(opcoesCookieSessao().secure).toBe(false);
    expect(nomeCookieSessao()).toBe('rnc_sessao');
  });
});
