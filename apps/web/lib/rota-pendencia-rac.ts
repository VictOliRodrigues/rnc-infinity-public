import { GrupoPendenciaRac } from '@rnc/core';

/**
 * Destino do clique e título de cada grupo do sino de RAC (§7.4) — espelha
 * `lib/rota-pendencia.ts`.
 *
 * Mora num módulo próprio (sem Prisma) por causa da fronteira cliente/servidor: o
 * sino é Client Component, e `lib/pendencias-rac.ts` importa o Prisma no topo.
 * `lib/pendencias-rac.ts` **reexporta** estas funções.
 *
 * Todos os grupos levam ao **detalhe** do RAC (`/rac/[id]`), como
 * `SEM_RESPONSAVEL` no RNC: quando um grupo não mapeia para uma única tela de ação,
 * leva ao detalhe. `MEU_TRATAMENTO` cobre dois estados (Tratar / Concluir);
 * `MINHAS_ACOES` leva ao plano de ação, onde a linha tem o botão "Concluir";
 * `VERIFICACAO` leva ao detalhe, de onde o RGQ abre a verificação.
 */
export function rotaPendenciaRac(grupo: GrupoPendenciaRac, id: string): string {
  switch (grupo) {
    case GrupoPendenciaRac.MEU_TRATAMENTO:
    case GrupoPendenciaRac.MINHAS_ACOES:
    case GrupoPendenciaRac.VERIFICACAO:
    default:
      return `/rac/${id}`;
  }
}

/** Título de cada grupo no sino, na linguagem de quem lê. */
const TITULOS_RAC: Record<GrupoPendenciaRac, string> = {
  [GrupoPendenciaRac.MEU_TRATAMENTO]: 'Aguardando o seu tratamento',
  [GrupoPendenciaRac.MINHAS_ACOES]: 'Ações do plano sob sua responsabilidade',
  [GrupoPendenciaRac.VERIFICACAO]: 'Aguardando a sua verificação',
};

/** Rótulo do grupo; fallback neutro, como os demais mapas de UI. */
export function tituloPendenciaRac(grupo: GrupoPendenciaRac): string {
  return TITULOS_RAC[grupo] ?? 'Pendências do RAC';
}
