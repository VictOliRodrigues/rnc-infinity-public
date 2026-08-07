import {
  pendenciasRacDe,
  whereVisibilidadeRac,
  type FiltroPendenciaRac,
  type UsuarioSessao,
} from '@rnc/core';
import { prisma } from '@rnc/db';

/**
 * Consultas do sino de pendências do RAC (§7.4) — espelha `lib/pendencias.ts`.
 *
 * O sino responde **"o que eu preciso responder"**: o RAC `ABERTO`/`EM_TRATAMENTO`
 * cujo responsável pelo processo sou eu. Quem decide os grupos é `pendenciasRacDe`
 * (`@rnc/core/pendencias-rac`) — aqui só se consulta, sempre compondo o recorte do
 * grupo com `whereVisibilidadeRac` sob `AND`.
 *
 * Junto com `lib/consulta-rac.ts`, é onde `prisma.rac` é consultado com
 * visibilidade.
 */

/** Campos que cada linha do sino exibe. `select` explícito — nada de `senhaHash`. */
const SELECAO_PENDENCIA_RAC = {
  id: true,
  numero: true,
  status: true,
  dataAbertura: true,
  assinadoResponsavelProcessoEm: true,
  responsavelProcesso: { select: { nome: true } },
  responsavelProcessoSetor: { select: { nome: true } },
} as const;

/**
 * A cláusula Prisma de um grupo: `statusEm` vira `status: { in: [...] }`.
 *
 * - `responsavelProcessoId` (tratamento) é `string` — no RAC ele é sempre definido
 *   na abertura (§7.1), ao contrário do RNC, onde há a fila "sem responsável".
 * - `acaoDe` (§7.4) vira o **filtro de relação** `acoes: { some: { responsavelId,
 *   concluida: false } }` — o RAC em que eu tenho ao menos uma ação do plano ainda
 *   em aberto. É o mesmo `acoes: { some }` da visibilidade (E11).
 */
type WhereGrupoRac = {
  status: { in: StatusRacValor[] };
  responsavelProcessoId?: string;
  acoes?: { some: { responsavelId: string; concluida: boolean } };
};

/** Alias local — o tipo do enum, sem reimportar o valor. */
type StatusRacValor = FiltroPendenciaRac['statusEm'][number];

function whereDoGrupo(filtro: FiltroPendenciaRac): WhereGrupoRac {
  const where: WhereGrupoRac = { status: { in: [...filtro.statusEm] } };
  if (typeof filtro.responsavelProcessoId === 'string') {
    where.responsavelProcessoId = filtro.responsavelProcessoId;
  }
  if (typeof filtro.acaoDe === 'string') {
    where.acoes = { some: { responsavelId: filtro.acaoDe, concluida: false } };
  }
  return where;
}

/**
 * O número do sino de RAC, numa consulta só. Os grupos podem se sobrepor (um RAC
 * `EM_TRATAMENTO` pode ser o meu tratamento **e** ter uma ação minha), mas o
 * `count` conta **linhas** de `Rac`: uma que casa com mais de um ramo do `OR`
 * entra uma vez só — sem contagem dupla.
 */
export async function contarPendenciasRac(sessao: UsuarioSessao): Promise<number> {
  const grupos = pendenciasRacDe(sessao);

  return prisma.rac.count({
    where: {
      AND: [
        whereVisibilidadeRac(sessao),
        { OR: grupos.map((pendencia) => whereDoGrupo(pendencia.where)) },
      ],
    },
  });
}

/** O conteúdo do sino: todos os grupos do perfil, cada um do mais antigo. */
export async function listarPendenciasRac(sessao: UsuarioSessao) {
  const visibilidade = whereVisibilidadeRac(sessao);

  return Promise.all(
    pendenciasRacDe(sessao).map(async (pendencia) => ({
      grupo: pendencia.grupo,
      itens: await prisma.rac.findMany({
        where: { AND: [visibilidade, whereDoGrupo(pendencia.where)] },
        orderBy: { dataAbertura: 'asc' },
        select: SELECAO_PENDENCIA_RAC,
      }),
    })),
  );
}

/** Reexportadas de `lib/rota-pendencia-rac.ts` (sem Prisma — o sino é client). */
export { rotaPendenciaRac, tituloPendenciaRac } from './rota-pendencia-rac';
