import type { FormaDeteccao, StatusRac, TipoAcaoRac } from '@prisma/client';
import { STATUS_RAC_EM_ABERTO } from '@rnc/core/estado-rac/status';
import { formatarNumeroRac, proximoSequencial } from '@rnc/core/numeracao';

import { registrarAuditoria } from './auditoria';
import { prisma } from './cliente';
import type { AuditoriaDaEscrita } from './rnc';
import { lerSeqInicial } from './seq-inicial';

/**
 * Criação de RAC com numeração transacional (escopo do módulo RAC §6) —
 * E11 · T11.1.
 *
 * **Espelha `criarRnc`** (T4.1): a regra pura da numeração vive em
 * `@rnc/core/numeracao` (`formatarNumeroRac` + `proximoSequencial`); o que mora
 * aqui é a **atomicidade**. Duas diferenças em relação ao RNC:
 *
 * 1. **A chave de trava é `4712`, não a `4711` do RNC.** `pg_advisory_xact_lock`
 *    é global no banco; usar a mesma chave serializaria as duas séries uma
 *    contra a outra. Com chaves distintas, uma abertura de RNC e uma de RAC no
 *    mesmo ano avançam em paralelo — só as aberturas **da mesma série e do mesmo
 *    ano** entram na fila.
 * 2. **`RAC_SEQ_INICIAL` é o parâmetro de cutover próprio do RAC** (§6), lido em
 *    runtime e ANTES da transação, com o mesmo `proximoSequencial` — elevar o
 *    inicial depois de já existirem RAC no ano é seguro (a série não anda para
 *    trás nem repete).
 *
 * **`criarRac` deixa trilha (E12 · T12.3).** A coluna `LogAuditoria.racId` entrou,
 * e a abertura passa a gravar `RAC_ABERTO` (ou `RAC_NOVA_ACAO`, quando a action
 * encadeia) **dentro da mesma transação**, com o `numero` gerado **fundido ao
 * detalhe** — a única informação do log que só nasce depois do `create`, como em
 * `criarRnc`. Fim do "criarRac é a única escrita sem trilha".
 *
 * **`status: 'ABERTO'` é fixado aqui, no servidor** (§7.1 — o RAC entra em
 * ABERTO ao salvar): não é parâmetro e não vem do cliente. `novaAcaoDeId`, quando
 * presente, encadeia este RAC ao pai (§4 — reprovar não reabre, encadeia).
 */

/**
 * Identificador do espaço de travas da numeração de RAC — **distinto** do do RNC
 * (`4711`). Ver a nota do módulo sobre por que as duas séries não podem
 * compartilhar a chave.
 *
 * Os dois parâmetros de `pg_advisory_xact_lock` vão com `::int` explícito, pela
 * MESMA razão documentada em `criarRnc`: o Postgres só oferece os overloads
 * `(bigint)` e `(integer, integer)`, e o Prisma serializa `number` do JS como
 * bigint — sem o cast, a versão de duas chaves procura um
 * `pg_advisory_xact_lock(bigint, bigint)` inexistente e a abertura morre com
 * `42883 — não existe a função`. Não há cast implícito de bigint para integer.
 */
const ESPACO_TRAVA_NUMERACAO_RAC = 4712;

/** Fuso do negócio — o ano da série é o ano civil brasileiro. */
const FUSO = 'America/Sao_Paulo';

const formatadorAno = new Intl.DateTimeFormat('en-US', {
  timeZone: FUSO,
  year: 'numeric',
});

/**
 * Ano civil da abertura **no fuso de São Paulo**.
 *
 * `getUTCFullYear()` erraria na única hora em que isso importa: um RAC aberto em
 * 31/12 às 22:00 em São Paulo é 01/01 em UTC, e a série do ano novo começaria
 * com um registro datado do ano anterior no FOR 005 impresso.
 */
function anoDeAbertura(instante: Date): number {
  return Number(formatadorAno.format(instante));
}

