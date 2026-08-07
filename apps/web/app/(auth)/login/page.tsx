import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

import { FormLogin } from './form-login';

/**
 * Tela de login (escopo §5.1).
 *
 * Server Component: só monta o cartão e repassa o `destino` da query. Todo o
 * estado (campos, erro, envio) vive no `FormLogin`, que é client.
 *
 * Não há link de cadastro nem de "esqueci minha senha" — por decisão de escopo,
 * não por esquecimento: só o RGQ cria conta e só o RGQ reseta senha (§2). O
 * aviso no rodapé existe para a pessoa não ficar procurando o link.
 */
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ destino?: string }>;
}) {
  const { destino } = await searchParams;

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center p-6">
      <Card>
        <CardHeader>
          <CardTitle>Sistema de RNC</CardTitle>
          <CardDescription>
            Registro de Não Conformidade — FOR 004. Entre com seu usuário e
            senha.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FormLogin destino={destino} />
        </CardContent>
      </Card>

      <p className="text-muted-foreground mt-6 text-center text-xs leading-relaxed">
        Não há autocadastro. Para criar conta ou redefinir sua senha, procure a
        Gestão da Qualidade.
      </p>
    </main>
  );
}
