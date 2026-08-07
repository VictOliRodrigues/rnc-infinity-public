---
description: Referência de dados do Sistema de RNC (packages/db). Prisma + PostgreSQL 16: schema, enums, índices, migrations, seed, numeração transacional e mock de testes. Fonte de verdade para planejamento.
---

# RNC DB — `packages/db`

Camada de dados: schema Prisma, migrations, seed e o `PrismaClient` singleton exportado (`@rnc/db`). Banco **PostgreSQL 16**.

## Estrutura

```
packages/db/
  prisma/
    schema.prisma      modelos + enums + índices
    migrations/        histórico versionado (nunca editar migration aplicada)
    seed.ts            primeiro RGQ (admin + senha temporária Argon2id), setores base, nº inicial
  src/cliente.ts       PrismaClient singleton (evita ciclo com o barrel)
  src/index.ts         barrel: prisma + acesso a dados + tipos do Prisma
  src/rnc.ts           criarRnc() (T4.1) · designarResponsavel() e registrarTratativa() (E6)
                       registrarVerificacao() e cancelarRnc() (E7 · T7.1 a T7.3)
                       corrigirRnc() (E8 · T8.3) — a única escrita que NÃO muda status
  src/rac.ts           criarRac() (E11 · T11.1) — numeração transacional do RAC
                       (trava 4712), status ABERTO fixado no servidor; em E12
                       aceita novaAcaoDeId + auditoria e LOGA (RAC_ABERTO/RAC_NOVA_ACAO);
                       registrarAcaoImediataRac() e registrarConclusaoTratamentoRac()
                       (E11 · T11.4/T11.5) — as duas escritas do tratamento, guarda
                       otimista + RacAcao na mesma transação; LOGAM desde E12;
                       verificarRac() · cancelarRac() · concluirAcaoRac() (E12 ·
                       T12.1/T12.2) — verificação/encerramento, cancelamento
                       (partição STATUS_RAC_EM_ABERTO) e conclusão de ação do plano
                       (racAcao.updateMany com guarda fina), todas com trilha
  src/auditoria.ts     registrarAuditoria(cliente, entrada) — a ÚNICA função que
                       insere em LogAuditoria (E8 · T8.1). Sem par de
                       update/delete, e sem depender do singleton: por isso é
                       exportada também como subpath `@rnc/db/auditoria`
  src/seq-inicial.ts   lerSeqInicial(raw, nomeVar?) — parser puro do sequencial
                       inicial; serve RNC_SEQ_INICIAL e RAC_SEQ_INICIAL (E11)
  test/prisma-mock.ts  createPrismaMock() — mock centralizado (nunca inline);
                       6 modelos (usuario, setor, rnc, logAuditoria, rac, racAcao)
```

## Modelo de dados (seção 7 do escopo)

```
Setor         id · nome (único) · ativo · criadoEm
Usuario       id · username (único) · nome · senhaHash · setorId
              papel (COMUM | LIDER_SETOR | RGQ)
              ativo · precisaTrocarSenha · ultimoLoginEm · senhaAlteradaEm? · criadoEm · atualizadoEm
              (senhaAlteradaEm em Fase D: revogação de sessão — ver rnc-web.md)
Rnc           id · numero ("0001/2026") · ano · sequencial  →  único (ano, sequencial)
              status
              -- Emitente:  emitenteId · emitenteSetorId · dataAbertura (imutável) · dataOcorrido
                            tipos[] · terceiroEnvolvido · descricao · assinadoEmitenteEm
              -- Tratativa: responsavelId · responsavelSetorId · designadoPorId · designadoEm
                            disposicoes[] · disposicaoOutro · descricaoDisposicao
                            dataResolucao · assinadoResponsavelEm
              -- Eficácia:  rgqId · dataReinspecao · solucaoAdequada · numeroRacLegado · observacoes
                            assinadoRgqEm       (numeroRac → numeroRacLegado em E11 · T11.1)
              -- Cancelamento (E7): canceladoPorId · canceladoEm · justificativaCancelamento
              -- RAC (E11):  racsOriginados Rac[] (os RAC que este RNC originou; §8)
              criadoEm · atualizadoEm
LogAuditoria  id · rncId? · racId? · usuarioId · acao · detalhe (jsonb) · ip · criadoEm   (append-only)
              (racId em E12 · T12.3 — trilha do RAC; rncId e racId mutuamente exclusivos)

Rac           id · numero ("RAC 0001/2026") · ano · sequencial → único (ano, sequencial)   (E11 · T11.1)
              status (StatusRac, @default ABERTO)
              -- Abertura:  dataDeteccao · dataAbertura (imutável) · responsavelProcessoId
                            responsavelProcessoSetorId · formaDeteccao · formaDeteccaoRef?
                            rncOrigemId? (vínculo §8) · novaAcaoDeId? (auto-relação; E12)
              -- NC (1,2):  descricaoNc · abrangencia
              -- Imediata/análise (3,4 — E12): acaoImediataEficaz · analiseResponsavelId
                            analiseData · analiseObs · assinadoResponsavelProcessoEm
              -- Causa raiz (5 — E12): causaRaiz   (String? porque só é preenchida
                            na conclusão da etapa 2 — obrigatória em todo RAC)
              -- Desdobramentos (7,8,9 — E12): atualizarRiscos · podeOutrosProcessos
                            podeOutrosProcessosDesc · necessitaMudancaSg
              -- Verificação (10 — E12): rgqId · implementado · eficaz · verificacaoObs · assinadoRgqEm
              -- Cancelamento (desvio consciente, como o RNC): canceladoPorId · canceladoEm
                            justificativaCancelamento
              criadoEm · atualizadoEm
RacAcao       id · racId · tipo (TipoAcaoRac) · descricao · responsavelId · setorId? · prazo   (E11 · T11.1)
              concluida · concluidaEm · concluidaPorId · criadoEm       (campos 3 e 6; escritas em E12)
```

