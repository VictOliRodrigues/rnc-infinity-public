import { describe, it, expect } from 'vitest';

import {
  ErroAssinatura,
  carimboAssinatura,
  garantirNaoAssinado,
  textoAssinatura,
} from '../../src/assinatura';

/**
 * Testes TDD do contrato de assinatura eletrônica (@rnc/core, assinatura).
 *
 * Escopo §4: confirmada a senha, o sistema grava **quem** assinou (nome e
 * usuário) e **quando**, e exibe sempre o mesmo enunciado. Este módulo é o dono
 * desse contrato — E4 (abertura), E6 (tratativa) e E7 (verificação) reutilizam,
 * não recriam.
 *
 * Três garantias são fixadas aqui:
 *
 * 1. **O core não lê o relógio.** `carimboAssinatura` recebe o instante por
 *    parâmetro; quem lê `new Date()` é a borda de I/O (`lib/assinatura.ts` da
 *    web). Dois carimbos com o mesmo `Date` têm que ser idênticos.
 * 2. **O carimbo não vaza nada.** Ele seleciona apenas `id`/`username`/`nome`.
 *    O caso 3 entrega de propósito um objeto contendo `senhaHash` e exige que o
 *    resultado não o carregue — um espalhamento (`...usuario`) descuidado faria
 *    o hash viajar até a tela.
 * 3. **Campo assinado é imutável.** `garantirNaoAssinado` deixa passar o campo
 *    ainda vazio (transição permitida) e barra o que já tem carimbo (transição
 *    proibida) — é o que impede reescrever uma assinatura já dada.
 *
 * O core também **não formata data**: `textoAssinatura` recebe a data já
 * formatada por `apps/web/lib/format.ts` e só monta o enunciado — que é
 * comparado aqui contra a string literal do escopo, travessão incluído.
 */

const INSTANTE_ASSINATURA = new Date('2026-07-20T14:32:00-03:00');

const USUARIO = {
  id: 'u1',
  username: 'jsilva',
  nome: 'João da Silva',
};

describe('carimboAssinatura', () => {
  it('monta o carimbo com usuário, nome e o instante informado', () => {
    const resultado = carimboAssinatura(USUARIO, INSTANTE_ASSINATURA);

    expect(resultado.usuarioId).toBe('u1');
    expect(resultado.username).toBe('jsilva');
    expect(resultado.nome).toBe('João da Silva');
    expect(resultado.assinadoEm.getTime()).toBe(INSTANTE_ASSINATURA.getTime());
  });

  it('usa exatamente o instante recebido, sem ler o relógio', () => {
    const primeiro = carimboAssinatura(USUARIO, INSTANTE_ASSINATURA);
    const segundo = carimboAssinatura(USUARIO, INSTANTE_ASSINATURA);

    // Mesmo Date de entrada, mesmo carimbo — se o core lesse o relógio, os dois
    // instantes divergiriam (ou bateriam com o "agora" do teste, não com 14:32).
    expect(primeiro.assinadoEm.getTime()).toBe(segundo.assinadoEm.getTime());
    expect(primeiro.assinadoEm.getTime()).toBe(INSTANTE_ASSINATURA.getTime());
  });

  it('não carrega nenhum dado sensível no carimbo', () => {
    // Objeto em variável (e não literal na chamada) porque ele traz de propósito
    // um campo a mais do que o contrato pede.
    const usuarioComSegredo = {
      ...USUARIO,
      senhaHash: '$argon2id$v=19$m=19456,t=2,p=1$c2Fs$hash-falso-de-teste',
    };

    const resultado = carimboAssinatura(usuarioComSegredo, INSTANTE_ASSINATURA);

    expect(resultado).not.toHaveProperty('senhaHash');
    expect(Object.keys(resultado).sort()).toEqual(
      ['assinadoEm', 'nome', 'usuarioId', 'username'].sort(),
    );
    expect(JSON.stringify(resultado)).not.toContain('argon2id');
  });
});

describe('textoAssinatura', () => {
  it('formata a exibição padronizada de assinatura', () => {
    const resultado = textoAssinatura({
      nome: 'João da Silva',
      username: 'jsilva',
      dataHoraFormatada: '20/07/2026 14:32',
    });

    // Enunciado literal do escopo §4 — travessão em, com espaço dos dois lados.
    expect(resultado).toBe('Assinado eletronicamente por João da Silva (jsilva) — 20/07/2026 14:32');
  });
});

describe('garantirNaoAssinado', () => {
  it('permite assinar campo ainda não assinado', () => {
    expect(() => garantirNaoAssinado(null)).not.toThrow();
  });

  it('recusa assinar campo que já tem carimbo', () => {
    expect(() => garantirNaoAssinado(INSTANTE_ASSINATURA)).toThrow(ErroAssinatura);
  });
});
