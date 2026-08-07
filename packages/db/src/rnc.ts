import type { Disposicao, Prisma, StatusRnc, TipoNaoConformidade } from '@prisma/client';
import type { AcaoAuditoria, DetalheAuditoria } from '@rnc/core/auditoria';
import { formatarNumero, proximoSequencial } from '@rnc/core/numeracao';
import { STATUS_EM_ABERTO } from '@rnc/core/estado/status';

import { registrarAuditoria } from './auditoria';
import { prisma } from './cliente';
import { lerSeqInicial } from './seq-inicial';

/**
 * **O estado de destino vem do core (E7 · T7.4).** Até E6 cada escrita nomeava o
 * destino como literal (`'EM_TRATATIVA'`, `'AGUARDANDO_VERIFICACAO'`) — e "a
 * tabela do core diz `EM_TRATATIVA`, o `updateMany` também diz" eram duas fontes
 * para o mesmo fato. Agora as quatro escritas de estado recebem `statusDestino`,
 * que nasce de `transicao(acao, ctx)` em `@rnc/core/estado/transicao`.
 *
 * O valor continua sendo **do servidor**: ele sai da ação escolhida pela action,
 * do status lido do banco e do papel da sessão. Nada do cliente o alcança.
 *
 * `criarRnc` **não muda**: abertura não é transição (não tem estado de origem) e
 * `'ABERTA'` continua fixado no `create`.
 *
 * ---
 *
 * **As cinco escritas viraram transacionais (E8 · T8.1).** Toda escrita deste
 * módulo recebe `auditoria` e grava a linha do `LogAuditoria` **dentro da mesma
 * transação** — nunca em duas. Duas invariantes governam isso:
 *
 * - **Atomicidade.** *Log que sobrevive a um rollback é pior que log nenhum*: um
 *   `logAuditoria.create` fora da transação registraria uma designação que a
 *   gravação desfez. `criarRnc` não abre transação nova — ela já tinha uma, por
 *   causa da numeração (T4.1).
 * - **Só o que aconteceu.** O log é escrito **depois** de a guarda otimista
 *   confirmar (`count === 1`), nunca antes. `count === 0` continua devolvendo
 *   `false` e agora também significa "nada foi registrado": o log conta o que
 *   aconteceu, não o que foi tentado.
 */

/**
 * O carimbo de auditoria que a server action monta e a escrita repassa.
 *
 * `rncId` não está aqui porque quem o conhece é a própria escrita — na criação
 * ele só existe depois do `create`.
 */
export type AuditoriaDaEscrita = {
  /** Quem fez — da sessão, nunca do cliente. */
  usuarioId: string;
  acao: AcaoAuditoria;
  /** O que mudou, em jsonb. Nunca contém senha nem hash. */
  detalhe: DetalheAuditoria;
  /** De onde — cabeçalho do proxy, com marcador legível quando não há. */
  ip: string;
};

/**
 * Criação de RNC com numeração transacional (escopo §7) — E4 · T4.1.
 *
 * A regra pura da numeração vive em `@rnc/core/numeracao`; o que mora aqui é a
 * **atomicidade**, que é problema de banco:
 *
 * 1. abre a transação;
 * 2. toma uma **trava consultiva por ano** (`pg_advisory_xact_lock`);
 * 3. lê o maior sequencial já gravado NO ANO;
 * 4. calcula o próximo e cria a RNC já em `ABERTA`;
 * 5. registra `RNC_ABERTA` no log, **na mesma transação** (E8 · T8.1).
 *
 * **Por que a trava, se existe `@@unique([ano, sequencial])`.** O índice único
 * sozinho não evita a corrida — ele a *transforma* em violação de unicidade.
 * Dois envios simultâneos leem o mesmo último sequencial e um dos dois estoura,
 * depois de a pessoa já ter assinado eletronicamente. A transação também não
 * basta: em `READ COMMITTED` o `findFirst` de uma não enxerga o `create` não
 * confirmado da outra. A trava consultiva serializa as duas aberturas do mesmo
 * ano numa fila de dois — sem buraco e sem duplicidade. O `@@unique` continua
 * como rede de segurança do banco, não como mecanismo principal.
 *
 * A trava é **por ano** para não serializar sem necessidade a virada de
 * dezembro para janeiro, quando as duas séries são independentes. É liberada
 * automaticamente no fim da transação (`_xact_`), inclusive em rollback — não há
 * caminho em que ela vaze.
 */

