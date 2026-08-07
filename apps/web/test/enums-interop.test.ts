import { describe, it, expect, expectTypeOf, vi } from 'vitest';

import {
  Papel,
  StatusRnc,
  TipoNaoConformidade,
  Disposicao,
  StatusRac,
  FormaDeteccao,
  TipoAcaoRac,
  podeAcessar,
  type UsuarioSessao,
} from '@rnc/core';
import { $Enums, type Usuario } from '@rnc/db';

/**
 * Testes TDD da interoperabilidade dos enums entre @rnc/core e o client gerado
 * pelo Prisma (@rnc/web, test/enums-interop).
 *
 * O escopo §7 e o reference doc `rnc-core.md` mandam replicar os quatro enums
 * IDÊNTICOS em `packages/core/src/enums.ts` e em `schema.prisma`, porque o
 * Prisma grava o *nome* do membro no banco. Até aqui essa invariante era
 * garantida de um lado só: `packages/core/test/enums.test.ts` prova que
 * `chave === valor` dentro do core, mas nada comparava o core com o que o
 * Prisma **efetivamente gerou**. A sincronia era mantida por comentário e
 * disciplina — acrescentar `StatusRnc.REABERTA` no schema e esquecer o core (ou
 * o inverso) não acusava em lugar nenhum até quebrar em produção.
 *
 * Este arquivo fecha esse buraco em dois níveis:
 *
 * - **Runtime** (casos 1-4 e 7): os `Object.values` dos dois lados têm os mesmos
 *   membros, e um valor inventado não está em nenhum dos dois.
 * - **Tipo** (casos 5 e 6): os dois tipos são mutuamente atribuíveis, e o papel
 *   lido do banco entra em `UsuarioSessao` sem `as`. É o defeito que hoje
 *   quebra o `pnpm --filter @rnc/web build`: `enum` do TypeScript é tipo
 *   NOMINAL e o client do Prisma emite união de literais, então os dois deixam
 *   de casar em toda fronteira banco → domínio.
 *
 * **Por que este teste mora em `apps/web/test/` e não em `packages/core/test/`:**
 * `packages/core/tsconfig.json` tem `include: ["src/**\/*.ts"]` — os testes do
 * core não são compilados pelo `pnpm typecheck`, e as asserções de tipo abaixo
 * não seriam checadas por ninguém. `apps/web/tsconfig.json` inclui `**\/*.ts`,
 * então o `tsc --noEmit` da web as verifica. É também o único lugar do monorepo
 * onde importar o domínio e o Prisma no mesmo arquivo é legítimo: o core é puro
 * por contrato ("nada de Prisma, next/*, React ou I/O aqui").
 *
 * As asserções de tipo são de propósito redundantes — `expectTypeOf` **e**
 * atribuição direta a variável tipada. As duas formas falham o `tsc`, e a
 * atribuição direta não depende de nenhuma mecânica de biblioteca: se alguém
 * "arrumar" `enums.ts` de volta para `enum` do TypeScript, o typecheck quebra
 * aqui, com o motivo escrito ao lado.
 *
 * Sem mock do Prisma de propósito: o objeto sob teste é o enum **realmente
 * gerado**, e não uma cópia que um mock repetiria (e que divergiria junto).
 *
 * **Limite conhecido:** a comparação é contra o *client gerado*, não contra o
 * `schema.prisma`. Quem editar o schema e não rodar `prisma generate` continua
 * verde — a garantia é tão fresca quanto o último `generate`. Este é também o
 * único teste do monorepo que carrega o `@rnc/db` real (os outros fazem
 * `vi.mock`), então num clone sem `prisma generate` ele falha no carregamento,
 * porque o stub do postinstall não exporta `$Enums`.
 */

vi.hoisted(() => {
  // Roda antes dos imports: `@rnc/db` instancia o PrismaClient no topo do
  // módulo e o Vitest não carrega o `.env` da raiz. Nenhuma consulta é feita
  // aqui — só precisamos que o construtor encontre uma URL bem formada para
  // chegar até os enums gerados. `??=` para não pisar num valor real do
  // ambiente, se houver.
  process.env.DATABASE_URL ??= 'postgresql://rnc:rnc@localhost:5432/rnc_test?schema=public';
});

/** Compara conjuntos ignorando ordem, como em `packages/core/test/enums.test.ts`. */
function ordenar(valores: readonly string[]): string[] {
  return [...valores].sort();
}

