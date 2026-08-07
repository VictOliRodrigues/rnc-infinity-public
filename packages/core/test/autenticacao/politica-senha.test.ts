import { describe, it, expect } from 'vitest';

import { TAMANHO_MINIMO_SENHA, validarPolitica } from '../../src/autenticacao/politica-senha';
import {
  TAMANHO_SENHA_TEMPORARIA,
  gerarSenhaTemporaria,
  type Sorteio,
} from '../../src/cadastros/senha-temporaria';

/**
 * Testes TDD da política mínima de senha (@rnc/core, autenticacao/politica-senha).
 *
 * Endurecimento T10.5 (NIST 800-63B-4 §5.1.1.2): o mínimo sobe de 8 para **12**
 * caracteres e a função passa a recusar **senhas comuns/vazadas** quando recebe o
 * dicionário. Continua valendo só ao DEFINIR senha (troca, reset pelo RGQ), nunca
 * ao entrar — quem tem senha antiga fraca precisa logar para poder trocá-la.
 *
 * Contrato NOVO da assinatura, que a implementação precisa respeitar:
 *   `validarPolitica(senha, ctx: { username: string; senhasComuns?: ReadonlySet<string> })`
 * - `senhasComuns` é OPCIONAL: quando omitido, o dicionário NÃO é checado (o
 *   schema compartilhado do cliente fica leve, sem carregar ~10k senhas); quando
 *   fornecido, uma senha do conjunto é recusada, comparação **case-insensitive**
 *   (o conjunto guarda minúsculas; a entrada é `.toLowerCase()`).
 *
 * O contrato de retorno segue "lista de problemas": `[]` = aceita, e todos os
 * critérios violados saem juntos numa passada. As asserções olham o CRITÉRIO
 * citado (regex sobre o conteúdo), não a redação literal. Função pura, sem hash
 * e sem I/O.
 */

/** Verdadeiro se alguma mensagem casa com o critério procurado. */
function algumaMensagemCita(mensagens: readonly string[], criterio: RegExp): boolean {
  return mensagens.some((mensagem) => criterio.test(mensagem));
}

/** Sorteio determinístico: contador crescente, sempre dentro de [0, limite). */
function sorteioCrescente(): Sorteio {
  let chamada = 0;
  return (limite: number) => {
    const valor = chamada % limite;
    chamada += 1;
    return valor;
  };
}

describe('validarPolitica — tamanho mínimo (12)', () => {
  it('aceita senha com exatamente doze caracteres, letra e número', () => {
    // Borda inclusiva: 12 caracteres, sem dicionário fornecido.
    const senha = 'Rnc2026Segur';
    const mensagens = validarPolitica(senha, { username: 'jsilva' });

    expect(senha).toHaveLength(TAMANHO_MINIMO_SENHA);
    expect(mensagens).toEqual([]);
  });

  it('recusa senha com dez caracteres', () => {
    // Borda: 10 < 12. A mensagem cita o novo mínimo.
    const mensagens = validarPolitica('Rnc2026seg', { username: 'jsilva' });

    expect(mensagens.length).toBeGreaterThan(0);
    expect(algumaMensagemCita(mensagens, /12|doze/i)).toBe(true);
  });

  it('recusa senha com onze caracteres', () => {
    // Borda exclusiva: 11 ainda reprova.
    const mensagens = validarPolitica('Rnc2026segu', { username: 'jsilva' });

    expect(mensagens.length).toBeGreaterThan(0);
    expect(algumaMensagemCita(mensagens, /12|doze/i)).toBe(true);
  });
});

