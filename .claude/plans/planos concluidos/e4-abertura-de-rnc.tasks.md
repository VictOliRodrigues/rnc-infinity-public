# Tracking de execução — e4-abertura-de-rnc

Tempo gasto em cada etapa. Linguagem meio termo: dá pra alguém de fora acompanhar, mas mantém os termos do trabalho.

**Início:** 2026-07-21 13:46:01

| # | Etapa | O que está sendo feito | Início | Fim | Duração |
|---|-------|------------------------|--------|-----|---------|
| 1 | Domínio: numeração por ano, datas sem armadilha de fuso e a validação compartilhada da abertura, cobertas por testes | Primeiro escreve a cobertura de testes das regras puras: como o número do registro é montado (quatro dígitos e o ano, sem perder dígito quando a série passa de dez mil), qual é o próximo número quando o ano ainda não tem nenhum registro, quando já tem, e o caso da implantação que eleva o número inicial depois — a série nunca anda para trás nem repete. Cobre também a data de dia inteiro: recusa dia que não existe no calendário, aceita ano bissexto e garante que a data escolhida representa o mesmo dia no horário do Brasil, que é a falha clássica de fuso. Fecha com a validação compartilhada entre tela e servidor: pelo menos um tipo marcado, cliente/fornecedor obrigatório só nos dois tipos que o exigem e descartado quando não se aplica, descrição obrigatória e data do ocorrido nunca futura — com o dia de hoje entrando como parâmetro, porque a regra pura não lê relógio. Só então implementa. | 2026-07-21 13:46:01 | 2026-07-21 14:00:29 | 14min 28s |
| 2 | Banco: criação do registro com número gerado dentro da transação, sem duplicidade | Escreve antes os testes do acesso a dados: o primeiro número do ano, a continuidade da série, o número inicial configurável pelo ambiente, a consulta filtrando pelo ano certo para a série reiniciar em janeiro, tudo dentro de uma única transação, e a trava que serializa a numeração antes da leitura — é ela que impede dois envios simultâneos receberem o mesmo número depois de a pessoa já ter assinado. Depois implementa a criação, que fixa o estado inicial do registro no servidor e devolve o número gerado. O banco em si não muda: todos os campos já existiam, então **não há migração nesta entrega**. | 2026-07-21 14:00:29 | 2026-07-21 14:05:12 | 4min 43s |
| 3 | Web: tela de abertura, validação no servidor e assinatura do emitente | Escreve antes os testes da ação do servidor: qualquer pessoa ativa pode abrir um registro — é a única ação do sistema sem restrição de perfil —, o emitente e o setor saem sempre da sessão e nunca do que o cliente enviou, a validação é refeita no servidor mesmo com a tela satisfeita, uma entrada inválida não chega a gastar verificação de senha, e senha errada devolve a mensagem sem criar nada. Depois implementa a action com a sequência autenticar, validar, assinar e gravar, e a tela: campos automáticos em leitura (número e data de abertura só existem após o envio), marcação múltipla dos tipos, o campo de cliente/fornecedor que aparece e vira obrigatório conforme a marcação, a descrição detalhada, o modal de assinatura já existente e o painel de confirmação com o número gerado em destaque. Acrescenta o atalho de abertura na navegação, visível a todos. | 2026-07-21 14:05:12 | 2026-07-21 14:09:40 | 4min 28s |
| 4 | Atualizar os reference docs | Refletir nos reference docs (.claude/commands/rnc-*.md) a regra de numeração e sua trava por ano, o tratamento de data de dia inteiro e por que ele existe, o contrato da nova ação do servidor — incluindo a ausência deliberada de restrição de perfil —, a nova rota e as convenções de campo de data e de marcação múltipla, para que próximos trabalhos tenham o contexto correto. | 2026-07-21 14:09:40 | 2026-07-21 14:13:09 | 3min 29s |
| 5 | Instalar dependências e validar tudo manualmente | Rodar a instalação de dependências (o pacote de dados passou a usar a regra de numeração do domínio), executar a bateria de testes dos três pacotes e a verificação de tipos, e validar na tela o caminho feliz — abrir um registro, assinar e conferir o número gerado — e as bordas que importam: data do ocorrido futura recusada, cliente/fornecedor exigido nos dois tipos que o pedem, descrição vazia recusada, senha errada mostrando a mensagem dentro do modal, e o segundo registro do ano recebendo o número seguinte. **Não há migração a aplicar nesta entrega** — o banco não muda. | — | 2026-07-21 15:00:10 | — |

---

## Resumo

**Tempo total (etapas 1 a 4): 27min 08s** — 13:46:01 → 14:13:09.
**Etapa 5 (manual) encerrada em 2026-07-21 15:00:10.**

Concluídas: **5 de 5**. Domínio, banco, web e reference docs entregues, com os 64
casos de teste escritos antes da implementação e auditados por leitura; a
instalação, a bateria de testes e a verificação de tipos foram rodadas
manualmente pelo usuário e aprovadas.

### Correção surgida na validação manual

A bateria acusou **1 falha em 88** em `apps/web/test/rnc-actions.test.ts`: o teste
exigia que a mensagem de recusa apontasse o **campo**, e a mensagem de descrição
vazia usava o verbo (`'Descreva a não conformidade em detalhe.'`) enquanto todas
as irmãs usam o substantivo (`'A data do ocorrido…'`, `'A descrição deve ter no
máximo…'`, `'Informe o cliente ou fornecedor…'`). Corrigido no schema, não no
teste — a asserção estava certa e o outlier era a mensagem:
`packages/core/src/schemas/abertura.ts` passou a usar
`'Informe a descrição detalhada da não conformidade.'`. O teste do core (caso 36)
assere o *path* `descricao`, não o texto, e seguiu passando.