Enums do Prisma **idênticos** aos de `@rnc/core`: `StatusRnc`, `TipoNaoConformidade`, `Disposicao`, `Papel` + `StatusRac`, `FormaDeteccao`, `TipoAcaoRac` (E11 · T11.1). Mantenha os dois em sincronia — quem cobra isso agora é `apps/web/test/enums-interop.test.ts`, que compara os **sete** enums do core com o client **gerado**. Depois de mexer nos enums do `schema.prisma`, rode `prisma generate`: sem isso o teste compara com o artefato velho e fica verde à toa (`prisma migrate dev` já regenera — o buraco é editar o schema sem migrar).

> `@rnc/db` tem `postinstall: prisma generate`, então um clone novo com `pnpm install` já sai com o client gerado — sem isso o `@prisma/client` fica no stub que não exporta `$Enums`, e o teste de interop quebra no carregamento. É por isso que o stage `deps` do `docker/Dockerfile.web` copia `packages/db/prisma` **antes** do install.

> O lado TypeScript do core declara os enums como `const` object `as const` + `type` derivado, que é a forma que o Prisma emite. **Não é preferência de estilo** — `enum` do TypeScript é nominal e não aceita a união de literais do client, o que quebra o build da web em toda fronteira banco → domínio. Ver `rnc-core.md`. Os enums do `schema.prisma` em si não mudam.

> **E3 não alterou o schema nem gerou migration** — `Setor.ativo`, `Usuario.papel`,
> `Usuario.ativo` e `Usuario.precisaTrocarSenha` já existiam desde T1.2 e passaram a ser
> escritos pelas telas administrativas. Em particular, `Setor` **não** ganhou
> `atualizadoEm`: o escopo §7 define o modelo como `id · nome · ativo · criadoEm`, e quem
> registra "quem renomeou e quando" é o `LogAuditoria` em T8.1.

> **E4 também não alterou o schema nem gerou migration.** Todos os campos que a
> abertura grava (`numero`, `ano`, `sequencial`, `@@unique([ano, sequencial])`,
> `emitenteId`, `emitenteSetorId`, `dataAbertura`, `dataOcorrido`, `tipos[]`,
> `terceiroEnvolvido`, `descricao`, `assinadoEmitenteEm`, `status`) já existiam
> desde T1.2 — E4 passou a **escrevê-los**. O que entrou foi código:
> `src/rnc.ts`, `src/cliente.ts` e a dependência de `@rnc/core`.

> **E5 não alterou o schema nem gerou migration.** A épica é toda de **leitura** —
> nenhum `update` em `Rnc`, nenhum campo novo. Os cinco índices de `Rnc`
> (`status`, `emitenteId`, `responsavelId`, `emitenteSetorId`,
> `responsavelSetorId`) passaram a ser efetivamente usados pelas consultas de
> lista e de pendências: é para isso que existem desde T1.2. `dataAbertura`
> **não** ganhou índice, embora seja a ordenação padrão — o conjunto ordenado já
> vem reduzido pela visibilidade e pelos filtros, e o volume não justifica.
> Reavaliar em T10.3 se o cutover trouxer a série do papel. E5 também **não
> escreve `LogAuditoria`**: §9 lista as ações auditáveis, todas de escrita.
> Nenhum código entrou em `packages/db`.

> **E6 não alterou o schema nem gerou migration.** Todos os campos da seção 2 do
> FOR 004 (`responsavelId`, `responsavelSetorId`, `designadoPorId`,
> `designadoEm`, `disposicoes[]`, `disposicaoOutro`, `descricaoDisposicao`,
> `dataResolucao`, `assinadoResponsavelEm`) já existiam desde T1.2 — E6 passou a
> **escrevê-los**. O que entrou foi código em `src/rnc.ts` e um método a mais no
> mock.
>
> **Guarda otimista de estado.** As quatro escritas de estado usam `updateMany`
> com o estado esperado dentro do `where` e conferem `count === 1`: `{ id, status }`
> na designação e na verificação, `+ responsavelId` na tratativa, e
> `{ id, status: { in: [...STATUS_EM_ABERTO] } }` no cancelamento. Entre ler a RNC
> para autorizar e gravar, outro request pode ter mudado o estado — sem essa
> condição, um envio atrasado sobrescreveria uma redesignação que já aconteceu.
> `false` é resposta legítima, e a action a transforma em mensagem. `update` (por
> chave única) gravaria sempre e apagaria a guarda inteira.
>
> **O destino vem do core (E7 · T7.4).** As quatro recebem `statusDestino`, que
> nasce de `transicao(acao, ctx)` em `@rnc/core/estado/transicao` — os literais
> `'EM_TRATATIVA'`/`'AGUARDANDO_VERIFICACAO'` **saíram** daqui. O valor continua
> sendo do servidor (ação escolhida pela action + status lido do banco + papel da
> sessão); nada do cliente o alcança. `criarRnc` **não muda**: abertura não é
> transição e `'ABERTA'` continua fixado no `create`.
>
> **"Qualquer não encerrado" (§6) vira `where` pela partição**, não por três
> literais: `cancelarRnc` importa `STATUS_EM_ABERTO` de `@rnc/core/estado/status`
> e a espalha no `in` (a constante é `readonly` e o Prisma exige array mutável).
> Reescrever a lista à mão criaria a quarta cópia da partição — e um status novo
> classificado como "em aberto" ficaria de fora sem ninguém notar. É essa mesma
> condição que **bloqueia o cancelamento de RNC já encerrada** (T7.3) no banco, e
> não só na tela.

