'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';

import { TAMANHO_MINIMO_SENHA, trocaSenhaSchema } from '@rnc/core';

import { trocarSenha } from '@/app/actions/autenticacao';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

/**
 * Formulário de troca de senha (escopo §5.11) — client.
 *
 * Valida com o MESMO `trocaSenhaSchema` de `@rnc/core` que a action revalida,
 * e mostra as mensagens **por campo**: é para isso que o schema põe o erro de
 * confirmação no path `confirmacao` e os da política no path `novaSenha`.
 *
 * A action revalida a política de novo, com o username real da sessão — o que o
 * formulário não tem como saber.
 */
export function FormTrocaSenha({ obrigatoria }: { obrigatoria: boolean }) {
  const router = useRouter();
  const [senhaAtual, setSenhaAtual] = useState('');
  const [novaSenha, setNovaSenha] = useState('');
  const [confirmacao, setConfirmacao] = useState('');
  const [errosPorCampo, setErrosPorCampo] = useState<Record<string, string[]>>({});
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  function errosDe(campo: string): string[] {
    return errosPorCampo[campo] ?? [];
  }

  async function aoEnviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    setErroGeral(null);
    setErrosPorCampo({});

    const analise = trocaSenhaSchema.safeParse({ senhaAtual, novaSenha, confirmacao });
    if (!analise.success) {
      const agrupados: Record<string, string[]> = {};
      for (const problema of analise.error.issues) {
        const campo = String(problema.path[0] ?? 'geral');
        agrupados[campo] = [...(agrupados[campo] ?? []), problema.message];
      }
      setErrosPorCampo(agrupados);
      return;
    }

    setEnviando(true);
    try {
      const resultado = await trocarSenha(analise.data);

      if (!resultado.ok) {
        setErroGeral(resultado.mensagem);
        return;
      }

      // Senha trocada: `precisaTrocarSenha` virou false, então o shell
      // autenticado já não desvia mais para cá.
      router.replace('/');
      router.refresh();
    } catch {
      setErroGeral('Não foi possível trocar a senha agora. Tente novamente.');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form onSubmit={aoEnviar} className="space-y-4" noValidate>
      <div className="space-y-2">
        <Label htmlFor="senhaAtual">
          Senha atual <span aria-hidden="true">*</span>
        </Label>
        <Input
          id="senhaAtual"
          type="password"
          value={senhaAtual}
          onChange={(evento) => setSenhaAtual(evento.target.value)}
          autoComplete="current-password"
          autoFocus
          required
          disabled={enviando}
        />
        {errosDe('senhaAtual').map((mensagem) => (
          <p key={mensagem} className="text-destructive text-sm">
            {mensagem}
          </p>
        ))}
      </div>

      <div className="space-y-2">
        <Label htmlFor="novaSenha">
          Nova senha <span aria-hidden="true">*</span>
        </Label>
        <Input
          id="novaSenha"
          type="password"
          value={novaSenha}
          onChange={(evento) => setNovaSenha(evento.target.value)}
          autoComplete="new-password"
          required
          disabled={enviando}
          aria-describedby="ajuda-nova-senha"
        />
        <p id="ajuda-nova-senha" className="text-muted-foreground text-xs">
          Ao menos {TAMANHO_MINIMO_SENHA} caracteres, com pelo menos uma letra e
          um número, diferente do seu nome de usuário e que não seja uma senha
          muito comum.
        </p>
        {errosDe('novaSenha').map((mensagem) => (
          <p key={mensagem} className="text-destructive text-sm">
            {mensagem}
          </p>
        ))}
      </div>

      <div className="space-y-2">
        <Label htmlFor="confirmacao">
          Confirme a nova senha <span aria-hidden="true">*</span>
        </Label>
        <Input
          id="confirmacao"
          type="password"
          value={confirmacao}
          onChange={(evento) => setConfirmacao(evento.target.value)}
          autoComplete="new-password"
          required
          disabled={enviando}
        />
        {errosDe('confirmacao').map((mensagem) => (
          <p key={mensagem} className="text-destructive text-sm">
            {mensagem}
          </p>
        ))}
      </div>

      {erroGeral !== null && (
        <p role="alert" className="text-destructive text-sm">
          {erroGeral}
        </p>
      )}

      <Button type="submit" className="w-full" disabled={enviando}>
        {enviando ? 'Salvando…' : obrigatoria ? 'Definir minha senha' : 'Trocar senha'}
      </Button>
    </form>
  );
}
