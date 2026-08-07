import { describe, it, expect } from 'vitest';

import { Papel } from '../../src/enums';
import { ErroAutorizacao, ehRgq, exigirPapel, podeAcessar } from '../../src/autenticacao/papeis';

/**
 * Testes TDD do guarda por perfil (@rnc/core, autenticacao/papeis).
 *
 * O escopo §6 dá poder de designar, verificar, cancelar e administrar cadastros
 * só ao RGQ; líder de setor **apenas enxerga mais** e usuário comum não passa de
 * suas próprias RNC. Aqui mora a decisão binária "este papel entra nesta rota?".
 *
 * A invariante de segurança é **negação por padrão**: quem decide é a lista de
 * permitidos, e lista vazia nega todo mundo — inclusive o RGQ. Um `includes`
 * invertido ou um `?? true` em algum ponto do caminho quebraria o caso 5, que
 * existe exatamente para isso.
 *
 * Cada regra é testada nos dois sentidos: o papel que **pode** e o papel que
 * **não pode**. `podeAcessar` responde (booleano, para a UI decidir o que
 * mostrar) e `exigirPapel` impõe (lança `ErroAutorizacao`, para o servidor
 * barrar de fato). Função pura: sem sessão, sem banco, sem mock.
 */

describe('podeAcessar', () => {
  it('RGQ acessa rota restrita ao RGQ', () => {
    const resultado = podeAcessar(Papel.RGQ, [Papel.RGQ]);

    expect(resultado).toBe(true);
  });

  it('líder de setor não acessa rota restrita ao RGQ', () => {
    const resultado = podeAcessar(Papel.LIDER_SETOR, [Papel.RGQ]);

    expect(resultado).toBe(false);
  });

  it('usuário comum não acessa rota restrita ao RGQ', () => {
    const resultado = podeAcessar(Papel.COMUM, [Papel.RGQ]);

    expect(resultado).toBe(false);
  });

  it('rota aberta a comum e líder aceita os dois papéis', () => {
    const permitidos = [Papel.COMUM, Papel.LIDER_SETOR] as const;

    const comum = podeAcessar(Papel.COMUM, permitidos);
    const lider = podeAcessar(Papel.LIDER_SETOR, permitidos);

    expect(comum).toBe(true);
    expect(lider).toBe(true);
  });

  it('lista vazia de papéis permitidos nega o acesso', () => {
    // Negação por padrão: nem o papel mais alto entra sem permissão explícita.
    const resultado = podeAcessar(Papel.RGQ, []);

    expect(resultado).toBe(false);
  });
});

describe('ehRgq', () => {
  it('ehRgq distingue o RGQ dos demais papéis', () => {
    expect(ehRgq(Papel.RGQ)).toBe(true);
    expect(ehRgq(Papel.LIDER_SETOR)).toBe(false);
    expect(ehRgq(Papel.COMUM)).toBe(false);
  });
});

describe('exigirPapel', () => {
  it('exigirPapel lança erro de autorização com papel insuficiente', () => {
    expect(() => exigirPapel(Papel.COMUM, [Papel.RGQ])).toThrow(ErroAutorizacao);
  });

  it('exigirPapel não lança com papel suficiente', () => {
    expect(() => exigirPapel(Papel.RGQ, [Papel.RGQ])).not.toThrow();
  });
});
