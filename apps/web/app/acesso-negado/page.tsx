import Link from 'next/link';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

/**
 * Acesso negado por perfil (T2.2).
 *
 * Para onde vão as telas restritas quando `exigirPapelNaSessao` reprova — o
 * primeiro consumidor real é E3 (`/usuarios`, `/setores`, exclusivas do RGQ).
 *
 * A mensagem diz que **falta permissão**, não que a página não existe: a pessoa
 * está autenticada e legítima, e mandá-la para um 404 só geraria chamado. Não
 * expõe qual perfil seria necessário, apenas para quem pedir acesso.
 */
export default function AcessoNegadoPage() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center p-6">
      <Card>
        <CardHeader>
          <CardTitle>Acesso negado</CardTitle>
          <CardDescription>
            Seu perfil não tem permissão para acessar esta tela.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-muted-foreground text-sm leading-relaxed">
            Se você precisa desta permissão para o seu trabalho, fale com a
            Gestão da Qualidade — é quem administra perfis e acessos.
          </p>
          <Button asChild className="w-full">
            <Link href="/">Voltar ao início</Link>
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