> **E7 ALTEROU o schema** — quebrando a sequência de E3/E4/E5/E6. Duas coisas
> diferentes aconteceram:
>
> 1. Os campos da **eficácia** (`rgqId`, `dataReinspecao`, `solucaoAdequada`,
>    `numeroRac`, `observacoes`, `assinadoRgqEm`) já existiam desde T1.2 e E7
>    passou a **escrevê-los** — o mesmo padrão das épicas anteriores.
> 2. Entraram **três campos novos** para o cancelamento (`canceladoPorId`,
>    `canceladoEm`, `justificativaCancelamento`), mais a relação nomeada
>    `RncCanceladoPor` nos dois lados, e a migration **`cancelamento_rnc`**.
>
> **Os três campos são desvio consciente do modelo de §7**, que não os prevê. §6
> exige justificativa para cancelar, e uma justificativa que não é gravada não é
> justificativa. Guardá-la só no `LogAuditoria` (a) dependeria de T8.1, que ainda
> não existe, e (b) obrigaria o detalhe a **ler o log** para explicar por que o
> documento está cancelado — o log é a *trilha*, não o documento. Reaproveitar
> `rgqId`/`assinadoRgqEm`/`observacoes` estava fora de questão: são os campos da
> seção 3, e o cancelamento apareceria como verificação de eficácia no detalhe e
> no FOR 004 impresso (E9).
>
> **Sem índice novo**: `status` já é indexado e nada consulta por quem cancelou.

> **E8 ALTEROU o banco — mas NÃO o schema.** Nenhuma coluna, nenhum enum,
> nenhum campo e nenhum índice novo: `LogAuditoria` já tinha os seis campos de §7
> (`id · rncId? · usuarioId · acao · detalhe jsonb · ip · criadoEm`) e os dois
> índices desde T1.2. O que entrou foi uma **migration de SQL bruto**,
> `log_auditoria_append_only`, com função `plpgsql` + triggers
> `BEFORE UPDATE OR DELETE` e `BEFORE TRUNCATE`. Ela foi **escrita à mão** porque
> não há diff de schema para o Prisma gerar — `prisma migrate dev` produziria uma
> pasta vazia.
>
> **`@@index([rncId])` já basta para a linha do tempo.** O volume por RNC é de
> dezenas de linhas, e a consulta de T8.2 filtra por relação e ordena por
> `criadoEm`. **Não** foi criado o composto `(rncId, criadoEm)`: ele só pagaria a
> si mesmo com milhares de eventos por documento, o que este sistema não produz.
> Reavaliar se o histórico passar a ser consultado por período (E9/E10).

> **E9 não alterou o schema, não gerou migration e não escreveu uma linha em
> `packages/db`.** A épica é de **exportação** — leitura pura, pelo `obterRnc`
> que E5 já criou. Nenhuma coluna, nenhum enum, nenhum índice, e o mock de
> testes não muda.
> **`LogAuditoria` também não recebe nada**: §9 lista ações de escrita, e
> exportar é leitura (mesma decisão de E5). O `numero`, o `ano` e o
> `sequencial` que o FOR 004 impresso carrega são os mesmos gravados na
> abertura — o PDF **lê** a numeração, nunca a gera. É por isso que a nota de
> E7 sobre o cancelamento importava: os três campos próprios
> (`canceladoPorId`, `canceladoEm`, `justificativaCancelamento`) impedem que um
> cancelamento apareça como verificação de eficácia no documento impresso.

> **E11 · T11.1 ALTEROU o schema — criou o modelo completo do RAC numa
> migração** (`rac_e_numero_rac_legado`): `Rac`, `RacAcao`, os **3 enums**
> (`StatusRac`, `FormaDeteccao`, `TipoAcaoRac`) e as relações, do mesmo jeito que
> a T1.2 criou o `Rnc` inteiro. Todos os campos de §10 entram de uma vez —
> inclusive os da verificação (campo 10) e do cancelamento —, e a **E12** apenas
> passa a **escrevê-los**. Os três campos de cancelamento
> (`canceladoPorId`/`canceladoEm`/`justificativaCancelamento`) são **desvio
> consciente** do modelo de §10, com o mesmo motivo do RNC/E7: §9 exige
> justificativa e ela mora no **documento**, não só no log.
>
> A mesma migração **renomeia `Rnc.numeroRac → numeroRacLegado` com `RENAME
> COLUMN`** (não drop+add), preservando qualquer dado de desenvolvimento — nota
> legada de leitura (§8). O Prisma enxerga a renomeação como drop+add; num banco
> vazio isso é inócuo, mas o SQL correto para a intenção é o `RENAME COLUMN`
> (editar a migração à mão). **`LogAuditoria.racId` NÃO entra aqui**: a auditoria
> do RAC é E12 (T12.3).
>
> **Numeração do RAC:** `criarRac` (`src/rac.ts`) **espelha `criarRnc`** — número
> gerado dentro da transação, `pg_advisory_xact_lock` por ano —, com a **chave de
> trava `4712`** (distinta da `4711` do RNC, para as duas séries não serializarem
> uma contra a outra) e `RAC_SEQ_INICIAL` próprio. `status: 'ABERTO'` é fixado no
> servidor. **`criarRac` NÃO grava log** — é a única escrita transacional que
> ainda não deixa trilha (a auditoria do RAC é E12).