/**
 * Dados da abertura do RAC (§7.1). A verificação, o tratamento e o cancelamento
 * são escritos por outras funções (Plano 2 / E12) — `criarRac` grava só a
 * abertura, como `criarRnc` grava só a seção do emitente.
 */
export type DadosAberturaRac = {
  /** Dia inteiro já ancorado ao meio-dia UTC pelo domínio. */
  dataDeteccao: Date;
  /** Instante do envio — imutável depois de gerado. */
  dataAbertura: Date;
  responsavelProcessoId: string;
  responsavelProcessoSetorId: string;
  formaDeteccao: FormaDeteccao;
  /** nº da AI/AE, o processo ou a descrição — condicional à forma (§7.1). */
  formaDeteccaoRef?: string | undefined;
  /** Quando o RAC nasce a partir de um RNC reprovado (§8); nulo se direto. */
  rncOrigemId?: string | undefined;
  /** Quando o RAC nasce como Nova Ação encadeada de outro RAC (§4); nulo se não. */
  novaAcaoDeId?: string | undefined;
  /** Descrição da não conformidade (campo 1). */
  descricaoNc: string;
  /** Abrangência / efeito / impacto (campo 2). */
  abrangencia: string;
  /**
   * Carimbo de §9 do módulo — `RAC_ABERTO` na abertura simples, `RAC_NOVA_ACAO`
   * ao encadear (a **action** escolhe, como no RNC). Gravado nesta mesma
   * transação, com o `numero` fundido pelo `criarRac`.
   */
  auditoria: AuditoriaDaEscrita;
};

/** O que a tela precisa saber depois do envio: o número gerado. */
export type RacCriado = { id: string; numero: string };

/**
 * Cria o RAC, gerando o número dentro da transação.
 *
 * @throws quando `RAC_SEQ_INICIAL` é inválido — antes de qualquer escrita.
 */
export async function criarRac(dados: DadosAberturaRac): Promise<RacCriado> {
  // Lido a cada criação e ANTES de abrir a transação: semear numeração inválida
  // corromperia a série de identificação, que é imutável. O nome da variável vai
  // ao parser para a mensagem de erro apontar `RAC_SEQ_INICIAL`, não o do RNC.
  const sequencialInicial = lerSeqInicial(process.env.RAC_SEQ_INICIAL, 'RAC_SEQ_INICIAL');
  const ano = anoDeAbertura(dados.dataAbertura);

  return prisma.$transaction(async (tx) => {
    // Primeira instrução da transação: nada é lido antes de a fila existir.
    // Chave 4712 (RAC), distinta da 4711 (RNC) — ver a nota do módulo.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ESPACO_TRAVA_NUMERACAO_RAC}::int, ${ano}::int)`;

    const ultimo = await tx.rac.findFirst({
      where: { ano },
      orderBy: { sequencial: 'desc' },
      select: { sequencial: true },
    });

    const sequencial = proximoSequencial(ultimo?.sequencial ?? null, sequencialInicial);

    const rac = await tx.rac.create({
      // Campo a campo, nunca por espalhamento da entrada: é o que impede um
      // `status` ou um vínculo forjado de chegar à camada de dados.
      data: {
        numero: formatarNumeroRac(sequencial, ano),
        ano,
        sequencial,
        status: 'ABERTO' satisfies StatusRac,

        dataDeteccao: dados.dataDeteccao,
        dataAbertura: dados.dataAbertura,
        responsavelProcessoId: dados.responsavelProcessoId,
        responsavelProcessoSetorId: dados.responsavelProcessoSetorId,
        formaDeteccao: dados.formaDeteccao,
        formaDeteccaoRef: dados.formaDeteccaoRef ?? null,
        rncOrigemId: dados.rncOrigemId ?? null,
        novaAcaoDeId: dados.novaAcaoDeId ?? null,
        descricaoNc: dados.descricaoNc,
        abrangencia: dados.abrangencia,
      },
      select: { id: true, numero: true },
    });

    // §9 do módulo — abertura (RAC_ABERTO) ou Nova Ação (RAC_NOVA_ACAO). O log
    // entra na transação **que já existia** (numeração), sem abrir uma segunda; e
    // o `numero` é fundido ao detalhe aqui dentro porque só nasce depois do
    // `create` (numeração transacional). `racId`, não `rncId`.
    await registrarAuditoria(tx, {
      racId: rac.id,
      usuarioId: dados.auditoria.usuarioId,
      acao: dados.auditoria.acao,
      detalhe: { ...dados.auditoria.detalhe, numero: rac.numero },
      ip: dados.auditoria.ip,
    });

    return rac;
  });
}

