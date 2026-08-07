'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';

import { setorSchema, type ImpedimentoSetor } from '@rnc/core';

import {
  criarSetor,
  definirSituacaoSetor,
  renomearSetor,
  type ContagensSetor,
} from '@/app/actions/setores';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

/**
 * Tabela de setores com os diálogos de criar, renomear e inativar (§5.10).
 *
 * Client Component porque tem estado, handlers e diálogos. Valida com o MESMO
 * `setorSchema` de `@rnc/core` que a action revalida — a mensagem é idêntica dos
 * dois lados e a validação daqui é conveniência, nunca a barreira.
 *
 * O diálogo de inativação é o ponto interessante: ele não sabe de antemão se o
 * setor tem impacto. Envia sem confirmação, e **é a action que responde** se
 * precisa de confirmação, com as contagens do momento. Só então o aviso aparece
 * e o segundo envio leva `confirmado: true`. Quem reconta é sempre o servidor.
 */

type Setor = {
  id: string;
  nome: string;
  ativo: boolean;
};

/** Texto do impedimento, com a contagem que o justifica. */
function textoImpedimento(
  impedimento: ImpedimentoSetor,
  contagens: ContagensSetor,
): string {
  if (impedimento === 'USUARIOS_ATIVOS') {
    const n = contagens.usuariosAtivos;
    return n === 1 ? '1 usuário ativo neste setor' : `${n} usuários ativos neste setor`;
  }

  const n = contagens.rncsEmAberto;
  return n === 1 ? '1 RNC em aberto neste setor' : `${n} RNC em aberto neste setor`;
}

