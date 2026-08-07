/**
 * Regra de visibilidade do RAC (E11 · T11.2–T11.5, decisão 2) — §9 do módulo.
 *
 * **Espelha a visibilidade do RNC**, com uma diferença: o **eixo das ações**.
 *
 *   COMUM           →  responsável pelo processo = eu
 *                      OU responsável por alguma ação = eu
 *   LÍDER DE SETOR  →  o acima, mais: setor do responsável pelo processo = meu setor
 *                                  OU setor de alguma ação = meu setor
 *   RGQ             →  tudo
 *
 * Como no RNC, a regra existe em **duas formas escritas separadamente**:
 * `podeVerRac` (predicado) e `whereVisibilidadeRac` (cláusula Prisma). Derivar uma
 * da outra tornaria a concordância automática — e é a divergência entre elas que
 * produz vazamento na prática. Quem as amarra é a varredura cruzada de
 * `test/visibilidade-rac/visibilidade-rac.test.ts`.
 *
 * O `acoes: { some: { … } }` é o filtro de relação que o RNC não tinha: o Prisma o
 * satisfaz quando **alguma** linha de `RacAcao` casa a condição.
 *
 * Invariantes herdadas do RNC: **negação por padrão** (papel desconhecido cai no
 * ramo do comum, nunca no do RGQ); **campo nulo nunca casa** (RAC sem setor de
 * ação não vira de ninguém por acidente); composição por **`AND`, nunca
 * espalhamento**, quando combinada com filtro.
 *
 * Valores puros: sem I/O, sem Prisma, sem relógio.
 */

import { Papel } from '../enums';
import type { UsuarioSessao } from '../tipos';

/**
 * Uma linha de ação do plano, como a regra de visibilidade a enxerga — e só o que
 * ela consulta. `setorId` é anulável: uma ação imediata (campo 3) não tem setor
 * (só as corretivas do campo 6 têm), e o Prisma pode devolver `null`.
 */
export type AcaoVisivel = {
  responsavelId: string;
  setorId?: string | null;
};

/**
 * Os campos de um RAC que a regra de visibilidade consulta — e só eles.
 *
 * Deliberadamente menor que o `Rac` do Prisma. `acoes` é o eixo novo: quem
 * enxerga inclui o responsável por qualquer linha do plano de ação, não só o
 * responsável pelo processo.
 */
export type RacVisivel = {
  responsavelProcessoId: string;
  responsavelProcessoSetorId: string;
  acoes: AcaoVisivel[];
};

/** Uma condição do `OR` — igualdade pessoal, de setor, ou `some` sobre as ações. */
export type CondicaoVisibilidadeRac =
  | { responsavelProcessoId: string }
  | { responsavelProcessoSetorId: string }
  | { acoes: { some: { responsavelId: string } } }
  | { acoes: { some: { setorId: string } } };

/**
 * A cláusula que entra no `where` do Prisma.
 *
 * `{}` (sem `OR`) para o RGQ — ausência de cláusula é o que significa "tudo". Um
 * `OR` vazio não casaria com nada: a diferença entre "vê tudo" e "não vê nada".
 */
export type FiltroVisibilidadeRac = { OR?: CondicaoVisibilidadeRac[] };

/** A pessoa aparece nominalmente — como responsável pelo processo ou de uma ação. */
function apareceComoPessoaRac(usuario: UsuarioSessao, rac: RacVisivel): boolean {
  if (rac.responsavelProcessoId === usuario.id) return true;
  return rac.acoes.some((acao) => acao.responsavelId === usuario.id);
}

/** O setor da pessoa aparece — no processo ou em alguma ação (acréscimo do líder). */
function apareceComoSetorRac(usuario: UsuarioSessao, rac: RacVisivel): boolean {
  if (rac.responsavelProcessoSetorId === usuario.setorId) return true;
  return rac.acoes.some(
    (acao) => acao.setorId != null && acao.setorId === usuario.setorId,
  );
}

/**
 * `true` quando o usuário pode ver este RAC.
 *
 * A regra do líder é **aditiva**: soma os dois eixos de setor às duas condições
 * pessoais, não as substitui.
 */
export function podeVerRac(usuario: UsuarioSessao, rac: RacVisivel): boolean {
  switch (usuario.papel) {
    case Papel.RGQ:
      return true;
    case Papel.LIDER_SETOR:
      return apareceComoPessoaRac(usuario, rac) || apareceComoSetorRac(usuario, rac);
    case Papel.COMUM:
    default:
      // Negação por padrão: papel desconhecido cai no ramo mais restritivo — o do
      // comum, e não "não vê nada" (a pessoa não perde acesso ao que é dela).
      return apareceComoPessoaRac(usuario, rac);
  }
}

/**
 * A mesma regra como cláusula de consulta.
 *
 * Ordem estável (pessoais primeiro — processo antes das ações —, setor depois),
 * para o `where` ser comparável em teste e legível em log.
 */
export function whereVisibilidadeRac(usuario: UsuarioSessao): FiltroVisibilidadeRac {
  if (usuario.papel === Papel.RGQ) return {};

  // Anotação explícita: sem ela o TypeScript infere a união dos dois primeiros
  // literais e o `push` das condições de setor vira erro de tipo.
  const condicoes: CondicaoVisibilidadeRac[] = [
    { responsavelProcessoId: usuario.id },
    { acoes: { some: { responsavelId: usuario.id } } },
  ];

  if (usuario.papel === Papel.LIDER_SETOR) {
    condicoes.push(
      { responsavelProcessoSetorId: usuario.setorId },
      { acoes: { some: { setorId: usuario.setorId } } },
    );
  }

  return { OR: condicoes };
}