> **E11 · T11.2–T11.5 (Plano 2) NÃO alterou o schema nem gerou migração** — o
> modelo do RAC nasceu inteiro no Plano 1 (T1.2-style). As duas escritas do
> **tratamento** entraram em `src/rac.ts`, espelhando as escritas de estado do
> RNC (`designarResponsavel`/`registrarTratativa`):
>
> - `registrarAcaoImediataRac` (etapa 1) — guarda otimista
>   `updateMany({ where: { id, status: 'ABERTO', responsavelProcessoId } })` →
>   `EM_TRATAMENTO` + a análise (campo 4); cria as `RacAcao` `IMEDIATA` (uma a uma
>   com `racAcao.create` — o mock central não expõe `createMany`).
> - `registrarConclusaoTratamentoRac` (etapa 2) — guarda
>   `{ id, status: 'EM_TRATAMENTO', responsavelProcessoId }` →
>   `AGUARDANDO_VERIFICACAO` + causa raiz/desdobramentos/assinatura; cria as
>   `RacAcao` `CORRETIVA` — pelo menos uma, em todo tratamento concluído (a
>   obrigatoriedade é do schema em `@rnc/core`).
>
> As duas usam `count === 1` como confirmação, criam as ações **só depois** de a
> guarda passar, e **NÃO gravam log** (auditoria do RAC é E12). `test/prisma-mock.ts`
> **não muda** — `rac`/`racAcao` já entraram no Plano 1.
>
> **§8 (T11.3) mexeu em `src/rnc.ts`, sem migração:** `registrarVerificacao` e
> `corrigirRnc` **deixam de escrever `numeroRacLegado`** (removido dos params e da
> carga; `COLUNAS_CORRIGIVEIS` fica com 10). O campo permanece no modelo como
> somente-leitura legado; o vínculo real do RNC reprovado é `Rac.rncOrigemId`.

> **E12 · T12.3 ALTEROU o schema — só `LogAuditoria`:** entrou `racId String?`,
> a relação `rac Rac?` (com `Rac.logs LogAuditoria[]`) e `@@index([racId])`.
> Migração **`log_auditoria_rac`** (o usuário roda `prisma migrate dev`); é diff de
> schema, então o Prisma gera — não é SQL bruto. **Os triggers de append-only
> (`log_auditoria_append_only`) já cobrem a tabela inteira: nenhum trigger novo.**
> `registrarAuditoria`/`EntradaAuditoria`/`DadosLog` ganharam `racId?` (gravado como
> `null` explícito; uma linha nunca traz `rncId` e `racId` juntos).
>
> **Fim do "criarRac é a única escrita sem trilha".** TODAS as escritas do RAC
> passam a logar na mesma transação, depois de a guarda otimista confirmar
> (`count === 1`): `criarRac` (`RAC_ABERTO`/`RAC_NOVA_ACAO`, com o `numero` fundido
> no detalhe como em `criarRnc`, e o novo FK `novaAcaoDeId`), as duas etapas do
> tratamento, e as três novas — `verificarRac` (guarda `AGUARDANDO_VERIFICACAO`),
> `cancelarRac` (guarda `status: { in: [...STATUS_RAC_EM_ABERTO] }` — bloqueia
> cancelar encerrado no banco), `concluirAcaoRac` (`racAcao.updateMany` com
> `where: { id, racId, responsavelId, concluida: false, rac: { status: EM_TRATAMENTO } }`,
> **não** muda `Rac.status`). As três novas usam `AuditoriaDaEscrita` (reusado de
> `src/rnc.ts`). `test/prisma-mock.ts` **não muda** (`racAcao.updateMany` já existe).

> **Fase D (endurecimento) mexeu em duas coisas de `packages/db`:**
> 1. **`Usuario.senhaAlteradaEm DateTime?`** (+ migração — diff de schema, o usuário
>    roda `prisma migrate dev`, que regenera o client). É o carimbo que `lib/sessao`
>    usa para revogar tokens emitidos antes da troca de senha (ver `rnc-web.md`).
> 2. **`racId` entrou no `where` do `updateMany` de `concluirAcaoRac`.** Sem a
>    amarra, uma ação de OUTRO RAC do mesmo responsável casaria por
>    `id`/`responsavelId`/status, seria marcada concluída e — pior — o log seria
>    gravado sob `dados.racId` (o RAC errado), corrompendo a trilha (§9) numa tabela
>    append-only. `racId` no `where` garante a fidelidade. `test/prisma-mock.ts` não
>    muda; o `racAcao.updateMany` já filtrava pelo `where`.

## Índices obrigatórios

`status`, `emitenteId`, `responsavelId`, `emitenteSetorId`, `responsavelSetorId`, e o único composto `(ano, sequencial)`. As consultas de lista sempre filtram por esses campos; o volume é crescente.

**RAC (E11 · T11.1).** Em `Rac`: `status`, `responsavelProcessoId`, `responsavelProcessoSetorId`, `rncOrigemId`, `novaAcaoDeId`, e o único composto `(ano, sequencial)`. Em `RacAcao`: `racId`, `responsavelId`, `setorId`. (Sem índice em `rgqId`/`analiseResponsavelId`/`canceladoPorId`, como no RNC — nada consulta por eles.)

```prisma
model Rnc {
  // ...
  @@unique([ano, sequencial])
  @@index([status])
  @@index([emitenteId])
  @@index([responsavelId])
  @@index([emitenteSetorId])
  @@index([responsavelSetorId])
}
```

## Numeração transacional (`src/rnc.ts` — T4.1)

O número é gerado **dentro** da transação de criação, usando a regra pura de `@rnc/core/numeracao` (`proximoSequencial` + `formatarNumero`), e a transação é **serializada por uma trava consultiva por ano**.