/**
 * As duas escritas do tratamento (E11 · T11.4 e T11.5) — espelham as escritas de
 * estado do RNC (`designarResponsavel`, `registrarTratativa`).
 *
 * **Guarda otimista** em ambas: o estado esperado E o `responsavelProcessoId`
 * entram no `where` do `updateMany`, e a confirmação é `count === 1`. Entre a
 * action ler o RAC (para autorizar) e a escrita, outro request pode ter mudado o
 * estado — ou o RGQ (na E12) redesignado o responsável; sem essas condições, um
 * envio atrasado gravaria por cima. `count === 0` devolve `false`, que a action
 * transforma em mensagem.
 *
 * As `RacAcao` são criadas na **mesma transação**, uma a uma com `racAcao.create`
 * (o mock central não expõe `createMany`, e o plano é explícito em não alterá-lo;
 * o volume por RAC é de poucas linhas). Só **depois** de a guarda confirmar —
 * senão sobrariam ações órfãs de um tratamento que não aconteceu.
 *
 * **Deixam trilha (E12 · T12.3):** cada etapa grava seu evento
 * (`RAC_ACAO_IMEDIATA_REGISTRADA` / `RAC_TRATAMENTO_CONCLUIDO`) na mesma
 * transação, **depois** de `count === 1`.
 */

/** Uma ação imediata (campo 3) a gravar — descrição, responsável e prazo. */
export type AcaoImediataDados = {
  descricao: string;
  responsavelId: string;
  /** Dia inteiro já ancorado ao meio-dia UTC pelo domínio. */
  prazo: Date;
};

/** Uma ação corretiva (campo 6) a gravar — com o setor, que a imediata não tem. */
export type AcaoCorretivaDados = {
  descricao: string;
  responsavelId: string;
  setorId: string;
  prazo: Date;
};

/**
 * Grava a etapa 1 do tratamento e move o RAC para `EM_TRATAMENTO` (§7.2).
 *
 * A carga é a análise (campo 4); as ações imediatas (campo 3) viram linhas de
 * `RacAcao` `IMEDIATA`. A etapa 1 **não assina** — a assinatura do responsável
 * pelo processo cobre o tratamento inteiro e acontece só na etapa 2.
 *
 * @returns `false` quando nada foi atualizado (o estado ou o responsável mudou
 *   entre ler e gravar) — e, nesse caso, nenhuma ação é criada.
 */
