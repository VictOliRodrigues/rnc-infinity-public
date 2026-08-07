import { whereVisibilidadeRac, type UsuarioSessao } from '@rnc/core';
import { prisma } from '@rnc/db';

import {
  TAMANHO_PAGINA_RAC,
  skipDaPaginaRac,
  totalDePaginasRac,
  whereFiltroRac,
  type FiltroRac,
} from './filtros-rac';

/**
 * Leitura dos RAC originados por um RNC (@rnc/web, lib/consulta-rac) —
 * E11 · T11.1.
 *
 * §8 do escopo do módulo RAC: o detalhe do RNC passa a **mostrar o(s) RAC(s)
 * gerado(s)**. Esta é a única leitura de RAC deste plano; a lista, o detalhe e a
 * visibilidade do RAC são do Plano 2.
 *
 * **Sem visibilidade de RAC, e é deliberado.** Quem chega ao detalhe do RNC
 * **já passou** pela visibilidade do RNC (`obterRnc` respondeu não-nulo).
 * Mostrar "este RNC originou o RAC X (status Y)" é a referência que §8 pede, do
 * mesmo naipe que o antigo `numeroRacLegado` texto — não é abrir o documento do
 * RAC. Atravessar para o **detalhe** do RAC é que aplica a visibilidade do RAC,
 * e essa tela chega no Plano 2. Por isso a consulta filtra só por `rncOrigemId`,
 * sem `whereVisibilidade`.
 *
 * Em pré-produção nenhum RAC tem `rncOrigemId` ainda, então a seção nasce
 * **vazia**: é plumbing à frente do dado, como a abertura de RNC (E4) apareceu
 * na lista só em E5.
 */

/**
 * Os campos por linha da seção "Ações corretivas originadas": o número e o
 * status (exibidos) e o id (o link para o detalhe do RAC, que chega no Plano 2).
 *
 * `select` explícito, e não `include`: a seção não precisa do RAC inteiro.
 */
const SELECAO_RAC_ORIGINADO = {
  id: true,
  numero: true,
  status: true,
} as const;

/** Uma linha da lista de RAC originados, como o detalhe do RNC a consome. */
export type RacOriginado = Awaited<ReturnType<typeof listarRacsDoRnc>>[number];

/**
 * Os RAC que este RNC originou, do mais antigo para o mais novo.
 *
 * A ordem é a mesma da lista de RNC (§5.2): a cadeia se lê na ordem em que os
 * RAC nasceram. `rncId` vem por parâmetro — quem já carregou o RNC (com a
 * visibilidade aplicada) é quem chama.
 */
export async function listarRacsDoRnc(rncId: string) {
  return prisma.rac.findMany({
    where: { rncOrigemId: rncId },
    orderBy: { criadoEm: 'asc' },
    select: SELECAO_RAC_ORIGINADO,
  });
}

/**
 * As DUAS leituras do RAC com visibilidade (E11 · T11.2–T11.5, decisão 2) —
 * espelham `lib/consulta-rnc.ts`.
 *
 * Toda página de RAC passa por `listarRacs` ou `obterRac`; nenhuma consulta
 * `prisma.rac` direto (salvo `listarRacsDoRnc`, que é referência dentro do RNC e
 * não abre o documento do RAC). As duas compõem a visibilidade de §9 no `where`
 * com **`AND`, nunca por espalhamento** — o `whereFiltroRac` não tem `OR` hoje,
 * mas a composição fica correta para quando tiver.
 *
 * A **sessão vem por parâmetro** (não de `next/headers`), como no RNC: mantém as
 * funções testáveis sem request.
 */

/** Campos por linha da lista de RAC — colunas de §7.5 e o carimbo de "Parado há". */
const SELECAO_LISTA_RAC = {
  id: true,
  numero: true,
  status: true,
  dataAbertura: true,
  formaDeteccao: true,
  assinadoResponsavelProcessoEm: true,
  responsavelProcesso: { select: { nome: true, username: true } },
  responsavelProcessoSetor: { select: { nome: true } },
} as const;

