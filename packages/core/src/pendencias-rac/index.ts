/**
 * Grupos de pendência do RAC (§7.3 e §7.4 do módulo) — o sino do RAC. E11
 * entregou o grupo do responsável pelo processo; a **E12** acrescenta o do
 * responsável de ação e o do RGQ (verificação).
 *
 * **Espelha `pendencias/index.ts` do RNC**, com a distinção de sempre: o modal é
 * **"o que eu preciso responder"**, e não "o que eu enxergo" (isso é a
 * visibilidade). Por isso o líder recebe **exatamente** os mesmos grupos do comum,
 * e `pendenciasRacDe` ramifica por papel só para dar ao RGQ a fila de verificação
 * — como `pendenciasDe` no RNC.
 *
 * Três grupos depois da E12:
 *
 * - `MEU_TRATAMENTO` (todos) — o RAC `ABERTO`/`EM_TRATAMENTO` cujo
 *   `responsavelProcessoId` sou eu (§7.2).
 * - `MINHAS_ACOES` (todos) — o RAC `EM_TRATAMENTO` em que eu sou responsável por
 *   uma ação do plano ainda em aberto (§7.4). Usa `acaoDe`, que a camada de dados
 *   mapeia para `acoes: { some: { responsavelId, concluida: false } }`.
 * - `VERIFICACAO` (só o RGQ) — o RAC `AGUARDANDO_VERIFICACAO`, **sem** filtro de
 *   responsável (o RGQ verifica qualquer um, §7.3).
 *
 * Invariante coberta por teste: **nenhum grupo aponta para estado encerrado** —
 * pendência de RAC encerrado é trabalho fantasma, e o contador do sino mostraria
 * um número que nunca zera.
 *
 * Valores puros: sem I/O, sem Prisma.
 */

import { Papel, StatusRac } from '../enums';
import type { UsuarioSessao } from '../tipos';

/**
 * Os grupos do sino do RAC. Const object + type derivado — mesma forma dos enums
 * do core, para atravessar a fronteira com a UI sem atrito.
 */
export const GrupoPendenciaRac = {
  /** Tratamento que **eu** (responsável pelo processo) preciso responder. */
  MEU_TRATAMENTO: 'MEU_TRATAMENTO',
  /** Ações do plano que **eu** (responsável da ação) preciso concluir. */
  MINHAS_ACOES: 'MINHAS_ACOES',
  /** RAC aguardando a verificação do RGQ (§7.3). */
  VERIFICACAO: 'VERIFICACAO',
} as const;
export type GrupoPendenciaRac = (typeof GrupoPendenciaRac)[keyof typeof GrupoPendenciaRac];

/**
 * O recorte de cada grupo, no formato que o `where` do Prisma consome.
 *
 * - `statusEm` é lista — quem consulta espalha em `status: { in: [...statusEm] }`.
 * - `responsavelProcessoId` identifica o dono do tratamento.
 * - `acaoDe` identifica o dono de uma **ação** do plano; a camada de dados o
 *   mapeia para `acoes: { some: { responsavelId: acaoDe, concluida: false } }`.
 *
 * Um grupo usa `responsavelProcessoId` **ou** `acaoDe`, nunca os dois — são eixos
 * de pendência diferentes.
 */
export type FiltroPendenciaRac = {
  statusEm: StatusRac[];
  responsavelProcessoId?: string | null;
  acaoDe?: string | null;
};

/** Um grupo do sino: o rótulo e o recorte que o alimenta. */
export type PendenciaRac = {
  grupo: GrupoPendenciaRac;
  where: FiltroPendenciaRac;
};

/**
 * Os grupos de pendência de RAC do usuário.
 *
 * Objeto novo a cada chamada (as listas `statusEm` não são compartilhadas entre
 * invocações — um `.push()` distraído não corromperia o grupo do processo todo).
 * O RGQ ganha a fila de verificação a mais; os demais recebem só o tratamento e
 * as próprias ações. O líder recebe o mesmo do comum (o sino é "o que eu
 * respondo", §9).
 */
export function pendenciasRacDe(usuario: UsuarioSessao): PendenciaRac[] {
  const grupos: PendenciaRac[] = [
    {
      grupo: GrupoPendenciaRac.MEU_TRATAMENTO,
      where: {
        statusEm: [StatusRac.ABERTO, StatusRac.EM_TRATAMENTO],
        responsavelProcessoId: usuario.id,
      },
    },
    {
      grupo: GrupoPendenciaRac.MINHAS_ACOES,
      where: {
        // As ações só podem ser marcadas concluídas em EM_TRATAMENTO — é a janela
        // em que o plano existe e o RAC ainda não foi para a verificação.
        statusEm: [StatusRac.EM_TRATAMENTO],
        acaoDe: usuario.id,
      },
    },
  ];

  if (usuario.papel === Papel.RGQ) {
    grupos.push({
      grupo: GrupoPendenciaRac.VERIFICACAO,
      // Sem `responsavelProcessoId` nem `acaoDe`: o RGQ verifica qualquer RAC que
      // aguarda verificação.
      where: { statusEm: [StatusRac.AGUARDANDO_VERIFICACAO] },
    });
  }

  return grupos;
}