```ts
export async function criarRnc(dados: DadosAbertura): Promise<{ id: string; numero: string }> {
  // Lido em RUNTIME e ANTES da transação: valor inválido não chega a gravar nada.
  const sequencialInicial = lerSeqInicial(process.env.RNC_SEQ_INICIAL);
  const ano = anoDeAbertura(dados.dataAbertura);   // ano civil em America/Sao_Paulo

  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${4711}::int, ${ano}::int)`;

    const ultimo = await tx.rnc.findFirst({
      where: { ano }, orderBy: { sequencial: 'desc' }, select: { sequencial: true },
    });
    const seq = proximoSequencial(ultimo?.sequencial ?? null, sequencialInicial);

    return tx.rnc.create({
      data: { ...dados, ano, sequencial: seq, numero: formatarNumero(seq, ano), status: 'ABERTA' },
      select: { id: true, numero: true },
    });
  });
}
```

- **Por que a trava, se existe `@@unique([ano, sequencial])`.** O índice único não *evita* a corrida — ele a transforma em violação de unicidade, ou seja, num erro na cara de quem **já assinou eletronicamente**. A transação sozinha também não basta: em `READ COMMITTED` o `findFirst` de uma não enxerga o `create` não confirmado da outra. A trava (`_xact_`, liberada no fim da transação, inclusive em rollback) põe as aberturas do mesmo ano numa fila. O `@@unique` fica como rede de segurança do banco.
- A trava é **por ano** para não serializar sem necessidade a virada de dezembro para janeiro.
- **Os dois parâmetros da trava vão com `::int`, e o cast é obrigatório.** O Postgres só expõe `pg_advisory_xact_lock(bigint)` e `pg_advisory_xact_lock(integer, integer)`, e o Prisma serializa `number` do JS como **bigint**. Sem o cast, a versão de duas chaves procura um `(bigint, bigint)` que não existe e a abertura estoura com `42883 — não existe a função` (não há cast implícito de bigint para integer). O mock de testes não pega isso: `$executeRaw` é `vi.fn()` e nenhum SQL chega ao banco — por isso `test/rnc.test.ts` assere o `::int` no próprio texto do SQL.
- O ano sai do fuso `America/Sao_Paulo`, não de `getUTCFullYear()`: uma RNC aberta em 31/12 às 22:00 em São Paulo é 01/01 em UTC, e a série do ano novo começaria com um registro datado do ano anterior no FOR 004 impresso.
- `status: 'ABERTA'` é fixado aqui, no servidor — não é parâmetro e não vem do cliente (§5.4).
- **O log de `RNC_ABERTA` entra na transação QUE JÁ EXISTIA** (E8 · T8.1) — não se
  abre uma segunda. E o `numero` gerado é **fundido ao `detalhe` lá dentro**,
  porque é a única informação do log que só nasce depois do `create`: a action não
  tem como montá-la, já que a numeração é transacional. Sem ela, a linha do tempo
  diria "RNC aberta" sem dizer qual.

> ⚠️ Se já houver RNC em papel emitidos em 2026, começar de `0001/2026` duplica identificação. `RNC_SEQ_INICIAL` é parâmetro — decidir na implantação (continuar a série do papel ou virar a série digital em 2027). `proximoSequencial` devolve `max(ultimo + 1, inicial)`, então **elevar** o parâmetro depois de já existirem registros do ano é seguro: a série não anda para trás nem repete.

## As cinco escritas viraram transacionais (E8 · T8.1)

`criarRnc`, `designarResponsavel`, `registrarTratativa`, `registrarVerificacao` e
`cancelarRnc` recebem `auditoria: AuditoriaDaEscrita` (`{ usuarioId, acao,
detalhe, ip }`, montado pela action) e gravam a linha do `LogAuditoria` **dentro
da mesma `$transaction`** da escrita. `corrigirRnc` (T8.3) nasce já assim.

```ts
return prisma.$transaction(async (tx) => {
  const { count } = await tx.rnc.updateMany({ where: { id, status: esperado }, data });
  if (count !== 1) return false;                       // nada mudou → nada é registrado
  await registrarAuditoria(tx, { rncId, ...dados.auditoria });
  return true;
});
```

- **Atomicidade.** *Log que sobrevive a um rollback é pior que log nenhum.* Até
  E7 as quatro escritas de estado eram `updateMany` solto; a transação entra
  agora porque passou a haver **duas** instruções.
- **O log vem DEPOIS da confirmação da guarda otimista**, nunca antes.
  `count === 0` continua devolvendo `false` — e agora também significa "nada foi
  registrado": o log conta o que **aconteceu**, não o que foi tentado.
- **`registrarAuditoria` recebe o cliente por parâmetro** (`tx` aqui, `prisma` nas
  três actions da web que escrevem fora de `@rnc/db`). Um `import { prisma }`
  dentro dela gravaria o log numa transação própria, que sobreviveria ao rollback.
- **`corrigirRnc` não escreve `status`.** O `statusEsperado` está no `where` como
  guarda otimista, não como transição: uma correção enviada de uma tela que
  envelheceu não pode gravar por cima de um encerramento que aconteceu no meio.

## Dependência de `@rnc/core`

`@rnc/db` depende de `@rnc/core` (`workspace:*`) desde E4: a regra pura da numeração mora lá, e o pacote de dados só acrescenta atomicidade. Acrescentar a dependência exige um **`pnpm install`** antes de rodar os testes.

O singleton do `PrismaClient` mora em **`src/cliente.ts`**, não em `src/index.ts`. A extração foi feita em T4.1 porque `src/rnc.ts` consome o cliente e o barrel reexporta `./rnc` — importar de `./index` criaria ciclo, e o teste de `criarRnc` não teria alvo estável para o `vi.mock` (mockar o barrel apagaria a função sob teste). `@rnc/db` continua exportando `prisma`; nenhum consumidor mudou.

## Seed

`prisma/seed.ts` — **idempotente** (`upsert`), instancia seu próprio `PrismaClient` de script. Cria os **setores base** (`Gestão da Qualidade` obrigatório + opcionais) e o **primeiro RGQ** (`admin` + senha temporária **Argon2id** via `@node-rs/argon2`, `precisaTrocarSenha=true`). O sistema nunca fica sem RGQ ativo (§2). O `update` do upsert do admin é mínimo: **nunca** reescreve `senhaHash`/`precisaTrocarSenha` de um admin já existente (reexecutar o seed não reseta senha de quem já trocou). Nunca loga senha nem hash. O enforcement do último RGQ ativo entrou em E3 (`@rnc/core/cadastros/integridade`) — o seed só faz o dado nascer.

Os parâmetros de ambiente do seed estão na seção **Variáveis de ambiente**, abaixo — a tabela deixou de morar aqui dentro em E10, porque metade dela nunca foi do seed.

**E10 · T10.3 mudou `SETORES_BASE` para `[SETOR_QUALIDADE]`** — só "Gestão da Qualidade", que é o setor do admin. Nenhum setor placeholder: setor **não é excluído**, é inativado (§5.10), então um "Administrativo"/"Produção" semeado por conveniência ficaria para sempre no banco de produção, aparecendo inativo sem nunca ter sido usado. Os setores reais entram pela tela de setores no cutover (`docs/runbook-implantacao.md`).

**Como o seed roda em cada ambiente (E10 · B2).** Em produção **não há Node nem pnpm no servidor** — só Docker Desktop. O `runner` do `Dockerfile.web` também não serve: o `standalone` do Next não carrega `tsx` (devDependency nunca traçada, porque `prisma/seed.ts` não é importado pela app) nem `packages/db/src`, que o seed importa. Por isso existe o estágio **`seeder`** e o serviço `seed` com `profiles: ["seed"]`:

```bash
# Produção — uma vez, no cutover, e sai
docker compose --env-file .env -f docker/compose.yml --profile seed run --rm seed
# Desenvolvimento
pnpm db:seed
```

> O estágio `seeder` fica **entre `builder` e `runner`** no Dockerfile, nunca por último: em multi-stage sem `target`, o Docker constrói o **último** estágio, e o serviço `web` não passa `target` — pôr o `seeder` no fim faria a aplicação virar o seeder.
>
> O `entrypoint.web.sh` **continua sem rodar o seed**, e é decisão: acoplar a criação de credencial de admin ao start faria o contêiner revalidá-la a cada restart após queda de energia.

O parser puro do parâmetro fica em `src/seq-inicial.ts` → **`lerSeqInicial(raw, nomeVar = 'RNC_SEQ_INICIAL')`** (inteiro ≥ 1; ausente/vazio → 1; zero/negativo/fracionário/não numérico → lança). Desde E11 · T11.1 o `nomeVar` parametriza **só o nome da variável na mensagem de erro** — o contrato numérico é idêntico —, para o mesmo parser servir `RNC_SEQ_INICIAL` e `RAC_SEQ_INICIAL` (`criarRac` chama `lerSeqInicial(process.env.RAC_SEQ_INICIAL, 'RAC_SEQ_INICIAL')`). Seam testável (`test/seq-inicial.test.ts`), separado do seed que faz I/O. Testes com Vitest (`vitest.config.ts`, env node, `test/**/*.test.ts`).

**Reset do ambiente de dev:** `db:reset` → `prisma migrate reset` (dropa o banco, reaplica todas as migrations e reexecuta o seed). O boot do contêiner roda `prisma migrate deploy` (migrations no boot; ver `docker/entrypoint.web.sh`) — `deploy` só aplica migrations versionadas, nunca gera/edita.

## Variáveis de ambiente

Todas definidas no `.env` da **raiz** (ver `.env.example`), que **não é versionado** e **não entra na imagem** (`.dockerignore`). Seção própria desde a E10: antes ela vivia dentro de "Seed" com 6 linhas e não documentava `DATABASE_URL`, `TZ` nem `POSTGRES_*` — metade do que o Compose precisa.

As marcadas **obrigatória** usam `${VAR:?...}` no Compose: ele **recusa subir** sem elas. É deliberado, e vale para tudo que, ficando no default, subiria produção insegura ou gravando no lugar errado.

| Var | Quem consome | Uso |
|---|---|---|
| `DATABASE_URL` | `packages/db` (Prisma) | Só vale **fora** do Docker (dev, `localhost:5432`). Nos contêineres `web` e `seed` o Compose **monta a URL sozinho** apontando para o host `db` — editá-la no `.env` não tem efeito em produção. |
| `TZ` | `db` · `web` · `seed` · `backup` | `America/Sao_Paulo` (§9). Resolve porque o `Dockerfile.web` instala **`tzdata`** desde a E10 (A5); sem o banco de fusos o Alpine cai em UTC **calado**. A formatação pt-BR da UI **não** depende disto (`lib/format.ts` passa `locale` e `timeZone` explícitos ao `Intl`). |
| `POSTGRES_USER` | `db` · `backup` | Dono do banco. |
| `POSTGRES_PASSWORD` | `db` · `web` · `seed` · `backup` | **Obrigatória** (A2). O default `rnc` saiu na E10: com a porta publicada, qualquer máquina do switch alcançava o banco com `rnc`/`rnc` e escrevia na `LogAuditoria` — cuja imutabilidade é requisito de §9 e passaria a ser falsa na prática. A porta agora é `127.0.0.1:5432:5432`. |
| `POSTGRES_DB` | `db` · `backup` | Nome do banco. O serviço `backup` a recebe **como `POSTGRES_DB`, nunca como `PGDATABASE`** — ver "Backup". |
| `RNC_SEQ_INICIAL` | seed (boot) · `criarRnc` | Sequencial inicial da numeração por ano (§7). Lido no boot do seed **e a cada criação de RNC** (T4.1) — mudar o valor vale para a próxima abertura, sem redeploy do domínio. Cutover: **1**. |
| `RAC_SEQ_INICIAL` | seed (boot) · `criarRac` | Idem para a série do RAC (§6 do RAC). **Desde a E10 é injetada no contêiner `web` pelo Compose** (A1): antes ela era lida por `criarRac` mas **nunca chegava**, então o `.env` não tinha efeito nenhum sobre a série do RAC em produção — o número saía certo só por coincidência (default do parser = 1). Falha silenciosa em dado imutável. Cutover: **1**. |
| `SEED_ADMIN_USERNAME` | seed | Username do primeiro RGQ (default `admin`). |
| `SEED_ADMIN_SENHA_TEMPORARIA` | seed | **Obrigatória** no serviço `seed`. O seed já falha com valor vazio; o Compose falha antes ainda. Saiu do serviço `web` na E10 (A7): lá era configuração morta que sugeria que o seed roda no boot (não roda) e permitia produção com a credencial mais sensível do sistema previsível. |
| `SESSION_SECRET` | `apps/web` | **Obrigatória.** Assina o cookie de sessão (HMAC-SHA256), **mínimo 32 caracteres** (piso subiu de 16 na Fase D — exposição pública). Trocar invalida todas as sessões abertas. Ver `rnc-web.md`. |
| `SESSION_COOKIE_SECURE` | `apps/web` | Liga o `Secure` do cookie (e o nome `__Host-`). **Fase A: fail-safe** — em `NODE_ENV=production` o `Secure` liga sozinho mesmo sem a variável. No perfil LAN Windows HTTP (T10.2) segue `false`. No VPS público, `true` **só depois do HTTPS no proxy** (ordem: HTTPS primeiro, variável depois). Ver `rnc-web.md`. |
| `APP_PORT` | `proxy` | Porta do **host** publicada pelo Caddy → `http://<ip>:8091`. Default `8091`. A porta 80 **não** é usada: no Windows costuma estar reservada pelo `http.sys` (A3), o bind falha e o `proxy` entra em loop de restart. |
| `BACKUP_DIR_HOST` | `backup` (bind mount) | **Obrigatória.** Pasta **do Windows** onde os dumps ficam (ex.: `C:/rnc/backups`), com barra normal. **Crie antes do primeiro `up`** — o bind mount não a cria. Pasta do host e não volume nomeado para que o operador confira os arquivos pelo Explorer, e para que a cópia para a rede (D1) a leia sem mudar nada no contêiner. |
| `BACKUP_HORA` | `backup` | `HH:MM` de 24h, no fuso do contêiner. Cutover: `01:00`. |
| `BACKUP_RETENCAO_DIAS` | `backup` | Dias de dump mantidos na pasta local. Cutover: `30`. |
| `BACKUP_TAMANHO_MINIMO_BYTES` | `backup` | Piso de tamanho: abaixo dele o dump é **recusado e não publicado**. `20480` — só o schema, os enums e os triggers de append-only já passam disso, então um arquivo menor significa banco errado ou conexão interrompida. |

