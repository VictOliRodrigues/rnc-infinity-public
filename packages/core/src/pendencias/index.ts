/**
 * Grupos de pendência por perfil (E5 · T5.3) — escopo §5.3.
 *
 * O modal de pendências é **"o que eu preciso responder"**, e não "o que eu
 * enxergo" — isso é a lista, e é a regra de visibilidade (`../visibilidade`).
 * A distinção é a frase mais explícita de §5.3, e ela se aplica ao líder de
 * setor: *"ser líder não faz o modal mostrar pendência dos outros"*. Por isso
 * `pendenciasDe` devolve, para o líder, exatamente o mesmo grupo do comum.
 *
 * | Papel                | Grupos, em ordem                                            |
 * |----------------------|-------------------------------------------------------------|
 * | `COMUM`/`LIDER_SETOR`| `MINHA_TRATATIVA`                                           |
 * | `RGQ`                | `MINHA_TRATATIVA` · `SEM_RESPONSAVEL` · `AGUARDANDO_VERIFICACAO` |
 *
 * **O RGQ também tem `MINHA_TRATATIVA`, e ele vem primeiro.** §5.3 lista dois
 * grupos para o RGQ, mas o escopo não considerou o caso que o próprio sistema
 * permite: um RGQ **pode** ser designado como responsável, e §11 (premissa 3)
 * parte disso ao dizer que ele pode verificar RNC que ele mesmo tratou. Com
 * apenas dois grupos essa RNC não pertence a painel nenhum — não é "sem
 * responsável" nem "aguardando verificação" —, e a pendência existiria sem
 * aparecer para ninguém: exatamente a falha que o modal existe para evitar. Vem
 * primeiro porque é o único grupo em que o RGQ é pessoalmente o gargalo.
 *
 * Dois invariantes estruturais, cobertos por teste:
 *
 * - **Nenhum grupo aponta para status encerrado.** Pendência de RNC encerrada é
 *   trabalho fantasma, e o contador do ícone mostraria um número que nunca zera.
 * - **Os grupos de um perfil não se sobrepõem** (são mutuamente exclusivos por
 *   status). É o que permite ao contador somar tudo com um `OR` só, numa ida ao
 *   banco por navegação, sem contagem dupla.
 *
 * Quem consulta é `apps/web/lib/pendencias.ts`, sempre combinando estes `where`
 * com `whereVisibilidade` sob `AND`. Grupo vazio **continua saindo da consulta**
 * — dado previsível é dado testável; quem oculta grupo vazio é o componente.
 *
 * Valores puros: sem I/O, sem Prisma.
 */

import { Papel, StatusRnc } from '../enums';
import type { UsuarioSessao } from '../tipos';

/**
 * Os grupos do modal. Const object + type derivado — mesma forma dos enums do
 * core (ver `enums.ts`), para atravessar a fronteira com a UI sem atrito.
 */
export const GrupoPendencia = {
  /** Tratativa que **eu** preciso responder — todos os perfis, inclusive o RGQ. */
  MINHA_TRATATIVA: 'MINHA_TRATATIVA',
  /** Aberta e ainda sem responsável designado — fila de designação do RGQ. */
  SEM_RESPONSAVEL: 'SEM_RESPONSAVEL',
  /** Tratativa assinada, esperando a reinspeção do RGQ. */
  AGUARDANDO_VERIFICACAO: 'AGUARDANDO_VERIFICACAO',
} as const;
export type GrupoPendencia = (typeof GrupoPendencia)[keyof typeof GrupoPendencia];

/**
 * O recorte de cada grupo, no formato que o `where` do Prisma consome.
 *
 * `status` é obrigatório — é ele que torna os grupos mutuamente exclusivos.
 * `responsavelId: null` (e não a ausência da chave) é o que expressa "ainda sem
 * responsável" para o Prisma.
 */
export type FiltroPendencia = {
  status: StatusRnc;
  responsavelId?: string | null;
};

/** Um grupo do modal: o rótulo e o recorte que o alimenta. */
export type Pendencia = {
  grupo: GrupoPendencia;
  where: FiltroPendencia;
};

/**
 * Os grupos de pendência do perfil, **na ordem em que aparecem no modal**.
 *
 * Papel desconhecido recebe só o grupo pessoal (negação por padrão) — um dado de
 * cadastro estranho não pode entregar a fila inteira da qualidade.
 */
export function pendenciasDe(usuario: UsuarioSessao): Pendencia[] {
  const minhaTratativa: Pendencia = {
    grupo: GrupoPendencia.MINHA_TRATATIVA,
    where: { status: StatusRnc.EM_TRATATIVA, responsavelId: usuario.id },
  };

  if (usuario.papel !== Papel.RGQ) return [minhaTratativa];

  return [
    minhaTratativa,
    {
      grupo: GrupoPendencia.SEM_RESPONSAVEL,
      where: { status: StatusRnc.ABERTA, responsavelId: null },
    },
    {
      // Sem `responsavelId`: quem verifica a eficácia é a Gestão da Qualidade,
      // seja quem for o responsável que tratou — inclusive o próprio RGQ.
      grupo: GrupoPendencia.AGUARDANDO_VERIFICACAO,
      where: { status: StatusRnc.AGUARDANDO_VERIFICACAO },
    },
  ];
}