/**
 * Identificador arbitrário do espaço de travas da numeração de RNC.
 *
 * `pg_advisory_xact_lock(chave1, chave2)` é global no banco: a primeira chave
 * separa este uso de qualquer outro que venha a existir, e a segunda é o ano.
 *
 * **Os dois parâmetros vão com `::int` explícito, e o cast não é enfeite.** O
 * Postgres só oferece `pg_advisory_xact_lock(bigint)` e
 * `pg_advisory_xact_lock(integer, integer)`, e o Prisma serializa `number` do JS
 * como bigint. Sem o cast, a versão de duas chaves procura um
 * `(bigint, bigint)` inexistente e a abertura de RNC morre com
 * `42883 — não existe a função` na cara de quem acabou de assinar. Não há cast
 * implícito de bigint para integer: é o chamador que precisa converter.
 */
const ESPACO_TRAVA_NUMERACAO = 4711;

/** Fuso do negócio — o ano da série é o ano civil brasileiro. */
const FUSO = 'America/Sao_Paulo';

const formatadorAno = new Intl.DateTimeFormat('en-US', {
  timeZone: FUSO,
  year: 'numeric',
});

/**
 * Ano civil da abertura **no fuso de São Paulo**.
 *
 * `getUTCFullYear()` erraria na única hora em que isso importa: uma RNC aberta
 * em 31/12 às 22:00 em São Paulo é 01/01 em UTC, e a série do ano novo
 * começaria com um registro datado do ano anterior no FOR 004 impresso.
 */
function anoDeAbertura(instante: Date): number {
  return Number(formatadorAno.format(instante));
}

/** Dados que o emitente preenche na abertura (§5.4). */
export type DadosAbertura = {
  emitenteId: string;
  emitenteSetorId: string;
  /** Instante do envio — o MESMO de `assinadoEmitenteEm`. */
  dataAbertura: Date;
  /** Dia inteiro já ancorado ao meio-dia UTC pelo core. */
  dataOcorrido: Date;
  tipos: TipoNaoConformidade[];
  terceiroEnvolvido?: string | undefined;
  descricao: string;
  assinadoEmitenteEm: Date;
  /** Carimbo de §9 — `RNC_ABERTA`, gravado dentro desta mesma transação. */
  auditoria: AuditoriaDaEscrita;
};

/** O que a tela precisa saber depois do envio: o número gerado. */
export type RncCriado = { id: string; numero: string };

/**
 * Cria a RNC, gerando o número dentro da transação.
 *
 * `status` é fixado aqui, no servidor: não é parâmetro e não vem do cliente
 * (§5.4 — "após o envio o RNC entra em ABERTA").
 *
 * @throws quando `RNC_SEQ_INICIAL` é inválido — antes de qualquer escrita.
 */
export async function criarRnc(dados: DadosAbertura): Promise<RncCriado> {
  // Lido a cada criação, e ANTES de abrir a transação: semear numeração
  // inválida corromperia a série de identificação, que é imutável. Falhar sem
  // gravar nada é o comportamento barato.
  const sequencialInicial = lerSeqInicial(process.env.RNC_SEQ_INICIAL);
  const ano = anoDeAbertura(dados.dataAbertura);

  return prisma.$transaction(async (tx) => {
    // Primeira instrução da transação: nada é lido antes de a fila existir.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ESPACO_TRAVA_NUMERACAO}::int, ${ano}::int)`;

    const ultimo = await tx.rnc.findFirst({
      where: { ano },
      orderBy: { sequencial: 'desc' },
      select: { sequencial: true },
    });

    const sequencial = proximoSequencial(ultimo?.sequencial ?? null, sequencialInicial);

    const rnc = await tx.rnc.create({
      data: {
        numero: formatarNumero(sequencial, ano),
        ano,
        sequencial,
        status: 'ABERTA' satisfies StatusRnc,

        emitenteId: dados.emitenteId,
        emitenteSetorId: dados.emitenteSetorId,
        dataAbertura: dados.dataAbertura,
        dataOcorrido: dados.dataOcorrido,
        tipos: dados.tipos,
        terceiroEnvolvido: dados.terceiroEnvolvido ?? null,
        descricao: dados.descricao,
        assinadoEmitenteEm: dados.assinadoEmitenteEm,
      },
      select: { id: true, numero: true },
    });

    // §9 · "criação" e "cada assinatura" — as duas ao mesmo tempo na abertura.
    // O log entra na transação **que já existia**, sem abrir uma segunda; e o
    // `numero` é fundido ao detalhe aqui dentro porque é a única informação do
    // log que só nasce depois do `create` (a numeração é transacional).
    await registrarAuditoria(tx, {
      rncId: rnc.id,
      usuarioId: dados.auditoria.usuarioId,
      acao: dados.auditoria.acao,
      detalhe: { ...dados.auditoria.detalhe, numero: rnc.numero },
      ip: dados.auditoria.ip,
    });

    return rnc;
  });
}