## Backup (E10 · T10.1)

`pg_dump` diário do banco inteiro — RNC, RAC, cadastros e `LogAuditoria` juntos (§8 e §9). Não existe backup parcial. Três peças, duas no Docker e uma fora:

```
docker/backup/backup.sh        uma execução = um dump (com todas as conferências)
docker/backup/agendador.sh     entrypoint do serviço `backup` — laço de 1 min, com catch-up
docker/backup/vigia-backup.ps1 Tarefa Agendada do Windows — alarme + cópia para a rede (desligada)
```

- **O serviço usa `postgres:16-alpine`, a mesma major do `db`.** Não é preferência: o `pg_dump` recusa servidor de versão maior que a sua, então subir esta imagem sozinha para 17 quebraria o backup.
- **`PGDATABASE` NÃO é definida, de propósito.** Host, porta, usuário e senha vão como `PG*` (a libpq os lê sozinha, o que mantém a senha fora da linha de comando e dos scripts versionados), mas o nome do banco vai como `POSTGRES_DB` e é passado explicitamente em cada comando. O ganho é no dia da restauração: um `pg_restore` digitado à mão sem `-d` não tem para onde escrever por engano — e o engano aqui é escrever **por cima da produção**.
- **O dump é publicado só depois de conferido:** escrito como `.parcial`, validado (destino gravável · banco vivo · piso de tamanho · `pg_restore --list` legível · **as 6 tabelas** presentes) e só então renomeado. Um arquivo `rnc-*.dump` é, por contrato, um dump conferido.
- **Restauração: sempre em banco descartável**, nunca por cima de `rnc`. Procedimento em `docs/operacao-backup.md` (Parte 4) — *o backup que nunca foi restaurado não existe*.
- **A cópia para fora do host está entregue e DESLIGADA** (decisão D1): o `-Destino` do vigia vem vazio. §9 pede a cópia fora do host; a pasta local protege contra perder o **volume**, não contra perder o **servidor**.

