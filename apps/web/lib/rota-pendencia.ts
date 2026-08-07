import { GrupoPendencia } from '@rnc/core';

/**
 * Para onde o clique numa linha do modal de pendências leva (§5.3).
 *
 * **Mora num módulo próprio por causa da fronteira cliente/servidor.** O sino
 * (`components/rnc/sino-pendencias.tsx`) é Client Component e precisa desta
 * função; `lib/pendencias.ts` importa `prisma` no topo, então importar de lá
 * arrastaria o Prisma inteiro para o bundle do navegador. `lib/pendencias.ts`
 * **reexporta** esta função, que é onde os testes e o resto do servidor a
 * procuram — a divisão é de empacotamento, não de contrato.
 *
 * §5.3 pede "clicar leva direto à tela de preenchimento". E6 ligou a primeira e
 * **E7 liga a segunda**: `MINHA_TRATATIVA` aponta para `/rnc/[id]/tratativa` e
 * `AGUARDANDO_VERIFICACAO` para `/rnc/[id]/verificacao`, as duas telas onde
 * alguém preenche e assina.
 *
 * `SEM_RESPONSAVEL` **continua no detalhe, e não é pendência de ligar**: a
 * designação é um modal **do** detalhe (§5.5), não uma tela própria, e nunca
 * terá rota. É o único dos três que fica assim de propósito.
 *
 * O ponto de toda esta função é ser o **ponto único** dessa decisão: mudou aqui,
 * mudou no sino inteiro. Os destinos de `MINHA_TRATATIVA` e
 * `AGUARDANDO_VERIFICACAO` são os mesmos de `rotaAcao(TRATAR, id)` e
 * `rotaAcao(VERIFICAR, id)` (`lib/detalhe-rnc.ts`), e os pares precisam
 * concordar — são o clique da pendência e o botão do detalhe abrindo a mesma
 * tela.
 */
export function rotaPendencia(grupo: GrupoPendencia, id: string): string {
  switch (grupo) {
    case GrupoPendencia.MINHA_TRATATIVA:
      return `/rnc/${id}/tratativa`;
    case GrupoPendencia.AGUARDANDO_VERIFICACAO:
      return `/rnc/${id}/verificacao`;
    // A designação é modal do detalhe — não tem tela para onde levar.
    case GrupoPendencia.SEM_RESPONSAVEL:
    default:
      return `/rnc/${id}`;
  }
}

/** Título de cada grupo no modal, na linguagem de quem lê. */
const TITULOS: Record<GrupoPendencia, string> = {
  [GrupoPendencia.MINHA_TRATATIVA]: 'Aguardando a sua tratativa',
  [GrupoPendencia.SEM_RESPONSAVEL]: 'Sem responsável designado',
  [GrupoPendencia.AGUARDANDO_VERIFICACAO]: 'Aguardando verificação de eficácia',
};

/** Rótulo do grupo; fallback neutro, como os demais mapas de UI. */
export function tituloPendencia(grupo: GrupoPendencia): string {
  return TITULOS[grupo] ?? 'Pendências';
}
