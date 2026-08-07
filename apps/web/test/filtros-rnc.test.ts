import { describe, it, expect } from 'vitest';

import { StatusRnc, TipoNaoConformidade } from '@rnc/core';

import { fimDoDiaEmSaoPaulo, inicioDoDiaEmSaoPaulo } from '../lib/format';
import { lerFiltro, whereFiltro, type FiltroLista } from '../lib/filtros-rnc';

/**
 * Testes TDD da leitura dos filtros da lista de RNC (@rnc/web,
 * lib/filtros-rnc) — E5 · T5.2, casos 60 a 70 do plano.
 *
 * `lerFiltro` traduz a query string da URL (`searchParams` do App Router) num
 * `FiltroLista` normalizado; `whereFiltro` traduz esse filtro na cláusula do
 * Prisma. As duas são puras — sem banco, sem sessão, sem mock.
 *
 * A regra que atravessa o módulo inteiro é a **tolerância**: a query é entrada
 * do usuário (URL editada à mão, link antigo colado, marcador de outra versão
 * da tela). Valor que não faz sentido é **ignorado**, nunca lançado — a lista é
 * a tela inicial do sistema (§5.2) e derrubá-la com um 500 por causa de
 * `?status=INVENTADO` tiraria todo mundo do ar por um caractere digitado.
 *
 * O caso 64 é o que carrega o peso arquitetural: o filtro de setor tem `OR`
 * próprio (setor do emitente **ou** do responsável). É exatamente por isso que
 * `lib/consulta-rnc.ts` compõe com `AND` e nunca com espalhamento — um
 * `{ ...whereVisibilidade(u), ...whereFiltro(f) }` faria este `OR` sobrescrever
 * o `OR` da visibilidade e apagar a regra de segurança em silêncio, justamente
 * quando alguém filtrasse por setor.
 */

/** Visão estrutural do `where` produzido, para ler os campos nos testes. */
type WhereFiltro = {
  status?: string;
  tipos?: { has?: string };
  numero?: { contains?: string; mode?: string };
  dataAbertura?: { gte?: Date; lte?: Date };
  OR?: Array<Record<string, unknown>>;
};

type Query = Record<string, string | string[] | undefined>;

/** Caminho real da tela: query da URL → filtro normalizado → `where` do Prisma. */
function whereDaQuery(query: Query): WhereFiltro {
  const filtro: FiltroLista = lerFiltro(query);
  return whereFiltro(filtro) as unknown as WhereFiltro;
}

