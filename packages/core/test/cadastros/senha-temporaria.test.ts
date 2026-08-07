import { describe, it, expect } from 'vitest';

import { TAMANHO_MINIMO_SENHA, validarPolitica } from '../../src/autenticacao/politica-senha';
import {
  TAMANHO_SENHA_TEMPORARIA,
  gerarSenhaTemporaria,
  type Sorteio,
} from '../../src/cadastros/senha-temporaria';

/**
 * Testes TDD da senha temporária (@rnc/core, cadastros/senha-temporaria).
 *
 * Escopo §2: não existe autocadastro nem "esqueci minha senha" — o RGQ cria a
 * conta e reseta a senha, gerando uma temporária que força troca no primeiro
 * login. O invariante que importa não é "é aleatória", é **"o primeiro login
 * aceita a senha que o RGQ acabou de entregar"**: se `validarPolitica` recusasse
 * a temporária, a pessoa ficaria travada na tela de troca sem nenhuma saída.
 *
 * A aleatoriedade é **injetada** (`Sorteio`), mesma convenção do relógio: o core
 * não lê `Math.random` nem `Date.now`. É isso que torna os casos abaixo
 * determinísticos — nenhum deles depende de sorte.
 *
 * O caso do sorteio degenerado (sempre `0`) é o mais duro: uma implementação
 * que apenas embaralha um alfabeto e *espera* cair com letra e dígito produz ali
 * doze vezes o mesmo caractere e reprova. Garantir por construção é o único
 * jeito de passar.
 *
 * Função pura: sem mock, sem I/O.
 */

/** Sorteio determinístico: contador crescente, sempre dentro de [0, limite). */
function sorteioCrescente(): Sorteio {
  let chamada = 0;
  return (limite: number) => {
    const valor = chamada % limite;
    chamada += 1;
    return valor;
  };
}

/**
 * Outro sorteio determinístico, que devolve um valor **diferente** do crescente
 * em toda chamada com `limite > 1` — sem isso o caso 4 dependeria de sorte.
 */
function sorteioDecrescente(): Sorteio {
  let chamada = 0;
  return (limite: number) => {
    const valor = limite - 1 - (chamada % limite);
    chamada += 1;
    return valor;
  };
}

/** Sorteio crescente que registra os limites recebidos, para provar o consumo. */
function sorteioEspiao(): { sortear: Sorteio; limites: number[] } {
  const limites: number[] = [];
  let chamada = 0;

  const sortear: Sorteio = (limite: number) => {
    limites.push(limite);
    const valor = chamada % limite;
    chamada += 1;
    return valor;
  };

  return { sortear, limites };
}

describe('gerarSenhaTemporaria', () => {
  it('a senha gerada satisfaz a política mínima', () => {
    const senha = gerarSenhaTemporaria(sorteioCrescente());

    // Mesma política que a troca de senha exige (T2.3). Lista vazia = aceita.
    expect(validarPolitica(senha, { username: 'jsilva' })).toEqual([]);
  });

  it('a senha gerada tem o tamanho definido', () => {
    const senha = gerarSenhaTemporaria(sorteioCrescente());

    expect(senha).toHaveLength(TAMANHO_SENHA_TEMPORARIA);
    // A constante não pode ser afrouxada abaixo do mínimo da política, senão a
    // senha entregue nasceria reprovada.
    expect(TAMANHO_SENHA_TEMPORARIA).toBeGreaterThanOrEqual(TAMANHO_MINIMO_SENHA);
  });

  it('usa a fonte de aleatoriedade injetada', () => {
    const primeiro = sorteioEspiao();
    const senha = gerarSenhaTemporaria(primeiro.sortear);

    // Sem consumir o sorteio injetado não haveria como montar a senha: uma
    // implementação que lesse `Math.random` deixaria esta lista vazia.
    expect(primeiro.limites.length).toBeGreaterThan(0);
    for (const limite of primeiro.limites) {
      expect(limite).toBeGreaterThan(0);
    }

    // Mesma fonte, mesma sequência de limites, mesma senha. Se sobrasse
    // qualquer aleatoriedade interna, esta igualdade não se sustentaria.
    const segundo = sorteioEspiao();
    const repetida = gerarSenhaTemporaria(segundo.sortear);

    expect(repetida).toBe(senha);
    expect(segundo.limites).toEqual(primeiro.limites);
  });

  it('sorteios diferentes produzem senhas diferentes', () => {
    const senhaCrescente = gerarSenhaTemporaria(sorteioCrescente());
    const senhaDecrescente = gerarSenhaTemporaria(sorteioDecrescente());

    expect(senhaDecrescente).not.toBe(senhaCrescente);
  });

  it('sempre contém ao menos uma letra e um dígito, seja qual for o sorteio', () => {
    // Sorteio degenerado: devolve sempre o primeiro índice possível. Quem
    // apenas sorteia caracteres de um alfabeto misto cai aqui com doze cópias
    // do mesmo caractere — e a senha entregue não abriria a conta.
    const senha = gerarSenhaTemporaria(() => 0);

    expect(senha).toHaveLength(TAMANHO_SENHA_TEMPORARIA);
    // `\p{L}` como na política: "letra" não é só ASCII.
    expect(/\p{L}/u.test(senha)).toBe(true);
    expect(/\d/u.test(senha)).toBe(true);
    expect(validarPolitica(senha, { username: 'jsilva' })).toEqual([]);
  });
});
