'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { Papel } from '@rnc/core';

import { definirSituacaoUsuario, resetarSenha } from '@/app/actions/usuarios';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { rotuloPapel, type OpcaoSetor } from '@/lib/cadastros';

import { FormUsuario, type UsuarioEmEdicao } from './form-usuario';

/**
 * Tabela de usuários com as ações por linha (escopo §5.9).
 *
 * Três coisas acontecem aqui:
 *
 * - **Editar** abre o `FormUsuario` (que usa o schema sem `username`).
 * - **Inativar/reativar** chama `definirSituacaoUsuario`. Quando o alvo é o
 *   último RGQ ativo, a action recusa e a mensagem explícita aparece na linha —
 *   é bloqueio duro, não confirmação (escopo §2).
 * - **Resetar senha** mostra a temporária **uma única vez**, com aviso claro de
 *   que ela não será exibida de novo. Não há como reabrir: o servidor só guarda
 *   o hash.
 */

type UsuarioListado = {
  id: string;
  username: string;
  nome: string;
  papel: Papel;
  ativo: boolean;
  setor: OpcaoSetor;
};

/** Senha recém-gerada, à espera de ser entregue. */
type SenhaEntregavel = { username: string; senha: string };

export function TabelaUsuarios({
  usuarios,
  setoresAtivos,
}: {
  usuarios: UsuarioListado[];
  setoresAtivos: OpcaoSetor[];
}) {
  const router = useRouter();

  const [formAberto, setFormAberto] = useState(false);
  const [emEdicao, setEmEdicao] = useState<UsuarioEmEdicao | null>(null);
  const [senha, setSenha] = useState<SenhaEntregavel | null>(null);
  const [alvoReset, setAlvoReset] = useState<UsuarioListado | null>(null);
  const [erroPorUsuario, setErroPorUsuario] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState<string | null>(null);

  function registrarErro(id: string, mensagem: string) {
    setErroPorUsuario((anterior) => ({ ...anterior, [id]: mensagem }));
  }

  function limparErro(id: string) {
    setErroPorUsuario((anterior) => {
      if (!(id in anterior)) return anterior;
      const proximo = { ...anterior };
      delete proximo[id];
      return proximo;
    });
  }

  function abrirCriacao() {
    setEmEdicao(null);
    setFormAberto(true);
  }

  function abrirEdicao(usuario: UsuarioListado) {
    setEmEdicao({
      id: usuario.id,
      username: usuario.username,
      nome: usuario.nome,
      papel: usuario.papel,
      ativo: usuario.ativo,
      setor: usuario.setor,
    });
    setFormAberto(true);
  }

  async function alternarSituacao(usuario: UsuarioListado) {
    limparErro(usuario.id);
    setOcupado(usuario.id);

    try {
      const resultado = await definirSituacaoUsuario({
        id: usuario.id,
        ativo: !usuario.ativo,
      });

      if (!resultado.ok) {
        // Inclui a recusa do último RGQ ativo, com a mensagem que o core montou.
        registrarErro(usuario.id, resultado.mensagem);
        return;
      }

      router.refresh();
    } catch {
      registrarErro(usuario.id, 'Não foi possível alterar agora. Tente novamente.');
    } finally {
      setOcupado(null);
    }
  }

  async function confirmarReset(usuario: UsuarioListado) {
    limparErro(usuario.id);
    setOcupado(usuario.id);

    try {
      const resultado = await resetarSenha({ id: usuario.id });

      if (!resultado.ok) {
        registrarErro(usuario.id, resultado.mensagem);
        setAlvoReset(null);
        return;
      }

      setAlvoReset(null);
      setSenha({ username: usuario.username, senha: resultado.senhaTemporaria });
      router.refresh();
    } catch {
      registrarErro(usuario.id, 'Não foi possível resetar a senha agora.');
      setAlvoReset(null);
    } finally {
      setOcupado(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button onClick={abrirCriacao}>Novo usuário</Button>
      </div>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Nome</TableHead>
            <TableHead>Usuário</TableHead>
            <TableHead>Setor</TableHead>
            <TableHead>Perfil</TableHead>
            <TableHead>Situação</TableHead>
            <TableHead className="text-right">Ações</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {usuarios.length === 0 && (
            <TableRow>
              <TableCell colSpan={6} className="text-muted-foreground text-center">
                Nenhum usuário cadastrado.
              </TableCell>
            </TableRow>
          )}

          {usuarios.map((usuario) => {
            const erro = erroPorUsuario[usuario.id];
            const travado = ocupado === usuario.id;

            return (
              <TableRow key={usuario.id}>
                <TableCell className="font-medium">
                  {usuario.nome}
                  {erro && (
                    <p role="alert" className="text-destructive mt-1 text-xs font-normal">
                      {erro}
                    </p>
                  )}
                </TableCell>
                <TableCell className="text-muted-foreground">{usuario.username}</TableCell>
                <TableCell>
                  {usuario.setor.nome}
                  {!usuario.setor.ativo && (
                    <span className="text-muted-foreground text-xs"> (inativo)</span>
                  )}
                </TableCell>
                <TableCell>{rotuloPapel(usuario.papel)}</TableCell>
                <TableCell>
                  <Badge variant={usuario.ativo ? 'default' : 'secondary'}>
                    {usuario.ativo ? 'Ativo' : 'Inativo'}
                  </Badge>
                </TableCell>
                <TableCell className="space-x-2 text-right whitespace-nowrap">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => abrirEdicao(usuario)}
                    disabled={travado}
                  >
                    Editar
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setAlvoReset(usuario)}
                    disabled={travado}
                  >
                    Resetar senha
                  </Button>
                  <Button
                    variant={usuario.ativo ? 'outline' : 'default'}
                    size="sm"
                    onClick={() => void alternarSituacao(usuario)}
                    disabled={travado}
                  >
                    {usuario.ativo ? 'Inativar' : 'Reativar'}
                  </Button>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>

      <FormUsuario
        aberto={formAberto}
        usuario={emEdicao}
        setoresAtivos={setoresAtivos}
        onAbertoChange={setFormAberto}
        onSalvo={() => router.refresh()}
        onSenhaTemporaria={setSenha}
      />

      {/* Confirmação do reset */}
      <Dialog
        open={alvoReset !== null}
        onOpenChange={(aberto) => {
          if (!aberto) setAlvoReset(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Resetar senha</DialogTitle>
            <DialogDescription>
              Uma senha temporária será gerada e mostrada uma única vez. A senha
              atual deixa de valer imediatamente, e a pessoa terá que trocá-la no
              próximo acesso.
            </DialogDescription>
          </DialogHeader>

          <p className="py-4 text-sm font-medium">
            {alvoReset?.nome} ({alvoReset?.username})
          </p>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setAlvoReset(null)}
              disabled={ocupado !== null}
            >
              Cancelar
            </Button>
            <Button
              disabled={ocupado !== null}
              onClick={() => {
                if (alvoReset) void confirmarReset(alvoReset);
              }}
            >
              {ocupado !== null ? 'Gerando…' : 'Gerar senha temporária'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Exibição ÚNICA da senha temporária */}
      <Dialog
        open={senha !== null}
        onOpenChange={(aberto) => {
          if (!aberto) setSenha(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Senha temporária</DialogTitle>
            <DialogDescription>
              Anote ou copie agora: esta senha <strong>não será mostrada de novo</strong>.
              O sistema guarda apenas o resumo criptográfico dela.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2 py-4">
            <p className="text-muted-foreground text-sm">
              Usuário: <span className="font-medium">{senha?.username}</span>
            </p>
            <p className="bg-muted rounded-md p-3 text-center font-mono text-lg tracking-widest select-all">
              {senha?.senha}
            </p>
            <p className="text-muted-foreground text-xs">
              No primeiro acesso o sistema exigirá a troca desta senha.
            </p>
          </div>

          <DialogFooter>
            <Button onClick={() => setSenha(null)}>Já anotei</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