describe('lerFiltro e whereFiltro', () => {
  it('sem parâmetro nenhum, a lista não é filtrada', () => {
    const filtro = lerFiltro({});
    const where = whereFiltro(filtro) as unknown as WhereFiltro;

    // `Object.keys` em vez de `toEqual({})`: o `toEqual` ignora chaves com
    // valor `undefined`, então um `{ status: undefined }` passaria — e no
    // Prisma isso é inofensivo, mas mascararia a diferença entre "não filtrei"
    // e "filtrei por nada".
    expect(Object.keys(where)).toHaveLength(0);
    expect(filtro.pagina).toBe(1);
  });

  it('filtro de status vira condição de igualdade', () => {
    const where = whereDaQuery({ status: StatusRnc.ABERTA });

    expect(where.status).toBe(StatusRnc.ABERTA);
  });

  it('status fora do enum é ignorado, não quebra a tela', () => {
    const filtro = lerFiltro({ status: 'INVENTADO' });
    const where = whereFiltro(filtro) as unknown as WhereFiltro;

    // Ignorar (e mostrar a lista inteira) é melhor que 500: quem editou a URL
    // vê que o filtro não pegou; quem clicou num link velho continua
    // trabalhando. Um `status: 'INVENTADO'` repassado ao Prisma estouraria a
    // validação do enum no meio da renderização da página.
    expect(filtro.status).toBeUndefined();
    expect(Object.keys(where)).toHaveLength(0);
  });

  it('filtro de tipo casa RNC que tem o tipo entre os marcados', () => {
    const where = whereDaQuery({ tipo: TipoNaoConformidade.PROVEDORES_EXTERNOS });

    // `tipos` é lista no schema (múltipla escolha do FOR 004), então a condição
    // é `has` e não igualdade — uma RNC marcada como "provedores externos" E
    // "produto/serviço" precisa aparecer nos dois filtros.
    expect(where.tipos).toEqual({ has: TipoNaoConformidade.PROVEDORES_EXTERNOS });
  });

  it('filtro de setor cobre os dois lados do documento', () => {
    const where = whereDaQuery({ setor: 's1' });

    // Os dois lados: o setor que emitiu e o setor que está tratando. Filtrar só
    // por `emitenteSetorId` esconderia do líder as RNC que caíram no colo do
    // setor dele — que é justamente o que ele precisa acompanhar.
    expect(where.OR).toHaveLength(2);
    expect(where.OR).toContainEqual({ emitenteSetorId: 's1' });
    expect(where.OR).toContainEqual({ responsavelSetorId: 's1' });
  });

  it('período aplica os limites de dia inteiro de São Paulo', () => {
    const where = whereDaQuery({ de: '2026-07-01', ate: '2026-07-21' });

    // Os limites saem dos helpers de `lib/format` (mesma fonte da tela) e, para
    // que a comparação não seja circular, também são ancorados no instante
    // absoluto esperado: 00:00 de São Paulo é 03:00Z.
    expect(where.dataAbertura?.gte).toEqual(inicioDoDiaEmSaoPaulo('2026-07-01'));
    expect(where.dataAbertura?.lte).toEqual(fimDoDiaEmSaoPaulo('2026-07-21'));
    expect(where.dataAbertura?.gte?.toISOString()).toBe('2026-07-01T03:00:00.000Z');
    expect(where.dataAbertura?.lte?.toISOString()).toBe('2026-07-22T02:59:59.999Z');
  });

  it('período só com o início não impõe teto', () => {
    const where = whereDaQuery({ de: '2026-07-01' });

    expect(where.dataAbertura?.gte).toEqual(inicioDoDiaEmSaoPaulo('2026-07-01'));
    // Sem `ate` não há teto: "de 01/07 em diante" precisa incluir a RNC aberta
    // hoje. Um teto default (a data de "de", por exemplo) devolveria um único
    // dia e a pessoa juraria que o sistema perdeu registros.
    // `Object.keys` pelo mesmo motivo do caso 60: `toBeUndefined()` sozinho é
    // satisfeito por um `{ gte, lte: undefined }`, e a chave presente esconde a
    // diferença entre "não impus teto" e "impus um teto vazio".
    expect(where.dataAbertura?.lte).toBeUndefined();
    expect(Object.keys(where.dataAbertura ?? {})).toEqual(['gte']);
  });

  it('data inválida no período é descartada', () => {
    const where = whereDaQuery({ de: 'ontem' });

    // `new Date('ontem')` é `Invalid Date`; repassá-la ao Prisma derrubaria a
    // consulta. Mesma política do caso 62: ignora e mostra a lista.
    expect(Object.keys(where)).toHaveLength(0);
  });

  it('busca por número aceita o trecho digitado', () => {
    const where = whereDaQuery({ numero: '0007' });

    // O número é `0007/2026`: quem procura digita o sequencial ou o ano, quase
    // nunca a string inteira. `contains` é o que faz a busca ser útil no balcão.
    expect(where.numero).toEqual({ contains: '0007', mode: 'insensitive' });
  });

  it('busca em branco não vira filtro vazio', () => {
    const where = whereDaQuery({ numero: '   ' });

    // Campo de busca enviado vazio (a pessoa apagou e clicou em "Filtrar") vira
    // `''` ou espaços. Sem o descarte, o `contains: '   '` não casaria com nada
    // e a lista apareceria vazia — parecendo que não há RNC nenhuma no sistema.
    expect(Object.keys(where)).toHaveLength(0);
  });

  it('página inválida ou zero volta para a primeira', () => {
    const invalidas = ['0', '-3', 'abc'];

    const paginas = invalidas.map((valor) => lerFiltro({ pagina: valor }).pagina);

    // `pagina` alimenta `skip: (pagina - 1) * TAMANHO_PAGINA`. Um `0` viraria
    // `skip: -20` (erro do Prisma) e um `NaN` viraria `skip: NaN` — os dois
    // derrubam a tela inicial por causa de um caractere na URL.
    expect(paginas).toEqual([1, 1, 1]);

    // E a normalização não pode ser "sempre 1": página válida continua valendo,
    // senão a paginação inteira ficaria presa na primeira página.
    expect(lerFiltro({ pagina: '3' }).pagina).toBe(3);
  });
});
