import { prisma } from '@rnc/db';

/**
 * Candidatos e setores do RAC (§7.1) — espelha `lib/designacao.ts`.
 *
 * A abertura escolhe o **responsável pelo processo** entre os usuários ativos, e
 * o setor vem do cadastro dele (editável); as ações do plano (imediatas e
 * corretivas) apontam responsáveis e setores. As duas listas — usuários ativos e
 * setores ativos — servem a todos esses selects.
 *
 * Filtra por `ativo`, nunca por papel (qualquer perfil pode ser responsável);
 * `select` explícito, nunca `include` (o payload atravessa Server → Client e não
 * pode levar `senhaHash`); ordenado por nome.
 */

const SELECAO_CANDIDATO = {
  id: true,
  nome: true,
  username: true,
  setorId: true,
  setor: { select: { nome: true } },
} as const;

const SELECAO_SETOR = {
  id: true,
  nome: true,
  ativo: true,
} as const;

/** Um candidato a responsável (pelo processo ou de ação), como o form o enxerga. */
export type CandidatoRac = {
  id: string;
  nome: string;
  username: string;
  setorId: string;
  setor: { nome: string } | null;
};

/** Um setor ativo oferecido nos selects. */
export type SetorRac = { id: string; nome: string; ativo: boolean };

/** As duas listas que os formulários do RAC oferecem. */
export type CandidatosRac = {
  candidatos: CandidatoRac[];
  setores: SetorRac[];
};

/** As pessoas e os setores ativos para os selects do RAC. */
export async function listarCandidatosRac(): Promise<CandidatosRac> {
  const [candidatos, setores] = await Promise.all([
    prisma.usuario.findMany({
      where: { ativo: true },
      orderBy: { nome: 'asc' },
      select: SELECAO_CANDIDATO,
    }),
    prisma.setor.findMany({
      where: { ativo: true },
      orderBy: { nome: 'asc' },
      select: SELECAO_SETOR,
    }),
  ]);

  return { candidatos, setores };
}