Nenhuma dessas peças toca `packages/db` em runtime: o backup fala com o Postgres por rede, não pelo Prisma.

## Imutabilidade / soft delete

- Usuario e Setor: `ativo=false`, **nunca** delete físico (quebraria o histórico dos RNC).
- Rnc: no máximo `CANCELADA` — nunca excluído.
- `LogAuditoria`: append-only — nunca update/delete, em **duas camadas**:
  (a) no Postgres, pelos triggers da migration `log_auditoria_append_only`
  (`BEFORE UPDATE OR DELETE` e `BEFORE TRUNCATE`, os dois levantando exceção) —
  é a garantia que o auditor verifica sem ler código, e a única que vale contra
  acesso direto ao banco; (b) no código, pela **ausência**: `registrarAuditoria`
  só insere, não existe par de update/delete e não vai existir. Validação manual
  (tem que falhar): `UPDATE "LogAuditoria" SET acao = 'x';`.
- **Bloquear (regra dura):** inativar ou rebaixar o último RGQ ativo (§2).
- **Avisar e exigir confirmação (não bloquear):** inativar setor com usuários ativos ou
  RNC em aberto (§5.10 — "não pode ser inativado *sem aviso*"). A regra pura é
  `impedimentosInativacaoSetor` em `@rnc/core/cadastros/integridade`; quem conta é
  `apps/web/app/actions/setores.ts`, e a action **reconta no servidor** ao confirmar.