export async function registrarAcaoImediataRac(dados: {
  racId: string;
  /** Guarda: quem trata tem de continuar sendo o responsável pelo processo. */
  responsavelProcessoId: string;
  acoesImediatas: AcaoImediataDados[];
  /** Campo 4 — governa a etapa 2 (o desvio da causa raiz). */
  acaoImediataEficaz: boolean;
  analiseResponsavelId: string;
  /** Dia inteiro já ancorado ao meio-dia UTC pelo domínio. */
  analiseData: Date;
  analiseObs?: string | undefined;
  /** Origem esperada — `ABERTO` (§9). */
  statusEsperado: StatusRac;
  /** Destino vindo de `transicaoRac()` — nunca um literal daqui. */
  statusDestino: StatusRac;
  /** `RAC_ACAO_IMEDIATA_REGISTRADA` (§9 do módulo). NUNCA a senha. */
  auditoria: AuditoriaDaEscrita;
}): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.rac.updateMany({
      // Guarda otimista: o estado esperado e o responsável são condição da escrita.
      where: {
        id: dados.racId,
        status: dados.statusEsperado,
        responsavelProcessoId: dados.responsavelProcessoId,
      },
      // Campo a campo, nunca `...dados`: `statusEsperado` e `racId` não são colunas.
      data: {
        status: dados.statusDestino,
        acaoImediataEficaz: dados.acaoImediataEficaz,
        analiseResponsavelId: dados.analiseResponsavelId,
        analiseData: dados.analiseData,
        analiseObs: dados.analiseObs ?? null,
      },
    });

    // As ações e o log só nascem depois de a guarda confirmar — nunca antes.
    if (count !== 1) return false;

    for (const acao of dados.acoesImediatas) {
      await tx.racAcao.create({
        data: {
          racId: dados.racId,
          tipo: 'IMEDIATA' satisfies TipoAcaoRac,
          descricao: acao.descricao,
          responsavelId: acao.responsavelId,
          // Ação imediata (campo 3) não tem setor — só a corretiva (campo 6) tem.
          prazo: acao.prazo,
        },
      });
    }

    await registrarAuditoria(tx, { racId: dados.racId, ...dados.auditoria });
    return true;
  });
}

/**
 * Grava a etapa 2 do tratamento, assinada, e move o RAC para
 * `AGUARDANDO_VERIFICACAO` (§7.2).
 *
 * A carga é a causa raiz (campo 5), os desdobramentos (campos 7, 8, 9) e o carimbo
 * da assinatura do responsável pelo processo. As ações corretivas (campo 6) viram
 * linhas de `RacAcao` `CORRETIVA`.
 *
 * **Campos 5 e 6 existem em todo tratamento concluído** — a eficácia da ação
 * imediata (campo 4) não os dispensa (§4 do módulo, correção de 05/08/2026). Quem
 * cobra a obrigatoriedade é o schema em `@rnc/core`; aqui ela aparece como
 * `causaRaiz: string` (não anulável na escrita) e uma lista que nunca chega vazia.
 *
 * @returns `false` quando nada foi atualizado (o estado ou o responsável mudou
 *   entre ler e gravar).
 */
export async function registrarConclusaoTratamentoRac(dados: {
  racId: string;
  /** Guarda: quem assina tem de continuar sendo o responsável pelo processo. */
  responsavelProcessoId: string;
  /** Campo 5 — obrigatória em todo RAC; o schema já garantiu que não é vazia. */
  causaRaiz: string;
  /** Campo 6 — ao menos uma; o schema já garantiu que a lista não chega vazia. */
  acoesCorretivas: AcaoCorretivaDados[];
  atualizarRiscos: boolean;
  podeOutrosProcessos: boolean;
  podeOutrosProcessosDesc?: string | undefined;
  necessitaMudancaSg: boolean;
  /** Carimbo da assinatura do responsável pelo processo (§7.2). */
  assinadoResponsavelProcessoEm: Date;
  /** Origem esperada — `EM_TRATAMENTO` (§9). */
  statusEsperado: StatusRac;
  /** Destino vindo de `transicaoRac()` — nunca um literal daqui. */
  statusDestino: StatusRac;
  /** `RAC_TRATAMENTO_CONCLUIDO` (§9 — a assinatura da etapa 2). NUNCA a senha. */
  auditoria: AuditoriaDaEscrita;
}): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.rac.updateMany({
      where: {
        id: dados.racId,
        status: dados.statusEsperado,
        responsavelProcessoId: dados.responsavelProcessoId,
      },
      data: {
        status: dados.statusDestino,
        causaRaiz: dados.causaRaiz,
        atualizarRiscos: dados.atualizarRiscos,
        podeOutrosProcessos: dados.podeOutrosProcessos,
        podeOutrosProcessosDesc: dados.podeOutrosProcessosDesc ?? null,
        necessitaMudancaSg: dados.necessitaMudancaSg,
        assinadoResponsavelProcessoEm: dados.assinadoResponsavelProcessoEm,
      },
    });

    if (count !== 1) return false;

    for (const acao of dados.acoesCorretivas) {
      await tx.racAcao.create({
        data: {
          racId: dados.racId,
          tipo: 'CORRETIVA' satisfies TipoAcaoRac,
          descricao: acao.descricao,
          responsavelId: acao.responsavelId,
          setorId: acao.setorId,
          prazo: acao.prazo,
        },
      });
    }

    await registrarAuditoria(tx, { racId: dados.racId, ...dados.auditoria });
    return true;
  });
}

