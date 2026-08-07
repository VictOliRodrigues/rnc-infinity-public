import type { Metadata } from 'next';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

/**
 * 404 estável (endurecimento T10.5 · Fase E-4).
 *
 * Renderizada quando uma rota não existe ou uma página chama `notFound()`.
 * Reusa o padrão `Card` do acesso-negado: mensagem **genérica**, sem VAZAR
 * detalhe de rota — "não existe" e "existe, mas você não pode ver" (a política
 * de `obterRnc` → 404) contam a mesma coisa para quem tenta varrer ids.
 *
 * `metadata.robots` reforça o noindex no nível da página de erro (mesma intenção
 * do `robots.txt` e do `X-Robots-Tag`). A root `not-found` renderiza DENTRO do
 * layout raiz, então o Tailwind está disponível aqui (ao contrário do
 * `global-error`, que substitui o layout).
 *
 * O link de volta é um `<a>` (navegação dura), não `next/link`: de uma página de
 * erro o roteador client-side pode estar num estado ruim, e um reload limpo é
 * mais confiável.
 */
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function NaoEncontrado() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center p-6">
      <Card>
        <CardHeader>
          <CardTitle>Página não encontrada</CardTitle>
          <CardDescription>
            O endereço que você tentou abrir não existe ou não está disponível.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-muted-foreground text-sm leading-relaxed">
            Verifique o link ou volte ao início para continuar.
          </p>
          <Button asChild className="w-full">
            <a href="/">Voltar ao início</a>
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