### Desvios do plano, e por quê

- **`packages/db/src/cliente.ts` (arquivo novo, não previsto).** O plano previa
  `src/rnc.ts` consumindo o `prisma` de `src/index.ts`, mas o barrel passou a
  reexportar `./rnc` — o que fecharia um ciclo de importação e, pior, deixaria o
  teste de `criarRnc` sem alvo estável para o `vi.mock` (mockar o barrel apagaria
  a própria função sob teste). O singleton saiu para módulo próprio; `@rnc/db`
  continua exportando `prisma` e nenhum consumidor mudou. Fase 2 ficou com 5
  arquivos, dentro do teto.
- **Ano da série lido no fuso de São Paulo, não em UTC.** O plano não fixava a
  derivação. `getUTCFullYear()` erraria exatamente onde importa: RNC aberta em
  31/12 às 22:00 em São Paulo é 01/01 em UTC, e a série do ano novo começaria com
  um registro datado do ano anterior no FOR 004 impresso.
- **Asserções reforçadas após a auditoria dos testes**, sem inventar casos novos:
  ordem *e* posição da trava dentro da transação (44/45), tipo de erro ancorado
  em `RNC_SEQ_INICIAL` (48), argumentos do Argon2id (52/60), conteúdo das
  mensagens de recusa (57/58/60), identidade de referência entre `dataAbertura` e
  `assinadoEmitenteEm` (62), `trim` do cliente/fornecedor (37) e senha em claro
  não vazando para a camada de dados (56).

### Ponta solta registrada (fora do escopo desta entrega)

`ErroBloqueio` (5 erros em 15min no modal de assinatura) é tratado pela action,
como manda a decisão 5 do plano, mas **não tem caso de teste** — a tabela dos 64
não previa um. Vale um caso em E6, quando a tratativa reusar o mesmo caminho.

---

## Resumo do que foi implementado

**E4 — Abertura de RNC (T4.1, T4.2 e T4.3).** O sistema passa a criar RNC: antes
desta entrega nenhum registro `Rnc` jamais tinha sido escrito, e não existia rota,
action, schema ou função de numeração. O `schema.prisma` **não mudou** — todos os
campos existiam desde T1.2, então **não houve migração**.

### O que foi entregue

**Domínio (`packages/core`)**

- `src/numeracao/index.ts` — `formatarNumero(seq, ano)` (`'0001/2026'`, sem truncar
  acima de 9999) e `proximoSequencial(ultimo, inicial)` = `max(ultimo + 1, inicial)`.
- `src/datas.ts` — data civil como string ISO `AAAA-MM-DD`: `ehDataIso` (formato
  **e** calendário real), `dataIsoParaData` (âncora meio-dia UTC) e `anoDeDataIso`.
- `src/schemas/abertura.ts` — fábrica `criarAberturaSchema(hojeIso)` e
  `exigeTerceiroEnvolvido`, a condicional do cliente/fornecedor definida uma vez.

**Dados (`packages/db`)**

- `src/rnc.ts` — `criarRnc` com `$transaction`, `pg_advisory_xact_lock(4711, ano)`
  e `status: 'ABERTA'` fixado no servidor; devolve `{ id, numero }`.
- `src/cliente.ts` — singleton do Prisma extraído (ver desvios acima).
- `RNC_SEQ_INICIAL` passa a ser lido **em runtime**, não só no boot do seed.

**Web (`apps/web`)**

- `app/actions/rnc.ts` — `abrirRnc`: autentica, valida, assina, grava, revalida.
- `app/(app)/rnc/abertura/` — tela do FOR 004 §5.4 com campos automáticos,
  marcação múltipla, campo condicional, `ModalAssinatura` e painel de confirmação.
- `components/ui/textarea.tsx`, `lib/format.ts` (`dataIsoEmSaoPaulo`) e o atalho
  "Abrir RNC" no cabeçalho e na home.

### Por quê

Três problemas concretos moldaram a solução:

1. **Numeração sem buraco nem duplicidade.** `@@unique([ano, sequencial])` sozinho
   transforma corrida em erro para o usuário **depois** de ele já ter assinado, e a
   transação sozinha não resolve porque em `READ COMMITTED` um `findFirst` não
   enxerga o `create` não confirmado do outro. A trava consultiva por ano serializa
   as aberturas simultâneas; o `@@unique` fica como rede de segurança.
2. **Fuso horário.** `new Date('2026-07-21')` é meia-noite **UTC** = 21:00 do dia 20
   em São Paulo. Mantendo a data civil como string, a comparação "não futura" é
   lexicográfica = cronológica, e o core continua sem ler relógio nem formatar data.
   O mesmo raciocínio fixou o ano da série no fuso de São Paulo.
3. **Custo da assinatura.** Argon2id é caro por projeto e consome uma tentativa do
   rate limit (5/15min) — daí validar o Zod **antes** de assinar.

### Cobertura

64 casos escritos antes da implementação e auditados pelo `conferir-testes`, que
derrubou seis asserções que passariam sem testar nada (trava fora da transação,
`create` fora da transação, `TypeError` errado, argumentos do Argon2id não
ancorados, e igualdade de valor onde o bug real é de referência):

| Arquivo | Casos |
|---|---|
| `packages/core/test/datas.test.ts` | 10 |
| `packages/core/test/numeracao/numeracao.test.ts` | 13 |
| `packages/core/test/schemas/abertura.test.ts` | 16 |
| `packages/db/test/rnc.test.ts` | 9 |
| `apps/web/test/format.test.ts` (acréscimo) | 3 |
| `apps/web/test/rnc-actions.test.ts` | 13 |