/**
 * Grava a designação (ou redesignação) do responsável — E6 · T6.1 e T6.2.
 *
 * As duas escritas de E6 (esta e `registrarTratativa`) são as primeiras que
 * fazem a RNC **mudar de estado**. A regra que mora aqui é a **guarda otimista**:
 * entre a server action ler a RNC (para autorizar) e esta escrita, outro request
 * pode ter mudado o estado. Por isso o estado esperado entra no `where` do
 * `updateMany`, e a confirmação é `count === 1`.
 *
 * `update` (por chave única) gravaria sempre e apagaria a guarda inteira; a
 * escrita **tem** de ser condicional. `count === 0` é resposta legítima — outro
 * RGQ designou primeiro, ou a RNC foi cancelada no meio — e devolve `false`, que
 * a action transforma em mensagem. Lançar aqui viraria erro 500 numa disputa
 * banal.
 *
 * A **origem** varia — `ABERTA` na designação, `EM_TRATATIVA` na redesignação —
 * e o **destino** deixou de ser literal daqui: os dois são parâmetro, e o destino
 * vem de `transicao()` (T7.4). Redesignar sobrescreve
 * `designadoPorId`/`designadoEm` com a designação vigente e, com isso, reinicia
 * o relógio de "Parado há": quem acabou de receber a RNC não nasce com o atraso
 * de quem estava antes. O histórico das designações anteriores é o
 * `LogAuditoria` — e desde E8 ele existe de fato.
 *
 * @returns `false` quando nada foi atualizado (o estado mudou entre ler e gravar).
 */
export async function designarResponsavel(dados: {
  rncId: string;
  responsavelId: string;
  responsavelSetorId: string;
  designadoPorId: string;
  /** Instante da designação — reinicia o relógio de "Parado há". */
  designadoEm: Date;
  /** Origem esperada: `ABERTA` na designação, `EM_TRATATIVA` na redesignação. */
  statusEsperado: StatusRnc;
  /** Destino vindo de `transicao()` — nunca um literal daqui (T7.4). */
  statusDestino: StatusRnc;
  /** `RNC_DESIGNADA` ou `RNC_REDESIGNADA` (§9), com os nomes no detalhe. */
  auditoria: AuditoriaDaEscrita;
}): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.rnc.updateMany({
      // Guarda otimista: a origem esperada é condição da escrita, não pressuposto.
      where: { id: dados.rncId, status: dados.statusEsperado },
      // Campo a campo, nunca `...dados`: `statusEsperado` e `rncId` não são colunas.
      data: {
        status: dados.statusDestino,
        responsavelId: dados.responsavelId,
        responsavelSetorId: dados.responsavelSetorId,
        designadoPorId: dados.designadoPorId,
        designadoEm: dados.designadoEm,
      },
    });

    // O log vem DEPOIS da confirmação, e só com ela: nada mudou no documento,
    // nada entra na trilha (E8 · T8.1).
    if (count !== 1) return false;

    await registrarAuditoria(tx, { rncId: dados.rncId, ...dados.auditoria });
    return true;
  });
}