## Mock de testes

Criado em E2 e exportado como subpath **`@rnc/db/test/prisma-mock`**. Cobre os **seis** modelos (`usuario`, `setor`, `rnc`, `logAuditoria` + `rac`, `racAcao` desde E11 · T11.1), cada um com `findUnique`, `findUniqueOrThrow`, `findFirst`, `findMany`, `create`, `update`, **`updateMany`** (E6), `upsert` e `count` como `vi.fn()`. `updateMany` existe por causa da **guarda otimista de estado**: `update` casa por chave única e grava sempre, enquanto `updateMany` aceita o estado esperado no `where` e devolve `{ count }` — é a diferença entre gravar e gravar *se nada mudou*. No nível do cliente há `$transaction`, `$disconnect` e — desde E4 — **`$executeRaw`/`$queryRaw`**, que existem por causa da trava de numeração (`pg_advisory_xact_lock` não tem equivalente na API tipada). `$executeRaw` é chamado como *tagged template*, então a `vi.fn()` recebe `(trechos, ...valores)` e o teste consegue asserir tanto o SQL quanto o ano.

```ts
// packages/db/test/prisma-mock.ts — usado pelas camadas consumidoras (ex.: server actions)
import { createPrismaMock } from '@rnc/db/test/prisma-mock';
vi.mock('@rnc/db', async () => ({ prisma: (await import('@rnc/db/test/prisma-mock')).createPrismaMock() }));
// $transaction pré-configurado: callback recebe o PRÓPRIO mock como tx (então
// tx.rnc.create e prisma.rnc.create caem na mesma vi.fn()); array vira Promise.all
```

**O mock NÃO mudou em E8.** O delegate `logAuditoria` e o `$transaction` em
callback (que devolve o próprio mock como `tx`, fazendo `tx.rnc.updateMany` e
`prisma.rnc.updateMany` caírem na mesma `vi.fn()`) existem desde E2/E4
**exatamente** para este momento — a nota original já dizia "asserir a escrita
transacional (numeração em T4.1, estado + log em T8.1)".

**`delete`/`deleteMany` não existem no mock, de propósito.** Nada no sistema apaga linha: `Usuario`/`Setor` inativam, `Rnc` no máximo vira `CANCELADA` e `LogAuditoria` é append-only. Um teste que precisasse de `delete` estaria cobrindo algo que não deveria existir — melhor que nem compile. Mock centralizado, **nunca inline**.

## Comandos (descrever ao usuário — não executar)

```bash
pnpm --filter @rnc/db prisma migrate dev --name <mudanca>   # criar/aplicar migration (dev)
pnpm --filter @rnc/db prisma generate
pnpm --filter @rnc/db prisma studio
pnpm db:seed     # = @rnc/db prisma db seed  (carga inicial idempotente)
pnpm db:reset    # = @rnc/db prisma migrate reset  (drop + migrations + seed)
# No boot do contêiner web: prisma migrate deploy (migrations no boot)
```

> ⚠️ **As migrations ESTÃO versionadas** em `packages/db/prisma/migrations/` — não há nada a gerar antes do primeiro deploy. (O texto anterior aqui dizia que a migração `init` "ainda precisa ser gerada"; era falso desde 21/07 e foi removido na E10 · A9.)
>
> **Em produção, só `migrate deploy`** — aplicado pelo `docker/entrypoint.web.sh` no boot do contêiner `web`. `deploy` apenas **aplica** migrations já versionadas: nunca gera, nunca edita, nunca pede reset.
>
> **`migrate dev` é comando de DESENVOLVIMENTO e nunca deve ser rodado no servidor.** Ele compara schema com banco, **gera migration nova** e pode exigir reset — num banco com RNC e RAC assinados e `LogAuditoria` append-only, isso é perda de registro sem desfazer. O mesmo vale para `migrate reset`.

## Não fazer

- MySQL/MariaDB (é PostgreSQL 16) · expor `senhaHash` em leitura de perfil · delete físico de Usuario/Setor/Rnc · gerar número fora de `$transaction` · **`LogAuditoria` editável — nem escrito fora de `registrarAuditoria`** · rodar migrate/seed por conta própria.
- **Gravar log fora da transação da escrita que o originou.** Duas transações
  separadas produzem trilha que sobrevive a rollback (registro do que não
  aconteceu) ou escrita sem trilha — e nenhuma das duas tem conserto depois.
- **Gravar log antes de a guarda otimista confirmar.** `count === 0` significa
  que nada mudou; registrar ali seria auditar a tentativa, não o fato.
- **Gerar número sem a trava por ano.** O `@@unique([ano, sequencial])` sozinho transforma corrida em erro para o usuário **depois de ele já ter assinado** — a trava é o mecanismo, o índice é a rede.
