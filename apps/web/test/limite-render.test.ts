import { describe, it, expect, beforeEach } from 'vitest';

import {
  MAX_RENDERS_SIMULTANEOS,
  adquirirVagaRender,
  liberarVagaRender,
  limparRenders,
} from '@/lib/limite-render';

/**
 * Testes TDD do semáforo de concorrência de render de PDF (@rnc/web,
 * lib/limite-render) — Fase C (DoS por exportação de PDF).
 *
 * `@react-pdf/renderer` renderiza no servidor e é caro; sem teto de concorrência,
 * um punhado de exportações simultâneas consome CPU/memória e derruba a app. O
 * semáforo concede até `MAX_RENDERS_SIMULTANEOS` vagas; além disso, `adquirirVaga`
 * devolve `false` e a rota responde 429/503. Concluir o render **libera a vaga**.
 *
 * O contador é de módulo (como o `Map` do rate-limit), então `limparRenders()`
 * roda no `beforeEach`: sem reset, um teste que deixa vagas ocupadas contamina os
 * demais. Cada caso ancora o valor booleano da concessão, não só a contagem.
 */

beforeEach(() => {
  limparRenders();
});

describe('semáforo de render de PDF', () => {
  it('permite até MAX_RENDERS_SIMULTANEOS renders simultâneos', () => {
    // A varredura não pode ser vazia: o teto é ao menos 1.
    expect(MAX_RENDERS_SIMULTANEOS).toBeGreaterThanOrEqual(1);

    const concedidas: boolean[] = [];
    for (let i = 0; i < MAX_RENDERS_SIMULTANEOS; i += 1) {
      concedidas.push(adquirirVagaRender());
    }

    // Todas as N primeiras vagas são concedidas.
    expect(concedidas).toHaveLength(MAX_RENDERS_SIMULTANEOS);
    expect(concedidas.every((concedida) => concedida === true)).toBe(true);
  });

  it('rejeita a (N+1)ª aquisição concorrente', () => {
    for (let i = 0; i < MAX_RENDERS_SIMULTANEOS; i += 1) {
      expect(adquirirVagaRender()).toBe(true);
    }

    // Com as N vagas ocupadas, a próxima é recusada (a rota vira 429/503).
    expect(adquirirVagaRender()).toBe(false);
  });

  it('libera a vaga ao concluir e permite adquirir de novo', () => {
    for (let i = 0; i < MAX_RENDERS_SIMULTANEOS; i += 1) {
      expect(adquirirVagaRender()).toBe(true);
    }
    // Cheio.
    expect(adquirirVagaRender()).toBe(false);

    // Um render terminou: devolve a vaga.
    liberarVagaRender();

    // Agora há exatamente UMA vaga livre — e só uma.
    expect(adquirirVagaRender()).toBe(true);
    expect(adquirirVagaRender()).toBe(false);
  });
});
