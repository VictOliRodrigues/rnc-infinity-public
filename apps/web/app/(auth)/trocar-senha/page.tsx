import { redirect } from 'next/navigation';

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { lerSessao } from '@/lib/sessao';

import { FormTrocaSenha } from './form-troca-senha';

/**
 * Tela de troca de senha (escopo §5.11) — acessível a todos os perfis.
 *
 * Mora no grupo `(auth)`, e não em `(app)`, de propósito: o shell autenticado
 * desvia para cá quem tem `precisaTrocarSenha`, e se esta página estivesse
 * dentro dele o desvio se redirecionaria para si mesmo em laço.
 *
 * Exige sessão do mesmo jeito — só que aqui, direto. Quando a troca é
 * obrigatória (senha temporária do seed ou reset do RGQ, §2), o aviso explica
 * por que a pessoa não consegue seguir sem trocar.
 */
export default async function TrocarSenhaPage() {
  const sessao = await lerSessao();
  if (!sessao) redirect('/login');

  const obrigatoria = sessao.precisaTrocarSenha;

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center p-6">
      <Card>
        <CardHeader>
          <CardTitle>
            {obrigatoria ? 'Defina sua senha' : 'Trocar minha senha'}
          </CardTitle>
          <CardDescription>
            {obrigatoria
              ? 'Sua senha atual é temporária. Defina uma senha pessoal para continuar.'
              : `Você está autenticado como ${sessao.nome} (${sessao.username}).`}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FormTrocaSenha obrigatoria={obrigatoria} />
        </CardContent>
      </Card>
    </main>
  );
}