/**
 * O `select` de `lib/sessao.ts` — inclusive `ativo` e `precisaTrocarSenha`, que
 * o Prisma devolve e `UsuarioSessao` não carrega.
 *
 * Derivado do modelo `Usuario` **gerado pelo Prisma**, não redigitado: assim
 * `papel` vem tipado como o Prisma o tipa (é essa a fronteira sob teste) e um
 * campo renomeado no `schema.prisma` quebra o typecheck aqui, em vez de deixar
 * o teste verde afirmando cobrir uma fronteira que já não existe.
 */
type UsuarioSelecionado = Pick<
  Usuario,
  'id' | 'username' | 'nome' | 'papel' | 'setorId' | 'ativo' | 'precisaTrocarSenha'
>;

/**
 * As chaves de `UsuarioSessao`, derivadas do próprio tipo do domínio. Um campo
 * novo no contrato — obrigatório ou opcional — obriga a mexer aqui, então a
 * conferência de `Object.keys` abaixo não vira uma lista redigitada que só pode
 * falhar se alguém editar o próprio teste.
 */
const CAMPOS_SESSAO: Record<keyof UsuarioSessao, true> = {
  id: true,
  username: true,
  nome: true,
  papel: true,
  setorId: true,
};

describe('Enums do domínio × enums gerados pelo Prisma (runtime)', () => {
  it('Papel do domínio tem exatamente os mesmos valores do enum gerado pelo Prisma', () => {
    const doDominio = Object.values(Papel);
    const doPrisma = Object.values($Enums.Papel);

    expect(ordenar(doDominio)).toEqual(ordenar(doPrisma));
    expect(new Set(doDominio)).toEqual(new Set(doPrisma));
    expect(doDominio).toHaveLength(doPrisma.length);

    // Âncora de cardinalidade: sem ela, dois conjuntos vazios passariam.
    // Três perfis, escopo §2.
    expect(doPrisma).toHaveLength(3);
  });

  it('StatusRnc do domínio tem exatamente os mesmos valores do enum gerado pelo Prisma', () => {
    const doDominio = Object.values(StatusRnc);
    const doPrisma = Object.values($Enums.StatusRnc);

    expect(ordenar(doDominio)).toEqual(ordenar(doPrisma));
    expect(new Set(doDominio)).toEqual(new Set(doPrisma));
    expect(doDominio).toHaveLength(doPrisma.length);

    // Os seis estados do ciclo (escopo §3) — nem um a mais.
    expect(doPrisma).toHaveLength(6);
  });

  it('TipoNaoConformidade do domínio tem exatamente os mesmos valores do enum gerado pelo Prisma', () => {
    const doDominio = Object.values(TipoNaoConformidade);
    const doPrisma = Object.values($Enums.TipoNaoConformidade);

    expect(ordenar(doDominio)).toEqual(ordenar(doPrisma));
    expect(new Set(doDominio)).toEqual(new Set(doPrisma));
    expect(doDominio).toHaveLength(doPrisma.length);

    // Os quatro tipos do FOR 004.
    expect(doPrisma).toHaveLength(4);
  });

  it('Disposicao do domínio tem exatamente os mesmos valores do enum gerado pelo Prisma', () => {
    const doDominio = Object.values(Disposicao);
    const doPrisma = Object.values($Enums.Disposicao);

    expect(ordenar(doDominio)).toEqual(ordenar(doPrisma));
    expect(new Set(doDominio)).toEqual(new Set(doPrisma));
    expect(doDominio).toHaveLength(doPrisma.length);

    // As cinco disposições, incluindo OUTRO.
    expect(doPrisma).toHaveLength(5);
  });
});

