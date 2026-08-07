'use client';

import { useEffect, useState, type FormEvent } from 'react';

import { Papel, usuarioCriarSchema, usuarioEditarSchema } from '@rnc/core';

import { criarUsuario, editarUsuario } from '@/app/actions/usuarios';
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  PAPEIS_SELECIONAVEIS,
  opcoesSetor,
  rotuloPapel,
  type OpcaoSetor,
} from '@/lib/cadastros';

/**
 * Modal de criar/editar usuário (escopo §5.9).
 *
 * Valida com os MESMOS schemas de `@rnc/core` que as actions revalidam, e usa
 * schemas **diferentes** para cada modo — que é o ponto: `usuarioEditarSchema`
 * não tem `username`.
 *
 * `username` é somente leitura na edição (decisão 2 do plano): ele aparece no
 * carimbo de assinatura, que é derivado na renderização, então renomear alguém
 * reescreveria retroativamente as assinaturas já dadas. O campo continua
 * visível — esconder deixaria o RGQ sem saber de quem é o cadastro aberto.
 *
 * Situação e perfil usam `Select` porque não há `checkbox` vendorizado, e não
 * vale acrescentar um componente por causa de um booleano.
 */

export type UsuarioEmEdicao = {
  id: string;
  username: string;
  nome: string;
  papel: Papel;
  ativo: boolean;
  setor: OpcaoSetor;
};

export function FormUsuario({
  aberto,
  usuario,
  setoresAtivos,
  onAbertoChange,
  onSalvo,
  onSenhaTemporaria,
}: {
  aberto: boolean;
  /** `null` = criação. */
  usuario: UsuarioEmEdicao | null;
  setoresAtivos: OpcaoSetor[];
  onAbertoChange: (aberto: boolean) => void;
  onSalvo: () => void;
  /** Chamado na criação, com a senha para entregar à pessoa. */
  onSenhaTemporaria: (dados: { username: string; senha: string }) => void;
}) {
  const editando = usuario !== null;

  const [username, setUsername] = useState('');
  const [nome, setNome] = useState('');
  const [setorId, setSetorId] = useState('');
  const [papel, setPapel] = useState<Papel>(Papel.COMUM);
  const [ativo, setAtivo] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  // Recarrega os campos sempre que o diálogo abre (ou troca de alvo): reabrir
  // com o cadastro anterior preenchido faria o RGQ salvar dados de outra pessoa.
  useEffect(() => {
    if (!aberto) return;

    setUsername(usuario?.username ?? '');
    setNome(usuario?.nome ?? '');
    setSetorId(usuario?.setor.id ?? '');
    setPapel(usuario?.papel ?? Papel.COMUM);
    setAtivo(usuario?.ativo ?? true);
    setErro(null);
    setEnviando(false);
  }, [aberto, usuario]);

  // Setores inativos somem da seleção (T3.3) — menos o setor atual de quem está
  // sendo editado, senão o formulário não consegue representar o valor corrente.
  const opcoes = opcoesSetor(setoresAtivos, usuario?.setor ?? null);

  async function aoEnviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    setErro(null);

    if (editando) {
      const analise = usuarioEditarSchema.safeParse({
        id: usuario.id,
        nome,
        setorId,
        papel,
        ativo,
      });

      if (!analise.success) {
        setErro(analise.error.issues[0]?.message ?? 'Verifique os campos.');
        return;
      }

      setEnviando(true);
      try {
        const resultado = await editarUsuario(analise.data);
        if (!resultado.ok) {
          setErro(resultado.mensagem);
          return;
        }
        onAbertoChange(false);
        onSalvo();
      } catch {
        setErro('Não foi possível salvar agora. Tente novamente.');
      } finally {
        setEnviando(false);
      }
      return;
    }

    const analise = usuarioCriarSchema.safeParse({ username, nome, setorId, papel });
    if (!analise.success) {
      setErro(analise.error.issues[0]?.message ?? 'Verifique os campos.');
      return;
    }

    setEnviando(true);
    try {
      const resultado = await criarUsuario(analise.data);
      if (!resultado.ok) {
        setErro(resultado.mensagem);
        return;
      }

      onAbertoChange(false);
      // A senha só existe neste retorno — quem a mostra é a tabela, uma vez.
      onSenhaTemporaria({
        username: analise.data.username,
        senha: resultado.senhaTemporaria,
      });
      onSalvo();
    } catch {
      setErro('Não foi possível criar o usuário agora. Tente novamente.');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Dialog open={aberto} onOpenChange={onAbertoChange}>
      <DialogContent>
        <form onSubmit={aoEnviar} noValidate>
          <DialogHeader>
            <DialogTitle>{editando ? 'Editar usuário' : 'Novo usuário'}</DialogTitle>
            <DialogDescription>
              {editando
                ? 'O nome de usuário não pode ser alterado: ele aparece nas assinaturas já registradas.'
                : 'Uma senha temporária será gerada e mostrada uma única vez, para você entregar à pessoa.'}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="username">
                Usuário {!editando && <span aria-hidden="true">*</span>}
              </Label>
              <Input
                id="username"
                value={username}
                onChange={(evento) => setUsername(evento.target.value)}
                autoComplete="off"
                required={!editando}
                disabled={enviando || editando}
                readOnly={editando}
                aria-describedby={editando ? 'ajuda-username' : undefined}
              />
              {editando && (
                <p id="ajuda-username" className="text-muted-foreground text-xs">
                  Somente leitura — aparece no carimbo das assinaturas.
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="nome">
                Nome completo <span aria-hidden="true">*</span>
              </Label>
              <Input
                id="nome"
                value={nome}
                onChange={(evento) => setNome(evento.target.value)}
                required
                disabled={enviando}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="setor">
                Setor <span aria-hidden="true">*</span>
              </Label>
              <Select
                value={setorId}
                onValueChange={setSetorId}
                disabled={enviando}
              >
                <SelectTrigger id="setor" className="w-full">
                  <SelectValue placeholder="Selecione o setor" />
                </SelectTrigger>
                <SelectContent>
                  {opcoes.map((setor) => (
                    <SelectItem key={setor.id} value={setor.id}>
                      {setor.nome}
                      {!setor.ativo && ' (inativo)'}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="papel">
                Perfil <span aria-hidden="true">*</span>
              </Label>
              <Select
                value={papel}
                onValueChange={(valor) => setPapel(valor as Papel)}
                disabled={enviando}
              >
                <SelectTrigger id="papel" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PAPEIS_SELECIONAVEIS.map((opcao) => (
                    <SelectItem key={opcao} value={opcao}>
                      {rotuloPapel(opcao)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {editando && (
              <div className="space-y-2">
                <Label htmlFor="situacao">Situação</Label>
                <Select
                  value={ativo ? 'ativo' : 'inativo'}
                  onValueChange={(valor) => setAtivo(valor === 'ativo')}
                  disabled={enviando}
                >
                  <SelectTrigger id="situacao" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ativo">Ativo</SelectItem>
                    <SelectItem value="inativo">Inativo</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}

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
              onClick={() => onAbertoChange(false)}
              disabled={enviando}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={enviando}>
              {enviando ? 'Salvando…' : editando ? 'Salvar' : 'Criar usuário'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
