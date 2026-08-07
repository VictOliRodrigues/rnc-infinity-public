/**
 * Política mínima de senha (T2.3 + endurecimento T10.5 · Fase E).
 *
 * Vale ao **definir** senha (troca pelo usuário, reset pelo RGQ em E3) — nunca
 * ao entrar. Quem já tem uma senha antiga fraca precisa conseguir fazer login
 * justamente para poder trocá-la; por isso `loginSchema` não chama isto.
 *
 * O contrato é uma **lista de problemas**, não uma exceção: `[]` significa
 * aceita. Devolver todas as mensagens de uma vez deixa o formulário mostrar
 * tudo o que falta em uma passada, em vez de o usuário descobrir um critério
 * por tentativa.
 *
 * **Endurecimento T10.5 (NIST 800-63B-4 §5.1.1.2):**
 * - O mínimo sobe de 8 para **12** caracteres.
 * - A função passa a recusar **senhas comuns/vazadas** quando recebe o
 *   dicionário por `ctx.senhasComuns`. O parâmetro é **opcional** de propósito:
 *   o schema compartilhado que roda no cliente (`trocaSenhaSchema`) chama sem o
 *   conjunto, mantendo o bundle leve — o dicionário (~milhares de entradas) só é
 *   carregado no servidor, que revalida a troca com a autoridade completa. A
 *   omissão preserva a pureza: sem I/O, sem carregar nada implicitamente.
 *
 * Função pura, sem hash e sem I/O — a verificação Argon2id é da camada web.
 */

/** Tamanho mínimo da senha (subiu de 8 para 12 no endurecimento T10.5). */
export const TAMANHO_MINIMO_SENHA = 12;

/**
 * Contexto de validação da senha.
 *
 * @property username Nome de usuário da conta. String vazia desliga a
 *   comparação — é o caso do `trocaSenhaSchema`, que valida o formulário sem
 *   saber quem está logado (a action revalida com o username real).
 * @property senhasComuns Dicionário de senhas comuns/vazadas, **em minúsculas**.
 *   Opcional: quando ausente, o dicionário NÃO é checado (bundle leve do
 *   cliente); quando presente, a senha é comparada contra ele **sem caixa**. A
 *   fonte é `senhas-comuns.ts` (offline), injetada pela borda de servidor.
 */
export type ContextoPolitica = {
  username: string;
  senhasComuns?: ReadonlySet<string>;
};

/**
 * Critérios violados pela senha. Lista vazia = senha aceita.
 *
 * @param senha Senha em texto puro, ainda não hasheada.
 * @param ctx Contexto — ver `ContextoPolitica`.
 */
export function validarPolitica(senha: string, ctx: ContextoPolitica): string[] {
  const problemas: string[] = [];

  if (senha.length < TAMANHO_MINIMO_SENHA) {
    problemas.push(`A senha precisa ter ao menos ${TAMANHO_MINIMO_SENHA} caracteres.`);
  }

  // `\p{L}` cobre acentuadas: "só letras" não pode virar "só letras ASCII".
  if (!/\p{L}/u.test(senha)) {
    problemas.push('A senha precisa conter ao menos uma letra.');
  }

  if (!/\d/u.test(senha)) {
    problemas.push('A senha precisa conter ao menos um número.');
  }

  const username = ctx.username.trim();
  if (username !== '' && senha.toLowerCase() === username.toLowerCase()) {
    // Comparação sem caixa: "JSilva12" para o usuário "jsilva12" é a mesma
    // adivinhação trivial que "jsilva12" seria.
    problemas.push('A senha não pode ser igual ao nome de usuário.');
  }

  // Dicionário de senhas comuns/vazadas: só checado quando o conjunto é
  // fornecido (autoridade do servidor). Comparação sem caixa contra as entradas
  // em minúsculas do dicionário.
  if (ctx.senhasComuns && ctx.senhasComuns.has(senha.toLowerCase())) {
    problemas.push(
      'A senha é muito comum ou já apareceu em vazamentos, sendo fácil de adivinhar; escolha outra.',
    );
  }

  return problemas;
}
