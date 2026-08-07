import { prisma } from '@rnc/db';

/**
 * Candidatos e setores do modal de designação (escopo §5.5) — E6 · T6.1.
 *
 * §5.5: "modal simples: seleciona a **pessoa responsável** — o setor vem do
 * cadastro dela e pode ser ajustado". Este módulo monta as duas listas que o
 * modal oferece.
 *
 * Três decisões:
 *
 * - **Filtra por `ativo`, nunca por `papel`.** Qualquer perfil pode ser
 *   designado, inclusive o RGQ (§11, premissa 3) — e o grupo `MINHA_TRATATIVA`
 *   do RGQ, de E5, depende disso. Um inativo, ao contrário, poria a RNC numa
 *   fila que ninguém mais abre: `lerSessao()` devolve `null` para quem foi
 *   inativado (E3), então ele nem entra para tratá-la.
 * - **`select` explícito, nunca `include`.** O retorno atravessa a fronteira
 *   Server → Client Component (o modal é client) e o payload da página é
 *   serializado no HTML — `include: { setor: true }` traria a linha inteira de
 *   `Usuario`, com `senhaHash`.
 * - **Ordenado por nome.** Um `Select` de pessoas em ordem de cadastro é
 *   inutilizável quando a empresa tem dezenas de nomes.
 *
 * A reconferência de "ainda ativo" no envio é da server action
 * (`app/actions/tratativa.ts`): esta lista é montada quando o modal abre e pode
 * ter envelhecido até o clique.
 */

/**
 * Campos do candidato que o modal consome — nome e username para exibir,
 * `setorId`/`setor.nome` para **preencher** o setor a partir do cadastro dele
 * (§5.5) quando a pessoa é escolhida.
 */
const SELECAO_CANDIDATO = {
  id: true,
  nome: true,
  username: true,
  setorId: true,
  setor: { select: { nome: true } },
} as const;

/** Campos do setor ativo — `id` para o valor, `nome` para o rótulo. */
const SELECAO_SETOR = {
  id: true,
  nome: true,
  ativo: true,
} as const;

/** Um candidato a responsável, como o modal o enxerga. */
export type CandidatoDesignacao = {
  id: string;
  nome: string;
  username: string;
  setorId: string;
  setor: { nome: string } | null;
};

/** Um setor ativo oferecido no ajuste de setor. */
export type SetorDesignacao = { id: string; nome: string; ativo: boolean };

/** As duas listas do modal de designação. */
export type CandidatosDesignacao = {
  candidatos: CandidatoDesignacao[];
  setores: SetorDesignacao[];
};

/**
 * As pessoas e os setores que o modal de designação oferece.
 *
 * Só o RGQ chega até aqui — a página só carrega quando as ações incluem
 * `DESIGNAR`/`REDESIGNAR` (`app/(app)/rnc/[id]/page.tsx`).
 */
export async function listarCandidatosDesignacao(): Promise<CandidatosDesignacao> {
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