/**
 * Grava a verificação da eficácia e encerra o RAC (§7.3, campo 10) — E12 · T12.2.
 *
 * A **segunda e última** assinatura do fluxo (§4 do módulo). Encerra
 * `ENCERRADO_EFICAZ` quando eficaz, `ENCERRADO_INEFICAZ` quando não — qual dos
 * dois é decisão da máquina de estados (`transicaoRac`), e chega como
 * `statusDestino`. Reprovar **não reabre**: o encadeamento da Nova Ação é a
 * criação de um novo RAC (`criarRac` com `novaAcaoDeId`), à parte.
 *
 * Guarda otimista: `AGUARDANDO_VERIFICACAO` no `where`, confirmação `count === 1`.
 * Entre o RGQ abrir a tela e enviar, outro request pode ter cancelado o RAC — sem
 * a condição, o envio atrasado ressuscitaria um documento cancelado.
 *
 * @returns `false` quando nada foi atualizado (o estado mudou entre ler e gravar).
 */
export async function verificarRac(dados: {
  racId: string;
  /** Quem verificou — da sessão, nunca do cliente (§7.3: o RGQ logado). */
  rgqId: string;
  implementado: boolean;
  eficaz: boolean;
  verificacaoObs?: string | undefined;
  /** Carimbo da assinatura do RGQ (§4) — o MESMO instante do carimbo. */
  assinadoRgqEm: Date;
  /** Origem esperada — `AGUARDANDO_VERIFICACAO` (§9). */
  statusEsperado: StatusRac;
  /** `ENCERRADO_EFICAZ` ou `ENCERRADO_INEFICAZ`, vindo de `transicaoRac()`. */
  statusDestino: StatusRac;
  /** `RAC_VERIFICADO` (§9), com o desfecho no detalhe. NUNCA a senha. */
  auditoria: AuditoriaDaEscrita;
}): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.rac.updateMany({
      where: { id: dados.racId, status: dados.statusEsperado },
      // Campo a campo: as seções anteriores ficam intocadas (§4 — campo assinado
      // não é editável). Espalhar a entrada da action é o caminho por onde um
      // campo de outra seção escorregaria para cá.
      data: {
        status: dados.statusDestino,
        rgqId: dados.rgqId,
        implementado: dados.implementado,
        eficaz: dados.eficaz,
        verificacaoObs: dados.verificacaoObs ?? null,
        assinadoRgqEm: dados.assinadoRgqEm,
      },
    });

    if (count !== 1) return false;

    await registrarAuditoria(tx, { racId: dados.racId, ...dados.auditoria });
    return true;
  });
}

/**
 * Cancela o RAC com justificativa (§9) — E12 · T12.2.
 *
 * **A guarda de estado é a partição, não um status.** §9 autoriza cancelar em
 * "qualquer não encerrado", que é `STATUS_RAC_EM_ABERTO` — importada de
 * `@rnc/core/estado-rac/status` e espalhada no `in` (a constante é `readonly`).
 * É essa condição que **bloqueia o cancelamento de RAC já encerrado** no banco, e
 * não só na tela: um RAC que virou terminal entre a leitura e a escrita não casa
 * com o `where`, e `count` volta `0`.
 *
 * **Não assina** (§4 lista duas assinaturas — a do responsável pelo processo e a
 * do RGQ na verificação). Cancelar é ato administrativo protegido pela
 * justificativa obrigatória mais a confirmação da tela.
 *
 * @returns `false` quando nada foi atualizado (já encerrado, ou mudou no meio).
 */
