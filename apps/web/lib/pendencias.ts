import { pendenciasDe, whereVisibilidade, type UsuarioSessao } from '@rnc/core';
import { prisma } from '@rnc/db';

/**
 * Consultas do modal de pendências (escopo §5.3) — E5 · T5.3.
 *
 * A lista responde "o que eu enxergo"; o modal responde **"o que eu preciso
 * responder"**. São perguntas diferentes, e a consequência que §5.3 destaca é
 * sobre o líder de setor: *"ser líder não faz o modal mostrar pendência dos
 * outros"*. Quem decide os grupos é `pendenciasDe` (`@rnc/core/pendencias`) —
 * aqui só se consulta.
 *
 * A visibilidade continua valendo **também aqui**, sob `AND`: um grupo é um
 * recorte de trabalho, não uma autorização. Na prática todo item de pendência já
 * é visível para quem o recebe (é a tratativa dele, ou ele é RGQ), mas a
 * composição fica explícita para que "sem exceção" continue verdadeiro quando
 * alguém acrescentar um grupo novo.
 *
 * Junto com `lib/consulta-rnc.ts`, este é o **único** módulo que consulta
 * `prisma.rnc` em `apps/web`.
 */

/** Campos que cada linha do modal exibe. `select` explícito — nada de `senhaHash`. */
const SELECAO_PENDENCIA = {
  id: true,
  numero: true,
  status: true,
  dataAbertura: true,
  designadoEm: true,
  assinadoResponsavelEm: true,
  emitente: { select: { nome: true } },
  emitenteSetor: { select: { nome: true } },
} as const;

/**
 * O número do sino, numa consulta só — para todos os perfis.
 *
 * Os grupos são mutuamente exclusivos por status (invariante coberta em
 * `@rnc/core/pendencias`), então o `OR` das condições dá o mesmo número que
 * somar contagens separadas, sem contagem dupla. É uma ida ao banco em vez de
 * três, e isso importa porque o contador fica no layout: ele roda em **toda**
 * navegação do sistema.
 */
export async function contarPendencias(sessao: UsuarioSessao): Promise<number> {
  const grupos = pendenciasDe(sessao);

  return prisma.rnc.count({
    where: {
      AND: [whereVisibilidade(sessao), { OR: grupos.map((pendencia) => pendencia.where) }],
    },
  });
}

/**
 * O conteúdo do modal: **todos** os grupos do perfil, cada um com seus itens.
 *
 * Grupo vazio continua saindo da consulta. Dado previsível é dado testável — e
 * quem oculta grupo sem item é o componente, que só o esconde quando algum outro
 * grupo tem item (com todos vazios, mostra uma frase única de "nada pendente").
 * Filtrar aqui deixaria o componente sem como produzir o estado mais comum do
 * modal.
 *
 * Cada grupo vem do mais antigo para o mais novo: o modal existe para dizer o
 * que está esperando há mais tempo.
 */
export async function listarPendencias(sessao: UsuarioSessao) {
  const visibilidade = whereVisibilidade(sessao);

  return Promise.all(
    pendenciasDe(sessao).map(async (pendencia) => ({
      grupo: pendencia.grupo,
      itens: await prisma.rnc.findMany({
        where: { AND: [visibilidade, pendencia.where] },
        orderBy: { dataAbertura: 'asc' },
        select: SELECAO_PENDENCIA,
      }),
    })),
  );
}

/**
 * Destino do clique e título de cada grupo.
 *
 * A implementação mora em `lib/rota-pendencia.ts`, sem Prisma, porque o sino é
 * Client Component e importar deste módulo levaria o Prisma para o bundle do
 * navegador. A reexportação mantém `@/lib/pendencias` como o endereço único das
 * pendências para o servidor e para os testes.
 */
export { rotaPendencia, tituloPendencia } from './rota-pendencia';
