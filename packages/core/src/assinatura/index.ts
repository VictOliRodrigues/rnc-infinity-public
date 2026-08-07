/**
 * Contrato da assinatura eletrônica (T2.5).
 *
 * Escopo §4: confirmada a senha, o sistema grava **quem** assinou (nome e
 * usuário) e **quando**, e exibe sempre o mesmo enunciado. Este módulo é o dono
 * desse contrato — E4 (abertura, T4.3), E6 (tratativa, T6.4) e E7 (verificação,
 * T7.2) reutilizam, não recriam.
 *
 * Duas coisas que o core deliberadamente NÃO faz:
 *
 * - **Não lê o relógio.** Quem assina passa o instante; `apps/web/lib/assinatura.ts`
 *   é a borda de I/O que chama `new Date()`. Sem isso a regra não seria testável
 *   sem mock de tempo.
 * - **Não formata data.** `textoAssinatura` recebe a data já formatada por
 *   `apps/web/lib/format.ts` (fuso `America/Sao_Paulo`, `dd/mm/aaaa HH:mm`). O
 *   core é o dono do ENUNCIADO; a web é a dona do formato.
 *
 * A verificação do hash Argon2id também é da camada web — aqui não entra senha.
 */

import type { UsuarioSessao } from '../tipos';

/** Tentativa de assinar um campo que já tem carimbo. */
export class ErroAssinatura extends Error {
  constructor(mensagem = 'Este campo já foi assinado e não pode ser assinado novamente.') {
    super(mensagem);
    this.name = 'ErroAssinatura';
  }
}

/**
 * O que fica gravado quando alguém assina.
 *
 * `username` e `nome` são copiados no ato de propósito: o carimbo precisa
 * continuar legível anos depois, mesmo que a pessoa mude de nome ou a conta
 * seja inativada (escopo §2 — usuário não é excluído, é inativado).
 */
export type Carimbo = {
  usuarioId: string;
  username: string;
  nome: string;
  assinadoEm: Date;
};

/**
 * Monta o carimbo a partir de quem assinou e de quando.
 *
 * Os campos são selecionados um a um, **nunca** por espalhamento (`...usuario`):
 * o objeto de entrada costuma vir de uma linha do banco e um espalhamento
 * descuidado faria `senhaHash` viajar até a tela.
 *
 * @param quando Instante da assinatura — injetado pela borda de I/O.
 */
export function carimboAssinatura(
  usuario: Pick<UsuarioSessao, 'id' | 'username' | 'nome'>,
  quando: Date,
): Carimbo {
  return {
    usuarioId: usuario.id,
    username: usuario.username,
    nome: usuario.nome,
    // Cópia defensiva: mutar o `Date` do chamador depois não pode reescrever
    // um carimbo já emitido.
    assinadoEm: new Date(quando.getTime()),
  };
}

/**
 * Enunciado padronizado do escopo §4 — fonte única do texto.
 *
 * → `Assinado eletronicamente por João da Silva (jsilva) — 20/07/2026 14:32`
 *
 * @param p.dataHoraFormatada Já formatada por `apps/web/lib/format.ts`.
 */
export function textoAssinatura(p: {
  nome: string;
  username: string;
  dataHoraFormatada: string;
}): string {
  return `Assinado eletronicamente por ${p.nome} (${p.username}) — ${p.dataHoraFormatada}`;
}

/**
 * Imutabilidade do campo assinado (regra transversal do escopo §3).
 *
 * Deixa passar o campo ainda vazio e barra o que já tem carimbo. Correção
 * depois da assinatura só pelo RGQ, com justificativa e log — esse fluxo é
 * E8 (T8.3) e passa por outro caminho, não por este.
 */
export function garantirNaoAssinado(assinadoEm: Date | null | undefined): void {
  if (assinadoEm !== null && assinadoEm !== undefined) {
    throw new ErroAssinatura();
  }
}
