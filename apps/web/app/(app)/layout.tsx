import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';

import { ehRgq } from '@rnc/core';

import { sair } from '@/app/actions/autenticacao';
import { SinoPendencias } from '@/components/rnc/sino-pendencias';
import { Button } from '@/components/ui/button';
import { rotuloPapel } from '@/lib/cadastros';
import { contarPendencias } from '@/lib/pendencias';
import { contarPendenciasRac } from '@/lib/pendencias-rac';
import { lerSessao } from '@/lib/sessao';

/**
 * Shell da área autenticada (T2.1 e T2.3).
 *
 * Este layout é o guarda de verdade das telas internas. O middleware faz a
 * checagem otimista ("tem cookie válido?"); aqui a sessão é carregada do BANCO
 * (`lerSessao`), o que significa que usuário inativado por E3 cai fora no
 * request seguinte, mesmo com cookie dentro da validade.
 *
 * Também é onde a senha temporária é honrada: `precisaTrocarSenha` desvia para
 * `/trocar-senha` antes de qualquer conteúdo (escopo §2 e §5.1). A tela de
 * troca mora no grupo `(auth)`, fora deste layout — se estivesse aqui dentro, o
 * desvio entraria em laço infinito.
 *
 * Usa `redirect` em vez de `exigirSessao()` porque em navegação a resposta
 * certa é levar para o login, não estourar erro. `exigirSessao()` é para as
 * server actions.
 */

export default async function LayoutApp({ children }: { children: ReactNode }) {
  const sessao = await lerSessao();

  if (!sessao) redirect('/login');
  if (sessao.precisaTrocarSenha) redirect('/trocar-senha');

  // Navegação administrativa só para o RGQ (matriz §6: "gerir usuários e
  // setores → RGQ"). Esconder o link não é a guarda — quem barra de verdade é a
  // própria página, com `ehRgq` sobre o papel lido do banco. Aqui é só para não
  // oferecer a alguém uma porta que vai bater na cara.
  const administrador = ehRgq(sessao.papel);

  // O contador do sino soma as pendências de RNC e de RAC (§7.4 do módulo): cada
  // contagem é um `OR` sobre grupos mutuamente exclusivos, e o sino lista as duas
  // em seções próprias.
  const [pendencias, pendenciasRac] = await Promise.all([
    contarPendencias(sessao),
    contarPendenciasRac(sessao),
  ]);

  return (
    <div className="flex min-h-screen flex-col">
      <header className="bg-card border-b">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div>
            <p className="text-base font-semibold">Sistema de RNC</p>
            <p className="text-muted-foreground text-xs">
              Registro de Não Conformidade — FOR 004
            </p>
          </div>

          <div className="flex items-center gap-3">
            {/*
              Abrir RNC aparece para TODOS os perfis: a matriz §6 é explícita —
              "qualquer usuário ativo, sem estado exigido". É a única ação do
              sistema sem restrição de papel, e o chão de fábrica é quem mais a
              usa.
            */}
            <nav aria-label="RNC" className="flex items-center gap-1">
              {/*
                A lista é a tela inicial (§5.2) e o link aparece para todos os
                perfis: o que cada um enxerga é decidido pela regra de
                visibilidade no `where`, não por esconder a navegação.
              */}
              <Button asChild variant="ghost" size="sm">
                <Link href="/rnc">RNC</Link>
              </Button>
              <Button asChild variant="ghost" size="sm">
                <Link href="/rnc/abertura">Abrir RNC</Link>
              </Button>
              {/* Módulo RAC (§7.5): a lista; abrir RAC é só do RGQ e mora lá. */}
              <Button asChild variant="ghost" size="sm">
                <Link href="/rac">RAC</Link>
              </Button>
              <SinoPendencias total={pendencias + pendenciasRac} />
            </nav>

            {administrador && (
              <nav aria-label="Administração" className="flex items-center gap-1">
                <Button asChild variant="ghost" size="sm">
                  <Link href="/usuarios">Usuários</Link>
                </Button>
                <Button asChild variant="ghost" size="sm">
                  <Link href="/setores">Setores</Link>
                </Button>
              </nav>
            )}

            <div className="text-right">
              <p className="text-sm leading-tight font-medium">{sessao.nome}</p>
              <p className="text-muted-foreground text-xs leading-tight">
                {sessao.username} · {rotuloPapel(sessao.papel)}
              </p>
            </div>

            {/*
              Formulário com server action em vez de botão client: sair não tem
              estado nenhum, e assim a área autenticada inteira continua sendo
              Server Component. Depois do POST este layout roda de novo, já sem
              cookie, e o `redirect('/login')` acima leva a pessoa para fora.
            */}
            <form action={sair}>
              <Button type="submit" variant="outline" size="sm">
                Sair
              </Button>
            </form>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 p-4">{children}</main>
    </div>
  );
}
