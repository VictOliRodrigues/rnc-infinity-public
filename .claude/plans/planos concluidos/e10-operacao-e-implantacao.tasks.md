# Tracking de execução — e10-operacao-e-implantacao

Tempo gasto em cada etapa. Linguagem meio termo: dá pra alguém de fora acompanhar, mas mantém os termos do trabalho.

**Início:** 2026-07-24 13:33:55

| # | Etapa | O que está sendo feito | Início | Fim | Duração |
|---|-------|------------------------|--------|-----|---------|
| 1 | Publicação na rede: o sistema passa a responder pelo endereço do servidor | Hoje o proxy só atende por nome ("rnc.local"), e o acesso combinado é por endereço e porta — do jeito que está, toda estação receberia "página não encontrada" e ninguém entraria. O proxy passa a responder em qualquer endereço, a porta de acesso vira configuração em vez de número fixo, e o proxy passa a carimbar o endereço real de quem fez a requisição, para que o log de auditoria não possa ser falsificado por uma máquina da rede. Junto: o banco deixa de ficar acessível para a rede inteira, a aplicação ganha uma sonda de saúde para o proxy só liberar acesso depois que ela estiver servindo, e os contêineres passam a reconhecer o fuso de São Paulo (sem isso os registros de hora saem três horas fora, calados). | 2026-07-24 13:33:55 | 2026-07-24 13:40:41 | 6min 46s |
| 2 | Carga inicial dentro do Docker e os parâmetros de numeração da virada | Hoje a criação do primeiro administrador só roda a partir de uma máquina de desenvolvimento — o servidor não tem esse ferramental, e sem ela o sistema sobe com a tela de entrada inacessível para todo mundo. Passa a existir um caminho de carga inicial que roda no próprio servidor, uma vez, na virada, e sai. A senha temporária do primeiro administrador deixa de ter valor padrão previsível. E o parâmetro de numeração da ação corretiva, que hoje é lido pelo sistema mas nunca chega ao contêiner, passa a chegar — a falha era silenciosa e o número, uma vez gravado, não se altera. | 2026-07-24 13:40:41 | 2026-07-24 13:42:32 | 1min 51s |
| 3 | Backup diário, verificação do arquivo gerado e alarme de rotina parada | O sistema sobe hoje sem nenhuma rotina de backup: perder o disco do servidor apagaria todos os registros assinados e a trilha de auditoria junto. Entra a rotina que gera uma cópia do banco por dia no horário combinado, numa pasta do servidor definida na configuração. A rotina confere que o arquivo gerado presta de verdade — tamanho mínimo, índice legível e todas as tabelas esperadas dentro —, apaga as cópias antigas conforme a retenção, e recupera o backup do dia se o servidor estiver desligado na hora marcada. Uma tarefa agendada do Windows vigia a idade da cópia mais recente e sinaliza com erro visível se a rotina parar. A cópia para uma pasta de rede fica implementada e desligada, para ser ligada depois sem mexer em código. | 2026-07-24 13:42:32 | 2026-07-24 13:47:50 | 5min 18s |
| 4 | Documentos de implantação, operação, homologação e treinamento | Hoje não existe nenhum documento dizendo como subir, como restaurar ou como validar — a única instrução é um comentário de duas linhas num arquivo de configuração. Entram: o roteiro de subida passo a passo para o servidor, incluindo como recuperar o acesso se a senha do administrador se perder; o procedimento de backup e o ensaio de restauração em banco descartável; o roteiro de homologação ponta a ponta dos dois fluxos nos três perfis, com os casos de borda que só aparecem com gente usando (visibilidade cruzada, bloqueio por tentativas, acesso por endereço direto); o registro da conferência do formulário de ação corretiva já aprovada, que fecha a entrega anterior; e os guias curtos por papel, em texto e numa versão pronta para imprimir em folha A4. Entra também um ambiente isolado para homologar, para que os documentos de teste não consumam a numeração que vai valer de verdade. | 2026-07-24 13:47:50 | 2026-07-24 14:00:30 | ~12min 40s |
| 5 | Atualizar os reference docs e o backlog | Refletir nos reference docs (.claude/commands/rnc-*.md) as decisões desta épica — acesso sem HTTPS, endereço e porta, a garantia nova sobre o endereço registrado na auditoria, e o inventário completo de configuração, hoje incompleto e espalhado. Remover uma instrução desatualizada que mandaria rodar em produção um comando de desenvolvimento capaz de exigir reinício do banco. No backlog, corrigir a linha que contradiz a decisão de numeração e reescrever os dois subtasks que foram redigidos como pergunta antes das decisões desta sessão. | 2026-07-24 14:00:30 | 2026-07-24 14:04:34 | ~4min 04s |
| 6 | Rodar a bateria de testes e commitar a épica | Executar os testes dos três pacotes, conferir que o arquivo novo do FOR 005 passa junto com o que já existia, e registrar a entrega em commits separados por escopo. Nenhuma migração de banco é necessária nesta épica. | — | 2026-07-24 15:12:45 | — |
| 7 | Subir no servidor e validar manualmente | Preencher os valores do ambiente de produção, subir a aplicação no servidor, rodar a carga inicial, criar a tarefa agendada de cópia para a rede, executar o ensaio de restauração e percorrer o roteiro de homologação nos três perfis antes de liberar para os usuários. **Não é trabalho de código** — é o go-live, conduzido pelo `docs/runbook-implantacao.md`. | — | pendente (go-live) | — |

