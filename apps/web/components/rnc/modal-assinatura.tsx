'use client';

import { useEffect, useState, type FormEvent } from 'react';

import { confirmacaoSenhaSchema } from '@rnc/core';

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

/**
 * Modal de reconfirmação de senha para assinar (T2.5).
 *
 * É o **único** ponto de reconfirmação de senha do sistema (escopo §4). As telas
 * de abertura (E4), tratativa (E6) e verificação de eficácia (E7) reutilizam
 * este componente — não recriam o seu próprio.
 *
 * O contrato com quem chama é simples: `onConfirmar(senha)` deve **lançar** se
 * a assinatura não for aceita, e a mensagem do erro é mostrada aqui. É o formato
 * que `lib/assinatura.ts` já produz, inclusive para o bloqueio por tentativas
 * (5 erros em 15 minutos, §4), cuja mensagem traz a hora de liberação.
 *
 * O componente não conhece Prisma, senha armazenada nem regra de negócio: ele
 * só coleta a senha e reporta o que a server action respondeu.
 */
export function ModalAssinatura({
  aberto,
  onAbertoChange,
  titulo = 'Assinar eletronicamente',
  descricao = 'Confirme sua senha para registrar a assinatura. O carimbo grava seu nome, seu usuário e a data e hora.',
  rotuloConfirmar = 'Assinar e enviar',
  onConfirmar,
}: {
  aberto: boolean;
  onAbertoChange: (aberto: boolean) => void;
  titulo?: string;
  descricao?: string;
  rotuloConfirmar?: string;
  onConfirmar: (senha: string) => Promise<void>;
}) {
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  // Fechar (por cancelar, Esc ou clique fora) tem que apagar a senha digitada:
  // reabrir com o campo preenchido é vazamento entre assinaturas diferentes.
  useEffect(() => {
    if (!aberto) {
      setSenha('');
      setErro(null);
      setEnviando(false);
    }
  }, [aberto]);

  async function aoEnviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    setErro(null);

    const analise = confirmacaoSenhaSchema.safeParse({ senha });
    if (!analise.success) {
      setErro(analise.error.issues[0]?.message ?? 'Informe sua senha para assinar.');
      return;
    }

    setEnviando(true);
    try {
      await onConfirmar(analise.data.senha);
      onAbertoChange(false);
    } catch (erroConfirmacao) {
      // Vem pronta do servidor: senha incorreta, bloqueio com hora de liberação
      // ou sessão expirada.
      setErro(
        erroConfirmacao instanceof Error
          ? erroConfirmacao.message
          : 'Não foi possível assinar agora. Tente novamente.',
      );
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Dialog open={aberto} onOpenChange={onAbertoChange}>
      <DialogContent>
        <form onSubmit={aoEnviar} noValidate>
          <DialogHeader>
            <DialogTitle>{titulo}</DialogTitle>
            <DialogDescription>{descricao}</DialogDescription>
          </DialogHeader>

          <div className="space-y-2 py-4">
            <Label htmlFor="senha-assinatura">
              Sua senha <span aria-hidden="true">*</span>
            </Label>
            <Input
              id="senha-assinatura"
              type="password"
              value={senha}
              onChange={(evento) => setSenha(evento.target.value)}
              autoComplete="current-password"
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
              onClick={() => onAbertoChange(false)}
              disabled={enviando}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={enviando}>
              {enviando ? 'Assinando…' : rotuloConfirmar}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