export async function cancelarRac(dados: {
  racId: string;
  /** Quem cancelou — da sessão, nunca do cliente. */
  canceladoPorId: string;
  canceladoEm: Date;
  /** Obrigatória por §9 — validada pelo `cancelamentoRacSchema`. Nomeada como a coluna. */
  justificativaCancelamento: string;
  /** `CANCELADO`, vindo de `transicaoRac()`. */
  statusDestino: StatusRac;
  /** `RAC_CANCELADO` (§9), com o **estado de origem** no detalhe. */
  auditoria: AuditoriaDaEscrita;
}): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.rac.updateMany({
      // "Qualquer não encerrado" (§9) vira `in` da partição do core.
      where: { id: dados.racId, status: { in: [...STATUS_RAC_EM_ABERTO] } },
      // Campo a campo: as seções ficam intocadas. Reaproveitar
      // `rgqId`/`assinadoRgqEm` faria o cancelamento aparecer como verificação no
      // detalhe e no FOR 005 impresso.
      data: {
        status: dados.statusDestino,
        canceladoPorId: dados.canceladoPorId,
        canceladoEm: dados.canceladoEm,
        justificativaCancelamento: dados.justificativaCancelamento,
      },
    });

    if (count !== 1) return false;

    await registrarAuditoria(tx, { racId: dados.racId, ...dados.auditoria });
    return true;
  });
}

/**
 * Marca uma linha do plano de ação como concluída (§7.4) — E12 · T12.1.
 *
 * **A guarda fina fica no `where`**, como `TRATAR` do RNC é grosso na matriz e
 * fino na escrita: a ação tem de ser a **linha exata** (`id`), do **dono**
 * (`responsavelId`), **não concluída** (`concluida: false`) e num RAC ainda em
 * **`EM_TRATAMENTO`** (`rac: { status }`). Sem isso, um envio atrasado marcaria
 * ação alheia, já concluída, ou de um RAC que já saiu do tratamento.
 *
 * `updateMany` (não `update`): é a mesma diferença entre gravar e gravar *se nada
 * mudou* das demais escritas. `count === 0` devolve `false`, sem log.
 *
 * **Não muda `Rac.status`** — muda `RacAcao.concluida`. Por isso não é transição
 * (fica fora de `AcaoTransicaoRac`), como `CORRIGIR` no RNC.
 *
 * @returns `false` quando nada foi marcado (ação alheia, já concluída, ou RAC fora
 *   de tratamento).
 */
export async function concluirAcaoRac(dados: {
  racId: string;
  racAcaoId: string;
  /** Guarda: quem marca tem de ser o responsável da ação. */
  responsavelId: string;
  concluidaEm: Date;
  /** Quem concluiu — da sessão, nunca do cliente. */
  concluidaPorId: string;
  /** `RAC_ACAO_CONCLUIDA` (§9), apontando para o RAC (`racId`). */
  auditoria: AuditoriaDaEscrita;
}): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.racAcao.updateMany({
      where: {
        id: dados.racAcaoId,
        // A ação tem de pertencer AO RAC informado. Sem esta amarra, uma ação de
        // OUTRO RAC do mesmo responsável casaria por `id`/`responsavelId`/status,
        // seria marcada como concluída e — pior — o log seria gravado sob
        // `dados.racId` (o RAC errado), corrompendo a trilha (§9) numa tabela
        // append-only. `racId` no `where` é o que garante a fidelidade.
        racId: dados.racId,
        responsavelId: dados.responsavelId,
        concluida: false,
        rac: { status: 'EM_TRATAMENTO' satisfies StatusRac },
      },
      data: {
        concluida: true,
        concluidaEm: dados.concluidaEm,
        concluidaPorId: dados.concluidaPorId,
      },
    });

    if (count !== 1) return false;

    // A linha do tempo é do DOCUMENTO: o log aponta para o RAC, não para a ação.
    await registrarAuditoria(tx, { racId: dados.racId, ...dados.auditoria });
    return true;
  });
}