/**
 * Grava a tratativa assinada e move para verificação — E6 · T6.3 e T6.4.
 *
 * Segunda escrita de estado da épica. Mesma guarda otimista de
 * `designarResponsavel`, com uma condição a mais no `where`: o `responsavelId`.
 * Se o RGQ redesignou enquanto a pessoa preenchia o formulário, o envio atrasado
 * **falha** (`count === 0`) em vez de gravar por cima da designação nova — nem
 * assina em nome de quem não é mais o responsável (§4, a assinatura é pessoal).
 *
 * A carga é só a **seção 2** do FOR 004, campo a campo. A seção 1 está assinada
 * pelo emitente (§3 — campo assinado não é editável) e a seção 3 é da
 * verificação do RGQ (E7); espalhar a entrada da action é o caminho por onde um
 * campo de outra seção escorregaria para cá sem ninguém perceber — e, desde E8,
 * também para o `LogAuditoria` em jsonb.
 *
 * @returns `false` quando nada foi atualizado (o responsável mudou entre ler e gravar).
 */
export async function registrarTratativa(dados: {
  rncId: string;
  /** Guarda: quem assina tem de continuar sendo o designado. */
  responsavelId: string;
  disposicoes: Disposicao[];
  disposicaoOutro?: string | undefined;
  descricaoDisposicao: string;
  /** Dia inteiro já ancorado ao meio-dia UTC pelo core. */
  dataResolucao: Date;
  /** Carimbo da assinatura do responsável (§4) — novo instante de "Parado há". */
  assinadoResponsavelEm: Date;
  /** Origem esperada — `EM_TRATATIVA` (§6), vinda do estado já autorizado. */
  statusEsperado: StatusRnc;
  /** Destino vindo de `transicao()` — nunca um literal daqui (T7.4). */
  statusDestino: StatusRnc;
  /** `TRATATIVA_REGISTRADA` (§9 — "cada assinatura"). NUNCA a senha. */
  auditoria: AuditoriaDaEscrita;
}): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.rnc.updateMany({
      // Três condições: id, o estado de tratativa e o responsável designado.
      where: {
        id: dados.rncId,
        status: dados.statusEsperado,
        responsavelId: dados.responsavelId,
      },
      data: {
        status: dados.statusDestino,
        disposicoes: dados.disposicoes,
        disposicaoOutro: dados.disposicaoOutro ?? null,
        descricaoDisposicao: dados.descricaoDisposicao,
        dataResolucao: dados.dataResolucao,
        assinadoResponsavelEm: dados.assinadoResponsavelEm,
      },
    });

    if (count !== 1) return false;

    await registrarAuditoria(tx, { rncId: dados.rncId, ...dados.auditoria });
    return true;
  });
}

/**
 * Grava a verificação da eficácia e encerra a RNC — E7 · T7.1 e T7.2.
 *
 * A **terceira e última** assinatura do fluxo (§4), e a escrita que fecha o
 * ciclo: `ENCERRADA_EFICAZ` quando a solução foi adequada, `ENCERRADA_INEFICAZ`
 * quando não foi — com o nº da RAC gravado (§5.7). Qual dos dois é decisão da
 * máquina de estados, e chega aqui como `statusDestino`.
 *
 * Mesma guarda otimista das escritas de E6: o estado esperado
 * (`AGUARDANDO_VERIFICACAO`) entra no `where` e a confirmação é `count === 1`.
 * Entre o RGQ abrir a tela e enviar, outro request pode ter cancelado a RNC —
 * sem essa condição, o envio atrasado ressuscitaria um documento cancelado.
 *
 * A carga é só a **seção 3**, campo a campo. As seções 1 e 2 estão assinadas
 * (§3 — campo assinado não é editável), e espalhar a entrada da action é o
 * caminho por onde um campo de outra seção escorregaria para cá.
 *
 * @returns `false` quando nada foi atualizado (o estado mudou entre ler e gravar).
 */