describe('Enums do RAC × enums gerados pelo Prisma (E11 · T11.1)', () => {
  it('StatusRac do domínio tem exatamente os mesmos valores do enum gerado pelo Prisma', () => {
    const doDominio = Object.values(StatusRac);
    const doPrisma = Object.values($Enums.StatusRac);

    expect(ordenar(doDominio)).toEqual(ordenar(doPrisma));
    expect(new Set(doDominio)).toEqual(new Set(doPrisma));
    expect(doDominio).toHaveLength(doPrisma.length);

    // Os seis estados do ciclo do RAC (escopo do módulo RAC §10) — nem um a mais.
    expect(doPrisma).toHaveLength(6);
  });

  it('FormaDeteccao do domínio tem exatamente os mesmos valores do enum gerado pelo Prisma', () => {
    const doDominio = Object.values(FormaDeteccao);
    const doPrisma = Object.values($Enums.FormaDeteccao);

    expect(ordenar(doDominio)).toEqual(ordenar(doPrisma));
    expect(new Set(doDominio)).toEqual(new Set(doPrisma));
    expect(doDominio).toHaveLength(doPrisma.length);

    // As seis formas de detecção do FOR 005.
    expect(doPrisma).toHaveLength(6);
  });

  it('TipoAcaoRac do domínio tem exatamente os mesmos valores do enum gerado pelo Prisma', () => {
    const doDominio = Object.values(TipoAcaoRac);
    const doPrisma = Object.values($Enums.TipoAcaoRac);

    expect(ordenar(doDominio)).toEqual(ordenar(doPrisma));
    expect(new Set(doDominio)).toEqual(new Set(doPrisma));
    expect(doDominio).toHaveLength(doPrisma.length);

    // Os dois tipos de ação do plano (imediata / corretiva).
    expect(doPrisma).toHaveLength(2);
  });

  it('os tipos do RAC no domínio e no Prisma são mutuamente atribuíveis', () => {
    // Asserção de TIPO, cobrada pelo `tsc --noEmit` de `apps/web` — a mesma
    // fronteira dos quatro enums do RNC, agora com os três do RAC.
    expectTypeOf<$Enums.StatusRac>().toEqualTypeOf<StatusRac>();
    expectTypeOf<$Enums.FormaDeteccao>().toEqualTypeOf<FormaDeteccao>();
    expectTypeOf<$Enums.TipoAcaoRac>().toEqualTypeOf<TipoAcaoRac>();

    // Atribuição direta nas duas direções e sem `as`, como os do RNC.
    const statusDoPrisma: $Enums.StatusRac = $Enums.StatusRac.EM_TRATAMENTO;
    const statusDoDominio: StatusRac = statusDoPrisma;
    const statusDeVolta: $Enums.StatusRac = statusDoDominio;

    const formaDoPrisma: $Enums.FormaDeteccao = $Enums.FormaDeteccao.REGISTRO_SAIDAS_NAO_CONFORMES;
    const formaDoDominio: FormaDeteccao = formaDoPrisma;
    const formaDeVolta: $Enums.FormaDeteccao = formaDoDominio;

    const tipoDoPrisma: $Enums.TipoAcaoRac = $Enums.TipoAcaoRac.CORRETIVA;
    const tipoDoDominio: TipoAcaoRac = tipoDoPrisma;
    const tipoDeVolta: $Enums.TipoAcaoRac = tipoDoDominio;

    expect(statusDeVolta).toBe(StatusRac.EM_TRATAMENTO);
    expect(formaDeVolta).toBe(FormaDeteccao.REGISTRO_SAIDAS_NAO_CONFORMES);
    expect(tipoDeVolta).toBe(TipoAcaoRac.CORRETIVA);
  });
});