export function TabelaSetores({ setores }: { setores: Setor[] }) {
  const router = useRouter();

  const [emEdicao, setEmEdicao] = useState<Setor | null>(null);
  const [criando, setCriando] = useState(false);
  const [nome, setNome] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const [alvoSituacao, setAlvoSituacao] = useState<Setor | null>(null);
  const [aviso, setAviso] = useState<{
    impedimentos: ImpedimentoSetor[];
    contagens: ContagensSetor;
  } | null>(null);

  function fecharFormulario() {
    setCriando(false);
    setEmEdicao(null);
    setNome('');
    setErro(null);
    setEnviando(false);
  }

  function fecharSituacao() {
    setAlvoSituacao(null);
    setAviso(null);
    setErro(null);
    setEnviando(false);
  }

  function abrirCriacao() {
    setCriando(true);
    setEmEdicao(null);
    setNome('');
    setErro(null);
  }

  function abrirRenomeacao(setor: Setor) {
    setEmEdicao(setor);
    setCriando(false);
    setNome(setor.nome);
    setErro(null);
  }

  async function aoSalvarNome(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    setErro(null);

    const analise = setorSchema.safeParse({ nome });
    if (!analise.success) {
      setErro(analise.error.issues[0]?.message ?? 'Informe o nome do setor.');
      return;
    }

    setEnviando(true);
    try {
      const resultado = emEdicao
        ? await renomearSetor({ id: emEdicao.id, nome: analise.data.nome })
        : await criarSetor({ nome: analise.data.nome });

      if (!resultado.ok) {
        setErro(resultado.mensagem);
        return;
      }

      fecharFormulario();
      router.refresh();
    } catch {
      setErro('Não foi possível salvar agora. Tente novamente.');
    } finally {
      setEnviando(false);
    }
  }

  /**
   * Envia a mudança de situação. Sem `confirmado` na primeira tentativa: se a
   * action pedir confirmação, o aviso aparece e o próximo clique reenvia com
   * `confirmado: true`.
   */
  async function aoDefinirSituacao(setor: Setor, confirmado: boolean) {
    setErro(null);
    setEnviando(true);

    try {
      const resultado = await definirSituacaoSetor({
        id: setor.id,
        ativo: !setor.ativo,
        ...(confirmado ? { confirmado: true } : {}),
      });

      if (resultado.ok) {
        fecharSituacao();
        router.refresh();
        return;
      }

      if ('confirmacaoNecessaria' in resultado) {
        setAviso({ impedimentos: resultado.impedimentos, contagens: resultado.contagens });
        return;
      }

      setErro(resultado.mensagem);
    } catch {
      setErro('Não foi possível alterar o setor agora. Tente novamente.');
    } finally {
      setEnviando(false);
    }
  }

  const formularioAberto = criando || emEdicao !== null;

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button onClick={abrirCriacao}>Novo setor</Button>
      </div>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Setor</TableHead>
            <TableHead>Situação</TableHead>
            <TableHead className="text-right">Ações</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {setores.length === 0 && (
            <TableRow>
              <TableCell colSpan={3} className="text-muted-foreground text-center">
                Nenhum setor cadastrado.
              </TableCell>
            </TableRow>
          )}

          {setores.map((setor) => (
            <TableRow key={setor.id}>
              <TableCell className="font-medium">{setor.nome}</TableCell>
              <TableCell>
                <Badge variant={setor.ativo ? 'default' : 'secondary'}>
                  {setor.ativo ? 'Ativo' : 'Inativo'}
                </Badge>
              </TableCell>
              <TableCell className="space-x-2 text-right">
                <Button variant="outline" size="sm" onClick={() => abrirRenomeacao(setor)}>
                  Renomear
                </Button>
                <Button
                  variant={setor.ativo ? 'outline' : 'default'}
                  size="sm"
                  onClick={() => {
                    setAlvoSituacao(setor);
                    setAviso(null);
                    setErro(null);
                  }}
                >
                  {setor.ativo ? 'Inativar' : 'Reativar'}
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      {/* Criar / renomear */}
      <Dialog
        open={formularioAberto}
        onOpenChange={(aberto) => {
          if (!aberto) fecharFormulario();
        }}
      >
        <DialogContent>
          <form onSubmit={aoSalvarNome} noValidate>
            <DialogHeader>
              <DialogTitle>{emEdicao ? 'Renomear setor' : 'Novo setor'}</DialogTitle>
              <DialogDescription>
                O nome do setor aparece nas listas de RNC e nas seleções de responsável.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-2 py-4">
              <Label htmlFor="nome-setor">
                Nome <span aria-hidden="true">*</span>
              </Label>
              <Input
                id="nome-setor"
                value={nome}
                onChange={(evento) => setNome(evento.target.value)}
                autoFocus
                required
                disabled={enviando}
              />
              {erro !== null && (
                <p role="alert" className="text-destructive text-sm">
                  {erro}
                </p>
              )}
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={fecharFormulario}
                disabled={enviando}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={enviando}>
                {enviando ? 'Salvando…' : 'Salvar'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Inativar / reativar */}
      <Dialog
        open={alvoSituacao !== null}
        onOpenChange={(aberto) => {
          if (!aberto) fecharSituacao();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {alvoSituacao?.ativo ? 'Inativar setor' : 'Reativar setor'}
            </DialogTitle>
            <DialogDescription>
              {alvoSituacao?.ativo
                ? 'O setor some das seleções e permanece no histórico das RNC já registradas. Nada é excluído.'
                : 'O setor volta a aparecer nas seleções.'}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-4 text-sm">
            <p className="font-medium">{alvoSituacao?.nome}</p>

            {aviso !== null && (
              <div
                role="alert"
                className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200"
              >
                <p className="font-medium">Este setor ainda tem vínculos ativos:</p>
                <ul className="list-inside list-disc">
                  {aviso.impedimentos.map((impedimento) => (
                    <li key={impedimento}>
                      {textoImpedimento(impedimento, aviso.contagens)}
                    </li>
                  ))}
                </ul>
                <p>
                  Inativar mesmo assim não apaga nada, mas o setor deixa de ser
                  oferecido em novas seleções.
                </p>
              </div>
            )}

            {erro !== null && (
              <p role="alert" className="text-destructive">
                {erro}
              </p>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={fecharSituacao} disabled={enviando}>
              Cancelar
            </Button>
            <Button
              variant={aviso === null ? 'default' : 'destructive'}
              disabled={enviando}
              onClick={() => {
                if (alvoSituacao) void aoDefinirSituacao(alvoSituacao, aviso !== null);
              }}
            >
              {enviando
                ? 'Salvando…'
                : aviso !== null
                  ? 'Inativar mesmo assim'
                  : alvoSituacao?.ativo
                    ? 'Inativar'
                    : 'Reativar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