export async function registrarVerificacao(dados: {
  rncId: string;
  /** Quem verificou — da sessão, nunca do cliente (§5.7: o RGQ logado). */
  rgqId: string;
  /** Dia inteiro já ancorado ao meio-dia UTC pelo core. */
  dataReinspecao: Date;
  solucaoAdequada: boolean;
  observacoes?: string | undefined;
  /** Carimbo da assinatura do RGQ (§4) — o MESMO instante do carimbo. */
  assinadoRgqEm: Date;
  /** Origem esperada — `AGUARDANDO_VERIFICACAO` (§6). */
  statusEsperado: StatusRnc;
  /** `ENCERRADA_EFICAZ` ou `ENCERRADA_INEFICAZ`, vindo de `transicao()` (T7.4). */
  statusDestino: StatusRnc;
  /** `VERIFICACAO_REGISTRADA` (§9), com o desfecho no detalhe. NUNCA a senha. */
  auditoria: AuditoriaDaEscrita;
}): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.rnc.updateMany({
      where: { id: dados.rncId, status: dados.statusEsperado },
      data: {
        status: dados.statusDestino,
        rgqId: dados.rgqId,
        dataReinspecao: dados.dataReinspecao,
        solucaoAdequada: dados.solucaoAdequada,
        // §8 (T11.3): a verificação não grava mais `numeroRacLegado` — o vínculo
        // é `Rac.rncOrigemId`. O campo é somente-leitura legado.
        observacoes: dados.observacoes ?? null,
        assinadoRgqEm: dados.assinadoRgqEm,
      },
    });

    if (count !== 1) return false;

    await registrarAuditoria(tx, { rncId: dados.rncId, ...dados.auditoria });
    return true;
  });
}

/**
 * Cancela a RNC com justificativa — E7 · T7.3.
 *
 * **A guarda de estado é a partição, não um status.** §6 autoriza cancelar em
 * "qualquer não encerrado", o que é literalmente `STATUS_EM_ABERTO` — importada
 * de `@rnc/core/estado/status` e espalhada na fronteira do Prisma (a constante é
 * `readonly` de propósito; ver `rnc-core.md`). Reescrever os três status à mão
 * criaria a quarta cópia da partição, e é ela que responde "o que ainda está
 * vivo" no sistema inteiro.
 *
 * É essa condição que **bloqueia o cancelamento de RNC já encerrada** (T7.3), no
 * banco e não só na tela: um documento que virou `ENCERRADA_EFICAZ` entre a
 * leitura e a escrita simplesmente não casa com o `where`, e `count` volta `0`.
 *
 * **Não assina.** §4 lista três assinaturas — abertura, tratativa e verificação.
 * O cancelamento é ato administrativo do RGQ, como a designação (§5.5, "modal
 * simples"): o que o protege é a **justificativa obrigatória** mais a
 * confirmação explícita de irreversibilidade na tela.
 *
 * @returns `false` quando nada foi atualizado (já estava encerrada, ou o estado
 *   mudou entre ler e gravar).
 */
export async function cancelarRnc(dados: {
  rncId: string;
  /** Quem cancelou — da sessão, nunca do cliente. */
  canceladoPorId: string;
  /** Instante do cancelamento. */
  canceladoEm: Date;
  /**
   * Obrigatória por §6 — validada pelo `cancelamentoSchema` do core.
   *
   * Nomeada como a coluna (e não `justificativa`) de propósito: a carga é
   * montada campo a campo, e um parâmetro com nome diferente do destino é
   * justamente o tipo de tradução silenciosa que uma renomeação futura erra.
   */
  justificativaCancelamento: string;
  /** `CANCELADA`, vindo de `transicao()` (T7.4). */
  statusDestino: StatusRnc;
  /** `RNC_CANCELADA` (§9), com o **estado de origem** no detalhe. */
  auditoria: AuditoriaDaEscrita;
}): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.rnc.updateMany({
      // "Qualquer não encerrado" (§6) vira `in` da partição do core — ver nota.
      where: { id: dados.rncId, status: { in: [...STATUS_EM_ABERTO] } },
      // Campo a campo: os campos das seções 1 a 3 ficam intocados. Reaproveitar
      // `rgqId`/`assinadoRgqEm`/`observacoes` faria o cancelamento aparecer como
      // verificação de eficácia no detalhe e no FOR 004 impresso (E9).
      data: {
        status: dados.statusDestino,
        canceladoPorId: dados.canceladoPorId,
        canceladoEm: dados.canceladoEm,
        justificativaCancelamento: dados.justificativaCancelamento,
      },
    });

    if (count !== 1) return false;

    // O **estado de origem** vai para o detalhe porque o documento não o guarda:
    // depois do cancelamento, `status` é `CANCELADA` e ponto. A justificativa
    // continua também na coluna própria (decisão de E7) — o log é a trilha, não
    // a explicação do estado.
    await registrarAuditoria(tx, { rncId: dados.rncId, ...dados.auditoria });
    return true;
  });
}