---

## Resumo

**Tempo total de execução:** 30min 39s de implementação (2026-07-24 13:33:55 →
14:04:34), mais os ajustes de teste que vieram das duas auditorias e o commit às
15:12:45.

**Concluído:** blocos 1 a 6 — publicação na rede · carga inicial e parâmetros de
numeração · backup com verificação e alarme · documentos de implantação,
operação, homologação, conferência do FOR 005 e treinamento · reference docs e
backlog · testes e commit.

**Pendente:** bloco 7 — subir no servidor e validar manualmente. **Não é trabalho
de código**, é o go-live, e nada aqui o substitui: preencher os segredos no
`.env`, subir, rodar a carga inicial, criar a Tarefa Agendada do vigia, fazer o
ensaio de restauração e percorrer o roteiro de homologação nos três perfis antes
de liberar para os usuários. O condutor desse bloco é o
`docs/runbook-implantacao.md`, entregue nesta épica justamente para isso. Nenhuma
migração de banco é necessária.

> É por causa desse bloco que a E10 fecha no backlog com **✅ parcial**: os
> subtasks que dependem de execução no servidor (teste de restauração, cadastro
> dos setores e usuários reais, a sessão de treinamento e os ajustes de última
> hora) e a cópia para a rede — entregue e desligada por decisão — continuam 🔄.
> Marcar ✅ neles seria antecipar item que não entrou em commit nenhum.

**TDD.** Um único arquivo de teste, como o plano declarou:
`apps/web/test/for005-pdf.test.ts`, com os 5 casos de paginação do FOR 005.
Passou por **duas** rodadas de auditoria. A primeira reprovou em 5 pontos — entre
eles um caso cujo docblock prometia guardar contra truncamento sem asserir nada
a respeito, e um cujo motor de paginação não era o que o nome dizia. Corrigidos e
re-medidos; a segunda rodada voltou sem apontamentos, e dois endurecimentos
opcionais dela também entraram (a quebra tem de cair dentro do plano de ação; as
duas pontas do texto longo são conferidas, não só a cauda).

**Um defeito pego na validação, não no servidor.** A entrada de volume do serviço
`backup` tinha `": "` (dois-pontos + espaço) dentro da mensagem do `${VAR:?...}`,
o que faz o YAML ler o item de sequência como **mapa** em vez de string — o
Compose recusaria o arquivo no primeiro `up`, no servidor, no dia da virada.
Corrigido com aspas e a mensagem sem `": "`. Os dois compose foram validados por
parser, os dois `.sh` por `sh -n` (e conferidos como LF), e o `.ps1` pelo parser
do PowerShell 5.1 — que também é a prova de que ele não usa ternário, `??` nem
`&&`, que na 5.1 seriam erro de sintaxe.

**Observação sobre as durações dos blocos 4 e 5:** a fronteira entre os dois é
aproximada (marcada com `~`). Os blocos 1, 2 e 3 têm carimbos medidos nas duas
pontas; no 4 e no 5 só o início do 4 e o fim do 5 foram capturados, e o corte
entre eles foi estimado.

---

## Resumo do que foi implementado

O go-live único de RNC + RAC (E10), mais o portão que faltava da E12. Onze
commits, separados por escopo.

### O quê

**Infraestrutura (`docker/`)** — o grosso da entrega.

- **`Caddyfile` reescrito.** O endereço do site virou o curinga `:80`, no lugar
  dos blocos nomeados. Ganhou log de acesso em JSON no stdout, a reescrita de
  `X-Forwarded-For`/`X-Real-IP` com o IP real da conexão, e o bloco de HTTPS
  futuro comentado com os quatro passos na ordem certa.
- **`compose.yml`** — banco ligado só ao loopback e sem senha default; `web` com
  `RAC_SEQ_INICIAL`, healthcheck via `/login` e sem as `SEED_ADMIN_*`; `proxy` em
  `${APP_PORT:-8091}` esperando o `web` saudável; serviços **`seed`** (profile,
  execução única) e **`backup`** novos.
- **`Dockerfile.web`** — `tzdata` no estágio `base` e o estágio **`seeder`**
  inserido entre `builder` e `runner`.
- **`backup/backup.sh`, `backup/agendador.sh`, `backup/vigia-backup.ps1`** — o
  dump diário conferido, o agendamento com catch-up dentro do contêiner, e o
  alarme + cópia para a rede (desligada) como Tarefa Agendada do Windows.