describe('validarPolitica — composição', () => {
  it('recusa senha só com letras', () => {
    // 12 letras, sem dígito: isola o critério de número (sem esbarrar no tamanho).
    const mensagens = validarPolitica('senhasegurax', { username: 'jsilva' });

    expect(mensagens.length).toBeGreaterThan(0);
    expect(algumaMensagemCita(mensagens, /n[úu]mer|d[íi]git/i)).toBe(true);
  });

  it('recusa senha só com números', () => {
    // 12 dígitos, sem letra: isola o critério de letra.
    const mensagens = validarPolitica('123456789012', { username: 'jsilva' });

    expect(mensagens.length).toBeGreaterThan(0);
    expect(algumaMensagemCita(mensagens, /letra/i)).toBe(true);
  });

  it('recusa senha igual ao nome de usuário, ignorando maiúsculas', () => {
    // Username de 12 chars com dígito para satisfazer tamanho/composição — o que
    // reprova é ser o próprio usuário, e a comparação não pode depender de caixa.
    const mensagens = validarPolitica('JSilva123456', { username: 'jsilva123456' });

    expect(mensagens.length).toBeGreaterThan(0);
    expect(algumaMensagemCita(mensagens, /usu[áa]rio/i)).toBe(true);
  });

  it('acumula tamanho e número numa passada', () => {
    // 'abc' viola tamanho e ausência de número: as duas mensagens saem juntas.
    const mensagens = validarPolitica('abc', { username: 'jsilva' });

    expect(mensagens.length).toBeGreaterThanOrEqual(2);
    expect(algumaMensagemCita(mensagens, /12|doze/i)).toBe(true);
    expect(algumaMensagemCita(mensagens, /n[úu]mer|d[íi]git/i)).toBe(true);
  });
});

describe('validarPolitica — dicionário de senhas comuns (injetável)', () => {
  it('recusa senha do dicionário, ignorando maiúsculas', () => {
    // 'Password1234' atende tamanho/letra/número — o que reprova é estar no
    // dicionário, comparado sem caixa contra a entrada minúscula do conjunto.
    const senhasComuns = new Set(['password1234']);
    const mensagens = validarPolitica('Password1234', { username: 'jsilva', senhasComuns });

    expect(mensagens.length).toBeGreaterThan(0);
    expect(algumaMensagemCita(mensagens, /comum|adivinh/i)).toBe(true);
  });

  it('aceita senha forte fora do dicionário', () => {
    // Falso-positivo: uma senha forte de 12 chars não pode ser barrada só porque
    // o dicionário foi fornecido.
    const senhasComuns = new Set(['password1234', '123456789012', 'senha1234']);
    const mensagens = validarPolitica('Xk9mQ2vw7Lp4', { username: 'jsilva', senhasComuns });

    expect(mensagens).toEqual([]);
  });

  it('não checa o dicionário quando o conjunto é omitido', () => {
    // Contrato do bundle leve: sem `senhasComuns`, uma senha "comum" mas válida em
    // tamanho/composição passa — a autoridade do dicionário é só do servidor.
    const mensagens = validarPolitica('password1234', { username: 'jsilva' });

    expect(mensagens).toEqual([]);
  });

  it('acumula tamanho e dicionário numa passada', () => {
    // 'senha123' viola tamanho (8 < 12) e está no dicionário: ambas as mensagens.
    const senhasComuns = new Set(['senha123']);
    const mensagens = validarPolitica('senha123', { username: 'jsilva', senhasComuns });

    expect(mensagens.length).toBeGreaterThanOrEqual(2);
    expect(algumaMensagemCita(mensagens, /12|doze/i)).toBe(true);
    expect(algumaMensagemCita(mensagens, /comum|adivinh/i)).toBe(true);
  });
});

describe('validarPolitica — regressão do primeiro login', () => {
  it('a senha temporária gerada satisfaz a política mínima', () => {
    // O RGQ entrega a temporária; se ela nascesse reprovada, a pessoa ficaria
    // presa na tela de troca sem saída. A temporária sobe para 16 justamente para
    // preservar essa folga sobre o novo mínimo de 12.
    const temporaria = gerarSenhaTemporaria(sorteioCrescente());

    expect(TAMANHO_SENHA_TEMPORARIA).toBeGreaterThanOrEqual(TAMANHO_MINIMO_SENHA);
    // Sem dicionário: a temporária é aleatória, não um alvo de lista de vazadas.
    expect(validarPolitica(temporaria, { username: 'jsilva' })).toEqual([]);
  });
});
