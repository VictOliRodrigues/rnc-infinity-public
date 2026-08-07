/**
 * Regra de visibilidade (E5 · T5.1) — escopo §5.2.
 *
 * Quem enxerga qual RNC, literal:
 *
 *   COMUM           →  emitente = eu  OU  responsável = eu
 *   LÍDER DE SETOR  →  o acima, mais: setor do emitente = meu setor
 *                                  OU  setor do responsável = meu setor
 *   RGQ             →  tudo
 *
 * É a regra de segurança mais sensível do sistema depois da autenticação, e ela
 * existe em **duas formas**:
 *
 * - `podeVer(usuario, rnc)` — predicado sobre um documento já carregado. Serve à
 *   UI (mostrar ou não um atalho) e a asserções de acesso.
 * - `whereVisibilidade(usuario)` — cláusula para o `where` do Prisma. É esta que
 *   toda consulta de RNC usa, porque filtrar depois de trazer do banco não é
 *   proteção: o dado já saiu.
 *
 * **As duas formas são escritas separadamente, de propósito.** Uma derivada da
 * outra (avaliar o `where` dentro do `podeVer`, por exemplo) tornaria a
 * concordância automática — e é justamente a divergência entre elas que produz
 * vazamento na prática: alguém corrige o `where` e esquece o predicado. Quem
 * amarra as duas é `test/visibilidade/visibilidade.test.ts`, que varre 3 papéis
 * × 8 RNC sintéticas exigindo que digam a mesma coisa.
 *
 * **Composição: `AND`, nunca espalhamento.** `where: { ...whereVisibilidade(u),
 * ...filtros }` está errado — o filtro de setor da lista tem o próprio `OR`
 * (setor emitente **ou** responsável) e sobrescreveria o `OR` daqui, apagando a
 * regra de segurança em silêncio, exatamente quando alguém usasse um filtro.
 * Toda consulta usa `where: { AND: [whereVisibilidade(u), whereFiltro(f)] }`.
 *
 * Duas invariantes que valem para as duas formas:
 *
 * - **Negação por padrão.** Papel desconhecido (dado corrompido, enum futuro não
 *   tratado) cai no ramo de `COMUM`, nunca no do RGQ — mesma política de
 *   `podeAcessar` em `autenticacao/papeis.ts`.
 * - **`responsavelId` nulo nunca casa.** RNC ainda sem responsável não pode virar
 *   "minha" por acidente. No Prisma `null` não iguala valor; aqui a comparação é
 *   explícita.
 *
 * Valores puros: sem I/O, sem Prisma, sem relógio.
 */

import { Papel } from '../enums';
import type { UsuarioSessao } from '../tipos';

/**
 * Os campos de uma RNC que a regra de visibilidade consulta — e só eles.
 *
 * Deliberadamente menor que o `Rnc` do Prisma: quem chama `podeVer` não precisa
 * (nem deve) carregar o documento inteiro para perguntar se pode mostrá-lo. Os
 * dois campos de responsável são anuláveis porque RNC recém-aberta ainda não tem
 * designação.
 */
export type RncVisivel = {
  emitenteId: string;
  emitenteSetorId: string;
  responsavelId?: string | null;
  responsavelSetorId?: string | null;
};

/** Uma igualdade simples sobre um dos quatro campos que a regra observa. */
export type CondicaoVisibilidade =
  | { emitenteId: string }
  | { responsavelId: string }
  | { emitenteSetorId: string }
  | { responsavelSetorId: string };

/**
 * A cláusula que entra no `where` do Prisma.
 *
 * `{}` (sem `OR`) para o RGQ — ausência de cláusula é o que significa "tudo".
 * Um `OR` vazio, por outro lado, não casaria com nada: a diferença entre os dois
 * é a diferença entre "vê tudo" e "não vê nada".
 */
export type FiltroVisibilidade = { OR?: CondicaoVisibilidade[] };

/** A pessoa aparece nominalmente no documento — como emitente ou como responsável. */
function apareceComoPessoa(usuario: UsuarioSessao, rnc: RncVisivel): boolean {
  if (rnc.emitenteId === usuario.id) return true;
  // `!= null` cobre `null` e `undefined`: RNC sem designação não vira de ninguém.
  return rnc.responsavelId != null && rnc.responsavelId === usuario.id;
}

/** O setor da pessoa aparece no documento — dos dois lados (acréscimo do líder). */
function apareceComoSetor(usuario: UsuarioSessao, rnc: RncVisivel): boolean {
  if (rnc.emitenteSetorId != null && rnc.emitenteSetorId === usuario.setorId) return true;
  return rnc.responsavelSetorId != null && rnc.responsavelSetorId === usuario.setorId;
}

/**
 * `true` quando o usuário pode ver esta RNC.
 *
 * A regra do líder é **aditiva**: ele soma o setor às duas condições pessoais,
 * não as substitui — uma RNC que ele mesmo emitiu, tramitando inteira fora do
 * setor dele, continua sendo dele.
 */
export function podeVer(usuario: UsuarioSessao, rnc: RncVisivel): boolean {
  switch (usuario.papel) {
    case Papel.RGQ:
      return true;
    case Papel.LIDER_SETOR:
      return apareceComoPessoa(usuario, rnc) || apareceComoSetor(usuario, rnc);
    case Papel.COMUM:
    default:
      // Negação por padrão: o papel que o `switch` não conhece cai no ramo mais
      // restritivo. "Mais restritivo" é o do comum, e não "não vê nada" — a
      // pessoa não pode perder acesso ao que ela própria emitiu por causa de um
      // dado de cadastro estranho.
      return apareceComoPessoa(usuario, rnc);
  }
}

/**
 * A mesma regra como cláusula de consulta.
 *
 * A ordem das condições é estável (pessoais primeiro, setor depois) para que o
 * `where` seja comparável em teste e legível em log de query lenta.
 */
export function whereVisibilidade(usuario: UsuarioSessao): FiltroVisibilidade {
  if (usuario.papel === Papel.RGQ) return {};

  // Anotação explícita: sem ela o TypeScript infere a união dos dois primeiros
  // literais e o `push` das condições de setor vira erro de tipo.
  const condicoes: CondicaoVisibilidade[] = [
    { emitenteId: usuario.id },
    { responsavelId: usuario.id },
  ];

  if (usuario.papel === Papel.LIDER_SETOR) {
    condicoes.push(
      { emitenteSetorId: usuario.setorId },
      { responsavelSetorId: usuario.setorId },
    );
  }

  return { OR: condicoes };
}