describe('Atribuição de tipo na fronteira banco → domínio', () => {
  it('o tipo Papel do domínio e o do Prisma são mutuamente atribuíveis', () => {
    // Asserção de TIPO. Quem cobra é o `tsc --noEmit` de `apps/web` (o
    // `include` do tsconfig alcança `test/**`), não o runtime do Vitest.
    expectTypeOf<$Enums.Papel>().toEqualTypeOf<Papel>();
    expectTypeOf<$Enums.StatusRnc>().toEqualTypeOf<StatusRnc>();
    expectTypeOf<$Enums.TipoNaoConformidade>().toEqualTypeOf<TipoNaoConformidade>();
    expectTypeOf<$Enums.Disposicao>().toEqualTypeOf<Disposicao>();

    // Mesma exigência escrita como atribuição direta, nas DUAS direções e sem
    // `as`. A ida (Prisma → domínio) é a que não compila enquanto `enums.ts`
    // usar `enum` do TypeScript: união de literais não entra em tipo nominal.
    const papelDoPrisma: $Enums.Papel = $Enums.Papel.RGQ;
    const papelDoDominio: Papel = papelDoPrisma;
    const papelDeVolta: $Enums.Papel = papelDoDominio;

    const statusDoPrisma: $Enums.StatusRnc = $Enums.StatusRnc.EM_TRATATIVA;
    const statusDoDominio: StatusRnc = statusDoPrisma;
    const statusDeVolta: $Enums.StatusRnc = statusDoDominio;

    const tipoDoPrisma: $Enums.TipoNaoConformidade = $Enums.TipoNaoConformidade.RECLAMACAO_CLIENTES;
    const tipoDoDominio: TipoNaoConformidade = tipoDoPrisma;
    const tipoDeVolta: $Enums.TipoNaoConformidade = tipoDoDominio;

    const disposicaoDoPrisma: $Enums.Disposicao = $Enums.Disposicao.OUTRO;
    const disposicaoDoDominio: Disposicao = disposicaoDoPrisma;
    const disposicaoDeVolta: $Enums.Disposicao = disposicaoDoDominio;

    // O valor sobrevive à ida e à volta e coincide com o membro do domínio —
    // é a metade de runtime da mesma invariante que o `tsc` cobra acima.
    expect(papelDeVolta).toBe(Papel.RGQ);
    expect(statusDeVolta).toBe(StatusRnc.EM_TRATATIVA);
    expect(tipoDeVolta).toBe(TipoNaoConformidade.RECLAMACAO_CLIENTES);
    expect(disposicaoDeVolta).toBe(Disposicao.OUTRO);
  });

  it('papel lido do banco é aceito onde o domínio espera Papel', () => {
    // O que `prisma.usuario.findUnique({ select: … })` devolve em `lib/sessao.ts`.
    const doBanco: UsuarioSelecionado = {
      id: 'u-1',
      username: 'ana.lider',
      nome: 'Ana Souza',
      papel: $Enums.Papel.LIDER_SETOR,
      setorId: 's-1',
      ativo: true,
      precisaTrocarSenha: false,
    };

    // A montagem de `lerSessao()`, linha a linha e sem `as`. É a linha
    // `papel: doBanco.papel` que hoje derruba o build da web.
    const sessao: UsuarioSessao = {
      id: doBanco.id,
      username: doBanco.username,
      nome: doBanco.nome,
      papel: doBanco.papel,
      setorId: doBanco.setorId,
    };

    // E o papel vindo do banco também entra direto na guarda de acesso do
    // domínio, cuja assinatura é `podeAcessar(papel: Papel, …)`.
    const liberado = podeAcessar(doBanco.papel, [Papel.LIDER_SETOR, Papel.RGQ]);
    const negado = podeAcessar(doBanco.papel, [Papel.RGQ]);

    // O valor trafega intacto: o que saiu do Prisma é o mesmo membro do
    // domínio. Comparar `sessao.papel` com `doBanco.papel` seria tautologia —
    // um foi atribuído do outro. Quem prova algo é confrontar as duas fontes.
    expect(sessao.papel).toBe(Papel.LIDER_SETOR);
    expect($Enums.Papel.LIDER_SETOR).toBe(Papel.LIDER_SETOR);
    expect(liberado).toBe(true);
    expect(negado).toBe(false);

    // Nada além do contrato de `UsuarioSessao` atravessou a fronteira —
    // `ativo` e `precisaTrocarSenha` ficam do lado do banco.
    expect(Object.keys(sessao).sort()).toEqual(Object.keys(CAMPOS_SESSAO).sort());

    expectTypeOf(sessao.papel).toEqualTypeOf<$Enums.Papel>();
  });
});

describe('Guarda negativa dos dois lados', () => {
  it('valor fora do enum não é membro de nenhum dos lados', () => {
    // Comparar dois conjuntos só prova que eles são iguais — passaria feliz se
    // os dois estivessem errados juntos. Aqui cada lado é interrogado sozinho.
    const papelDoDominio = Object.values(Papel);
    const papelDoPrisma = Object.values($Enums.Papel);
    const statusDoDominio = Object.values(StatusRnc);
    const statusDoPrisma = Object.values($Enums.StatusRnc);

    // 'ADMIN': perfil que o escopo §2 não prevê — são três papéis, e o RGQ é o
    // único administrativo.
    expect(papelDoDominio).not.toContain('ADMIN');
    expect(papelDoPrisma).not.toContain('ADMIN');

    // 'REABERTA': a regra "não existe reabertura" (escopo §3) vale nos dois
    // lados, não só no core.
    expect(statusDoDominio).not.toContain('REABERTA');
    expect(statusDoPrisma).not.toContain('REABERTA');

    // Um conjunto vazio também "não contém" nada: os quatro precisam existir
    // de fato para que as negativas acima signifiquem alguma coisa.
    expect(papelDoDominio.length).toBeGreaterThan(0);
    expect(papelDoPrisma.length).toBeGreaterThan(0);
    expect(statusDoDominio.length).toBeGreaterThan(0);
    expect(statusDoPrisma.length).toBeGreaterThan(0);
  });
});
