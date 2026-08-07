import { redirect } from 'next/navigation';

import { ehRgq } from '@rnc/core';
import { prisma } from '@rnc/db';

import { lerSessao } from '@/lib/sessao';

import { TabelaSetores } from './tabela-setores';

/**
 * Gestão de setores (escopo §5.10) — **exclusiva do RGQ**.
 *
 * Server Component. A guarda usa `lerSessao()` + `redirect`, não
 * `exigirSessao()`: em navegação a resposta certa é levar a pessoa para o login
 * ou para `/acesso-negado`, não estourar erro na tela. `exigirSessao()` é para
 * as server actions.
 *
 * O papel vem do BANCO (`lerSessao` lê a cada request), então rebaixar alguém
 * em `/usuarios` tira o acesso a esta tela já no request seguinte.
 *
 * Ordem da lista: ativos primeiro, depois alfabética. Inativos continuam
 * visíveis aqui de propósito — é a única tela onde dá para reativá-los, e o
 * escopo §2 é explícito em que setor não é excluído, é inativado.
 */
export default async function SetoresPage() {
  const sessao = await lerSessao();

  if (!sessao) redirect('/login');
  if (!ehRgq(sessao.papel)) redirect('/acesso-negado');

  const setores = await prisma.setor.findMany({
    select: { id: true, nome: true, ativo: true },
    orderBy: [{ ativo: 'desc' }, { nome: 'asc' }],
  });

  return (
    <div className="space-y-4 py-4">
      <div>
        <h1 className="text-xl font-semibold">Setores</h1>
        <p className="text-muted-foreground text-sm">
          Criar, renomear e inativar setores. Setor inativado some das seleções e
          permanece no histórico das RNC já registradas.
        </p>
      </div>

      <TabelaSetores setores={setores} />
    </div>
  );
}