- **`compose.homolog.yml`** — stack isolada para homologar sem sujar a série.

**Dados** — `SETORES_BASE` passou a ter só `Gestão da Qualidade`.

**Web** — só o docblock de `opcoesCookieSessao()` e o teste novo
`test/for005-pdf.test.ts`. Nenhuma tela, action ou componente mudou.

**Documentos (`docs/`)** — `runbook-implantacao.md`, `operacao-backup.md`,
`roteiro-homologacao.md`, `conferencia-for-005.md` e cinco guias por papel em
`treinamento/`, mais a versão única para impressão em A4.

**Configuração e reference docs** — `.env.example` com as cinco variáveis novas e
os textos de decisão; `rnc-db.md`, `rnc-web.md` e `rnc-core.md` atualizados.

### Por quê

O levantamento achou **três bloqueadores** que só se manifestam no servidor —
nenhum aparece rodando o sistema em desenvolvimento:

1. **404 no acesso por IP.** No Caddy v2 o endereço do site é matcher de host, e
   `http://rnc.local, http://localhost` não casa com `Host: 192.168.1.50:8091`.
   Nenhuma rota executava: 404 de corpo vazio na aplicação inteira, `/login`
   inclusive, com `docker compose ps` mostrando tudo `Up`.
2. **Sem caminho para criar o primeiro usuário dentro do Docker.** O seed é o
   único caminho de criação de conta, o entrypoint não o roda (por decisão
   correta) e o `runner` não consegue rodá-lo. Semear exigiria Node + pnpm no
   servidor. O sistema subiria com a tela de login inacessível para todo mundo.
3. **Zero backup.** Perder o volume `rnc_pgdata` apagaria todos os RNC e RAC
   assinados e a trilha de auditoria imutável junto, sem cópia nenhuma.

E dez arestas de produção, das quais três valem registro por serem falhas
**silenciosas**: `RAC_SEQ_INICIAL` era lida mas nunca chegava ao contêiner (o
número saía certo por coincidência, num dado imutável); sem `tzdata` o `TZ` caía
em UTC calado; e o campo `ip` do `LogAuditoria` ia a produção forjável por
qualquer estação, enquanto o reference doc já afirmava o contrário.

### Como

Sete fases, infraestrutura → dados → web → documentos → reference docs, no máximo
5 arquivos por fase. `packages/core` **não foi tocado** e **nenhuma migration
nova** entrou: a máquina de estados, a visibilidade, a assinatura e a regra de
escrita do log são exatamente as mesmas. As duas únicas invariantes que a épica
encosta são de configuração, não de regra — as duas séries passam a respeitar o
`.env` de verdade, e o `ip` do log deixa de ser forjável.

### Testes

Um único arquivo, como o plano declarou: **`apps/web/test/for005-pdf.test.ts`**,
com cinco casos de paginação do FOR 005 (RAC mínimo, RAC típico, plano de ação
longo com rodapé em todas as folhas, seção não cortada entre folhas, campo
patológico de ~20.000 caracteres). Reaproveita o helper de medição do
`for004-pdf.test.ts` — método único, senão os dois divergem e um passa a mentir.
Passou por **duas** auditorias; a primeira reprovou em 5 pontos, entre eles um
caso cujo docblock prometia guardar contra truncamento sem asserir nada a
respeito.

O resto da épica é YAML, shell e documento humano, sem seam de código para teste
unitário — o precedente do projeto é a T9.3, aceita como roteiro humano. A
validação equivalente foi feita por parser: os dois compose, os dois `.sh` com
`sh -n` (e conferidos como LF), e o `.ps1` pelo parser do PowerShell 5.1 — que é
também a prova de que ele não usa ternário, `??` nem `&&`.

### O defeito que essa validação pegou

A entrada de volume do serviço `backup` tinha `": "` (dois-pontos + espaço)
dentro da mensagem do `${VAR:?...}`, o que faz o YAML ler o item de sequência
como **mapa** em vez de string. O Compose recusaria o arquivo no primeiro `up` —
no servidor, no dia da virada. Corrigido com aspas e a mensagem sem `": "`.

### O que ficou consciente e escrito

- **Cópia do backup para fora do host: entregue e desligada** (D1). É desvio de
  §9 do escopo. A pasta local protege contra perder o **volume**, não contra
  perder o **servidor**. Ligar é preencher `-Destino` na Tarefa Agendada.
- **Um único RGQ** (D2) — ponto único de falha aceito, com a saída via `psql`
  escrita no runbook **antes** de alguém precisar dela.
- **Troca de responsável pelo processo e correção pós-assinatura no RAC** (D3) —
  lacunas entre o escopo do módulo e o que E11/E12 entregaram, registradas nos
  guias de treinamento.
- **HTTPS, domínio e monitoramento por e-mail** ficaram fora, preparados e
  comentados.
