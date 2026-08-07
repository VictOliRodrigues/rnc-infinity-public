import { whereVisibilidade, type UsuarioSessao } from '@rnc/core';
import { prisma } from '@rnc/db';

import {
  TAMANHO_PAGINA,
  skipDaPagina,
  totalDePaginas,
  whereFiltro,
  type FiltroLista,
} from './filtros-rnc';

/**
 * **Toda** leitura de RNC do sistema (E5 · T5.1 e T5.2).
 *
 * Nenhuma página, componente ou action consulta `prisma.rnc` diretamente: quem
 * lê RNC passa por aqui ou por `lib/pendencias.ts`. Não é preciosismo — é o que
 * torna "visibilidade aplicada sem exceção" (§5.2) verificável por uma busca de
 * texto, em vez de por leitura atenta de cada tela nova.
 *
 * Três decisões que sustentam isso:
 *
 * 1. **Composição por `AND`, nunca por espalhamento.**
 *    `where: { ...whereVisibilidade(u), ...whereFiltro(f) }` está errado: o
 *    filtro de setor tem `OR` próprio e sobrescreveria o `OR` da visibilidade,
 *    apagando a regra de segurança em silêncio — e só quando alguém usasse o
 *    filtro, que é o pior tipo de vazamento, o que não aparece no caminho feliz.
 * 2. **`count` e `findMany` compartilham o mesmo objeto `where`.** Se a contagem
 *    esquecesse o filtro, a paginação ofereceria páginas vazias; se esquecesse a
 *    visibilidade, o total revelaria **quantas** RNC existem fora do alcance da
 *    pessoa — que já é informação sobre documento alheio.
 * 3. **`findFirst`, nunca `findUnique`, no detalhe.** `findUnique` só aceita
 *    campo único no `where` e não comporta o `AND` composto; usá-lo obrigaria a
 *    carregar por id e conferir a permissão depois, em memória — exatamente o
 *    vazamento que a épica existe para impedir.
 *
 * A **sessão vem por parâmetro**, não de `next/headers`: mantém as funções
 * testáveis sem request e deixa a página decidir o que fazer quando não há
 * sessão (`lerSessao()` + `redirect('/login')`).
 */

/**
 * Campos trazidos por linha da lista — as 8 colunas de §5.2 e os carimbos de
 * que "Parado há" é derivado.
 *
 * `select` explícito, e não `include`: `include: { emitente: true }` traria a
 * linha inteira de `Usuario` — com `senhaHash` — para dentro do payload do
 * Server Component.
 */
const SELECAO_LISTA = {
  id: true,
  numero: true,
  status: true,
  dataAbertura: true,
  tipos: true,
  designadoEm: true,
  assinadoResponsavelEm: true,
  emitente: { select: { nome: true, username: true } },
  emitenteSetor: { select: { nome: true } },
  responsavel: { select: { nome: true, username: true } },
  responsavelSetor: { select: { nome: true } },
} as const;

/**
 * Campos do detalhe — o documento inteiro em leitura (§5.8), nas três seções.
 *
 * Mesma regra do `select` da lista quanto às relações de usuário: só `nome` e
 * `username`, que é o que o carimbo de assinatura exibe (§4).
 */
const SELECAO_DETALHE = {
  id: true,
  numero: true,
  ano: true,
  sequencial: true,
  status: true,

  // Seção 1 — Emitente
  dataAbertura: true,
  dataOcorrido: true,
  tipos: true,
  terceiroEnvolvido: true,
  descricao: true,
  assinadoEmitenteEm: true,
  emitente: { select: { nome: true, username: true } },
  emitenteSetor: { select: { nome: true } },

  // Seção 2 — Tratativa
  designadoEm: true,
  disposicoes: true,
  disposicaoOutro: true,
  descricaoDisposicao: true,
  dataResolucao: true,
  assinadoResponsavelEm: true,
  responsavelId: true,
  responsavel: { select: { nome: true, username: true } },
  responsavelSetor: { select: { nome: true } },
  designadoPor: { select: { nome: true, username: true } },

  // Seção 3 — Eficácia
  dataReinspecao: true,
  solucaoAdequada: true,
  numeroRacLegado: true,
  observacoes: true,
  assinadoRgqEm: true,
  rgq: { select: { nome: true, username: true } },

  // Cancelamento (E7 · T7.3) — não é seção do FOR 004, é a faixa de
  // encerramento do detalhe. A justificativa mora no documento (e não só no
  // `LogAuditoria`, que é T8.1) porque o detalhe precisa explicar por que a RNC
  // está cancelada sem depender da trilha.
  canceladoEm: true,
  justificativaCancelamento: true,
  canceladoPor: { select: { nome: true, username: true } },
} as const;

/**
 * O documento do detalhe, como a tela o consome.
 *
 * Derivado do retorno da própria consulta (e não escrito à mão) para que
 * acrescentar um campo ao `select` chegue à tela sem uma segunda declaração para
 * manter em sincronia.
 */
export type RncDetalhe = NonNullable<Awaited<ReturnType<typeof obterRnc>>>;

/**
 * A lista de RNC visíveis para esta pessoa, com filtros, ordem e paginação.
 *
 * Ordem padrão do mais antigo para o mais novo (§5.2): não é preferência de
 * leitura — é o que põe no topo o que está parado há mais tempo, que é o critério
 * de urgência da v1, já que não há prazo formal (§12).
 */
export async function listarRnc(sessao: UsuarioSessao, filtro: FiltroLista) {
  // O MESMO objeto vai para as duas consultas — ver decisão 2 do módulo.
  const where = { AND: [whereVisibilidade(sessao), whereFiltro(filtro)] };

  const [itens, total] = await Promise.all([
    prisma.rnc.findMany({
      where,
      orderBy: { dataAbertura: 'asc' },
      skip: skipDaPagina(filtro.pagina),
      take: TAMANHO_PAGINA,
      select: SELECAO_LISTA,
    }),
    prisma.rnc.count({ where }),
  ]);

  return {
    itens,
    total,
    pagina: filtro.pagina,
    totalPaginas: totalDePaginas(total),
    tamanhoPagina: TAMANHO_PAGINA,
  };
}

/**
 * Uma RNC pelo id — ou `null` quando ela não existe **ou** não é visível.
 *
 * Os dois casos devolvem a mesma coisa de propósito, e a página responde
 * `notFound()`. 404 e não `/acesso-negado`: "existe, mas você não pode ver" já é
 * informação sobre o documento alheio, e permitiria varrer ids para descobrir
 * quantas RNC o sistema tem.
 *
 * O `id` entra como **mais um ramo** do `AND`, ao lado da visibilidade — nunca
 * no lugar dela.
 */
export async function obterRnc(sessao: UsuarioSessao, id: string) {
  return prisma.rnc.findFirst({
    where: { AND: [whereVisibilidade(sessao), { id }] },
    select: SELECAO_DETALHE,
  });
}
