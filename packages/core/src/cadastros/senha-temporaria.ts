/**
 * Geração da senha temporária (E3 · T3.2).
 *
 * Escopo §2: não existe autocadastro nem "esqueci minha senha". Só o RGQ cria
 * conta e só o RGQ reseta senha, gerando uma temporária que força a troca no
 * primeiro login. Esta é a função que produz essa senha.
 *
 * Duas decisões de projeto que valem mais que a aleatoriedade em si:
 *
 * 1. **O sorteio é injetado**, mesma convenção do relógio em `assinatura/`. O
 *    core não lê `Math.random` nem `Date.now`; quem injeta `randomInt` de
 *    `node:crypto` é `apps/web/lib/senha-temporaria.ts`, na borda de I/O. Sem
 *    isso a regra não seria testável sem mock global.
 * 2. **Letra e dígito são garantidos por construção**, não por sorte. O
 *    invariante que importa não é "é aleatória", é *"o primeiro login aceita a
 *    senha que o RGQ acabou de entregar"*: `validarPolitica` exige ao menos uma
 *    letra e ao menos um número, e uma senha que falhasse nisso deixaria a
 *    pessoa presa na tela de troca sem nenhuma saída — o reset é do RGQ.
 *
 * Caracteres ambíguos ficam de fora (`0`/`O`, `1`/`l`/`I`): esta senha vai ser
 * ditada por telefone ou anotada num papel, e "zero ou ó maiúsculo?" vira
 * chamado para a Qualidade.
 */

/**
 * Comprimento da senha temporária.
 *
 * Confortavelmente acima do `TAMANHO_MINIMO_SENHA` da política (12, elevado no
 * endurecimento T10.5 · Fase E): a temporária é digitada uma única vez e trocada
 * em seguida, então o custo de ser mais longa é baixo e a folga evita que um
 * ajuste futuro na política a deixe reprovada. Subiu de 12 para **16** quando o
 * mínimo passou de 8 para 12 — restaurando a folga que a temporária sempre teve
 * sobre o mínimo. O teste desta pasta ancora essa relação
 * (`TAMANHO_SENHA_TEMPORARIA >= TAMANHO_MINIMO_SENHA`) — encurtar esta constante
 * abaixo do mínimo reprova lá, não em produção.
 */
export const TAMANHO_SENHA_TEMPORARIA = 16;

/**
 * Fonte de aleatoriedade injetada.
 *
 * Contrato: devolve um inteiro em `[0, limite)`. `limite` é sempre `> 0`.
 */
export type Sorteio = (limite: number) => number;

// Sem `l` (confunde com `1` e `I`).
const MINUSCULAS = 'abcdefghijkmnopqrstuvwxyz';
// Sem `I` (confunde com `1` e `l`) e sem `O` (confunde com `0`).
const MAIUSCULAS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
// Sem `0` e sem `1`.
const DIGITOS = '23456789';

const LETRAS = `${MINUSCULAS}${MAIUSCULAS}`;
const ALFABETO = `${LETRAS}${DIGITOS}`;

/** Um caractere sorteado de `fonte`, usando o sorteio injetado. */
function sortearCaractere(fonte: string, sortear: Sorteio): string {
  // `?? ''` só existe por causa de `noUncheckedIndexedAccess`: o índice vem de
  // `sortear(fonte.length)` e está sempre dentro da faixa.
  return fonte[sortear(fonte.length)] ?? '';
}

/**
 * Embaralha in-place (Fisher-Yates) com o MESMO sorteio injetado.
 *
 * O embaralhamento é o que impede que a letra e o dígito reservados apareçam
 * sempre nas mesmas posições — o que, num reset em lote, deixaria o formato da
 * senha visível a olho nu.
 */
function embaralhar(caracteres: string[], sortear: Sorteio): void {
  for (let i = caracteres.length - 1; i > 0; i -= 1) {
    const j = sortear(i + 1);
    const atual = caracteres[i] as string;
    const trocado = caracteres[j] as string;
    caracteres[i] = trocado;
    caracteres[j] = atual;
  }
}

/**
 * Uma senha temporária que satisfaz `validarPolitica` por construção.
 *
 * Reserva uma posição para letra e outra para dígito, completa o resto com o
 * alfabeto inteiro e embaralha. Mesmo um sorteio degenerado (que devolva sempre
 * `0`) produz uma senha com letra e número — é o que separa "garantido" de
 * "quase sempre dá certo".
 *
 * Determinística em relação ao sorteio: o mesmo `sortear` produz a mesma senha.
 *
 * @param sortear Fonte de aleatoriedade — ver `Sorteio`.
 */
export function gerarSenhaTemporaria(sortear: Sorteio): string {
  const caracteres: string[] = [
    sortearCaractere(LETRAS, sortear),
    sortearCaractere(DIGITOS, sortear),
  ];

  while (caracteres.length < TAMANHO_SENHA_TEMPORARIA) {
    caracteres.push(sortearCaractere(ALFABETO, sortear));
  }

  embaralhar(caracteres, sortear);

  return caracteres.join('');
}
