import { redirect } from 'next/navigation';

import { ehRgq } from '@rnc/core';
import { prisma } from '@rnc/db';

import { lerSessao } from '@/lib/sessao';

import { TabelaUsuarios } from './tabela-usuarios';

/**
 * Gestão de usuários (escopo §5.9) — **exclusiva do RGQ**.
 *
 * Server Component com a mesma guarda de `/setores`: `lerSessao()` + `redirect`,
 * com o papel lido do banco a cada request.
 *
 * Duas leituras, com `select` explícito nas duas — `senhaHash` não sai daqui:
 *
 * - **usuários**, com o setor embutido, ativos primeiro e depois alfabético.
 *   Inativos continuam listados: é onde se reativa alguém, e o histórico das
 *   RNC deles permanece (§2 — usuário não é excluído).
 * - **setores ativos**, para o seletor do formulário. O filtro de "some das
 *   seleções" (T3.3) é aplicado em `opcoesSetor`, que ainda acrescenta de volta
 *   o setor atual de quem está sendo editado, mesmo inativo.
 */
export default async function UsuariosPage() {
  const sessao = await lerSessao();

  if (!sessao) redirect('/login');
  if (!ehRgq(sessao.papel)) redirect('/acesso-negado');

  const [usuarios, setoresAtivos] = await Promise.all([
    prisma.usuario.findMany({
      select: {
        id: true,
        username: true,
        nome: true,
        papel: true,
        ativo: true,
        setor: { select: { id: true, nome: true, ativo: true } },
      },
      orderBy: [{ ativo: 'desc' }, { nome: 'asc' }],
    }),
    prisma.setor.findMany({
      where: { ativo: true },
      select: { id: true, nome: true, ativo: true },
      orderBy: { nome: 'asc' },
    }),
  ]);

  return (
    <div className="space-y-4 py-4">
      <div>
        <h1 className="text-xl font-semibold">Usuários</h1>
        <p className="text-muted-foreground text-sm">
          Criar, editar, inativar e resetar senha. Não existe autocadastro nem
          recuperação por e-mail — a senha temporária é entregue pela Gestão da
          Qualidade.
        </p>
      </div>

      <TabelaUsuarios usuarios={usuarios} setoresAtivos={setoresAtivos} />
    </div>
  );
}