/**
 * As colunas que a correção pós-assinatura pode escrever (E8 · T8.3).
 *
 * A lista é a mesma de `camposCorrigiveis` em `@rnc/core/schemas/correcao`, e
 * está repetida aqui **de propósito**: é a última barreira antes do `data` do
 * Prisma. A action já filtra pelo que a RNC aceita; esta lista garante que uma
 * chave inesperada não vire coluna nem por chamada direta desta função.
 */
const COLUNAS_CORRIGIVEIS: ReadonlySet<string> = new Set([
  'dataOcorrido',
  'tipos',
  'terceiroEnvolvido',
  'descricao',
  'disposicoes',
  'disposicaoOutro',
  'descricaoDisposicao',
  'dataResolucao',
  'dataReinspecao',
  // 'numeroRacLegado' saiu (§8/T11.3): somente-leitura legado, não corrigível.
  'observacoes',
]);

/** Os campos que a correção pode mudar, já convertidos para o tipo da coluna. */
export type CamposCorrecao = {
  dataOcorrido?: Date;
  tipos?: TipoNaoConformidade[];
  terceiroEnvolvido?: string | null;
  descricao?: string;
  disposicoes?: Disposicao[];
  disposicaoOutro?: string | null;
  descricaoDisposicao?: string;
  dataResolucao?: Date;
  dataReinspecao?: Date;
  observacoes?: string | null;
};

/**
 * Corrige campos de um documento já assinado — E8 · T8.3.
 *
 * **A sexta escrita de `Rnc`, e a única que não muda `status`.** §6 é literal: o
 * estado exigido para *"editar após assinatura"* é **qualquer**, encerrados
 * inclusive — é justamente na RNC encerrada que a correção importa, porque não
 * sobra nenhum outro caminho de escrita e um erro de digitação seria eterno.
 * `CORRIGIR` não entra em `AcaoTransicao`: acrescentá-la faria esta função
 * gravar `status`, que é a reabertura pela porta dos fundos que §3 proíbe.
 *
 * `statusEsperado` está no `where` mesmo assim, e não para transicionar: uma
 * correção enviada de uma tela que já envelheceu não pode gravar por cima de um
 * encerramento (ou de um cancelamento) que aconteceu no meio do caminho. É a
 * mesma guarda otimista das outras quatro escritas.
 *
 * @returns `false` quando nada foi atualizado — e, nesse caso, nada foi
 *   registrado no log.
 */
export async function corrigirRnc(dados: {
  rncId: string;
  /** Só o que mudou, já filtrado por `camposCorrigiveis` na action. */
  campos: CamposCorrecao;
  /** Estado lido para autorizar — guarda otimista, nunca uma transição. */
  statusEsperado: StatusRnc;
  /** `RNC_CORRIGIDA` (§9), com a justificativa e o antes/depois completo. */
  auditoria: AuditoriaDaEscrita;
}): Promise<boolean> {
  const carga: Record<string, unknown> = {};
  for (const [chave, valor] of Object.entries(dados.campos)) {
    if (valor !== undefined && COLUNAS_CORRIGIVEIS.has(chave)) {
      carga[chave] = valor;
    }
  }

  return prisma.$transaction(async (tx) => {
    const { count } = await tx.rnc.updateMany({
      where: { id: dados.rncId, status: dados.statusEsperado },
      data: carga as Prisma.RncUpdateManyMutationInput,
    });

    if (count !== 1) return false;

    // O documento guarda só o valor **novo**: o anterior sobrevive apenas aqui.
    // É por isso que o `detalhe` da correção carrega o antes/depois completo
    // (§9 e T8.3) e a justificativa de §6.
    await registrarAuditoria(tx, { rncId: dados.rncId, ...dados.auditoria });
    return true;
  });
}
