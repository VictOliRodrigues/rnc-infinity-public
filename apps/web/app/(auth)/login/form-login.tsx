'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';

import { loginSchema } from '@rnc/core';

import { entrar } from '@/app/actions/autenticacao';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

/**
 * Formulário de login (client — tem estado, handler e navegação).
 *
 * Valida com o MESMO `loginSchema` de `@rnc/core` que a server action revalida:
 * a mensagem de campo vazio é idêntica dos dois lados, e a validação do cliente
 * é conveniência, nunca a barreira.
 */

/**
 * Só aceita caminho interno como destino pós-login.
 *
 * O `destino` vem da query string, que é do atacante. Sem esta guarda,
 * `/login?destino=https://site-falso` viraria um redirecionamento aberto
 * assinado pelo nosso domínio — o clássico da lista de phishing. `//host` é
 * barrado junto porque o navegador o trata como URL absoluta protocolo-relativa.
 */
function destinoSeguro(destino: string | undefined): string | null {
  if (!destino) return null;
  if (!destino.startsWith('/') || destino.startsWith('//')) return null;
  return destino;
}

export function FormLogin({ destino }: { destino?: string }) {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function aoEnviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    setErro(null);

    const analise = loginSchema.safeParse({ username, senha });
    if (!analise.success) {
      setErro(analise.error.issues[0]?.message ?? 'Preencha usuário e senha.');
      return;
    }

    setEnviando(true);
    try {
      const resultado = await entrar(analise.data);

      if (!resultado.ok) {
        setErro(resultado.mensagem);
        return;
      }

      // Senha temporária tem prioridade sobre o destino guardado: não adianta
      // devolver a pessoa para a tela que ela queria se o shell autenticado vai
      // desviá-la para a troca de qualquer forma.
      const alvo =
        resultado.destino === '/trocar-senha'
          ? '/trocar-senha'
          : (destinoSeguro(destino) ?? resultado.destino);

      router.replace(alvo);
      // O cookie acabou de ser gravado; sem o refresh os Server Components
      // renderizariam com o estado anterior (sem sessão).
      router.refresh();
    } catch {
      setErro('Não foi possível entrar agora. Tente novamente.');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form onSubmit={aoEnviar} className="space-y-4" noValidate>
      <div className="space-y-2">
        <Label htmlFor="username">
          Usuário <span aria-hidden="true">*</span>
        </Label>
        <Input
          id="username"
          name="username"
          value={username}
          onChange={(evento) => setUsername(evento.target.value)}
          autoComplete="username"
          autoFocus
          required
          disabled={enviando}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="senha">
          Senha <span aria-hidden="true">*</span>
        </Label>
        <Input
          id="senha"
          name="senha"
          type="password"
          value={senha}
          onChange={(evento) => setSenha(evento.target.value)}
          autoComplete="current-password"
          required
          disabled={enviando}
        />
      </div>

      {erro !== null && (
        <p role="alert" className="text-destructive text-sm">
          {erro}
        </p>
      )}

      <Button type="submit" className="w-full" disabled={enviando}>
        {enviando ? 'Entrando…' : 'Entrar'}
      </Button>
    </form>
  );
}