/** Campos do detalhe do RAC — o documento em leitura (§7.5), com o plano de ação. */
const SELECAO_DETALHE_RAC = {
  id: true,
  numero: true,
  ano: true,
  sequencial: true,
  status: true,

  // Abertura (§7.1)
  dataDeteccao: true,
  dataAbertura: true,
  responsavelProcessoId: true,
  formaDeteccao: true,
  formaDeteccaoRef: true,
  descricaoNc: true,
  abrangencia: true,
  responsavelProcesso: { select: { nome: true, username: true } },
  responsavelProcessoSetor: { select: { nome: true } },

  // Ação imediata e análise (campos 3, 4)
  acaoImediataEficaz: true,
  analiseData: true,
  analiseObs: true,
  assinadoResponsavelProcessoEm: true,
  analiseResponsavel: { select: { nome: true, username: true } },

  // Causa raiz e desdobramentos (campos 5, 7, 8, 9)
  causaRaiz: true,
  atualizarRiscos: true,
  podeOutrosProcessos: true,
  podeOutrosProcessosDesc: true,
  necessitaMudancaSg: true,

  // Verificação (campo 10) — E12
  rgqId: true,
  implementado: true,
  eficaz: true,
  verificacaoObs: true,
  assinadoRgqEm: true,
  rgq: { select: { nome: true, username: true } },

  // Cancelamento (E12) — o desvio consciente, como no RNC
  canceladoEm: true,
  justificativaCancelamento: true,
  canceladoPor: { select: { nome: true, username: true } },

  // Vínculos (§8 e §4): RNC de origem, RAC pai (Nova Ação) e RAC filho gerado.
  // O "Nova Ação Nº" do pai é DERIVADO — `novasAcoes` é o RAC cujo `novaAcaoDeId`
  // é este; sem coluna de número no pai.
  rncOrigemId: true,
  rncOrigem: { select: { id: true, numero: true, status: true } },
  novaAcaoDeId: true,
  novaAcaoDe: { select: { id: true, numero: true, status: true } },
  novasAcoes: {
    select: { id: true, numero: true, status: true },
    orderBy: { criadoEm: 'asc' },
  },

  // Plano de ação (campos 3 e 6) — leitura no detalhe, com o carimbo de conclusão
  acoes: {
    select: {
      id: true,
      tipo: true,
      descricao: true,
      prazo: true,
      concluida: true,
      concluidaEm: true,
      // E12: quem é o dono (para o botão "Concluir" por linha) e quem concluiu.
      responsavelId: true,
      responsavel: { select: { nome: true, username: true } },
      setor: { select: { nome: true } },
      concluidaPor: { select: { nome: true, username: true } },
    },
    orderBy: { criadoEm: 'asc' },
  },
} as const;

/** O RAC do detalhe, como a tela o consome (derivado do próprio `select`). */
export type RacDetalhe = NonNullable<Awaited<ReturnType<typeof obterRac>>>;

/**
 * A lista de RAC visíveis para esta pessoa, com filtros, ordem e paginação.
 *
 * Ordem padrão do mais antigo (§7.5): põe no topo o que está parado há mais tempo.
 * O MESMO objeto `where` vai para `findMany` e `count` — se a contagem esquecesse
 * a visibilidade, o total revelaria quantos RAC existem fora do alcance.
 */
export async function listarRacs(sessao: UsuarioSessao, filtro: FiltroRac) {
  const where = { AND: [whereVisibilidadeRac(sessao), whereFiltroRac(filtro)] };

  const [itens, total] = await Promise.all([
    prisma.rac.findMany({
      where,
      orderBy: { dataAbertura: 'asc' },
      skip: skipDaPaginaRac(filtro.pagina),
      take: TAMANHO_PAGINA_RAC,
      select: SELECAO_LISTA_RAC,
    }),
    prisma.rac.count({ where }),
  ]);

  return {
    itens,
    total,
    pagina: filtro.pagina,
    totalPaginas: totalDePaginasRac(total),
    tamanhoPagina: TAMANHO_PAGINA_RAC,
  };
}

/**
 * Um RAC pelo id — ou `null` quando não existe **ou** não é visível.
 *
 * `findFirst` (nunca `findUnique`, que não aceita `where` composto) + a
 * visibilidade como mais um ramo do `AND`. A página responde `notFound()` para
 * `null` — 404, nunca `/acesso-negado`, que confirmaria a existência de um RAC
 * alheio.
 */
export async function obterRac(sessao: UsuarioSessao, id: string) {
  return prisma.rac.findFirst({
    where: { AND: [whereVisibilidadeRac(sessao), { id }] },
    select: SELECAO_DETALHE_RAC,
  });
}
