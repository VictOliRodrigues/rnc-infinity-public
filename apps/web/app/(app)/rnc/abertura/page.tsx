import { redirect } from 'next/navigation';

import { prisma } from '@rnc/db';

import { dataIsoEmSaoPaulo } from '@/lib/format';
import { lerSessao } from '@/lib/sessao';

import { FormAbertura } from './form-abertura';

/**
 * Abertura de RNC (escopo §5.4) — a porta de entrada do processo.
 *
 * **Sem guarda de papel**: a matriz §6 diz "qualquer usuário ativo". A única
 * verificação é a sessão, e ela já foi feita pelo layout `(app)`; o
 * `lerSessao()` aqui carrega os dados que a tela mostra em somente leitura.
 *
 * Os campos automáticos vêm daqui: **emitente** e **setor** do usuário logado, e
 * o `hojeIso` que limita o campo de data. **Número e data de abertura não
 * existem ainda** — a numeração é transacional (§7), então eles só passam a
 * existir depois do envio. A tela mostra isso explicitamente em vez de exibir um
 * número provisório que mudaria.
 */
export default async function AberturaRncPage() {
  const sessao = await lerSessao();

  if (!sessao) redirect('/login');

  const setor = await prisma.setor.findUnique({
    where: { id: sessao.setorId },
    select: { nome: true },
  });

  return (
    <div className="space-y-4 py-4">
      <div>
        <h1 className="text-xl font-semibold">Abrir RNC</h1>
        <p className="text-muted-foreground text-sm">
          Registro de Não Conformidade — FOR 004. O número e a data de abertura
          são gerados no envio, junto com a sua assinatura.
        </p>
      </div>

      <FormAbertura
        emitente={sessao.nome}
        setor={setor?.nome ?? 'Setor não identificado'}
        // O "hoje" do servidor, no fuso do Brasil: é o teto do campo de data e
        // o mesmo valor que a action revalida.
        hojeIso={dataIsoEmSaoPaulo(new Date())}
      />
    </div>
  );
}
