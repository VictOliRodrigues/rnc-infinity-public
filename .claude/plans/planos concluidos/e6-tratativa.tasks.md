# Tracking de execução — e6-tratativa

Tempo gasto em cada etapa. Linguagem meio termo: dá pra alguém de fora acompanhar, mas mantém os termos do trabalho.

**Início:** 2026-07-21 18:42:29

| # | Etapa | O que está sendo feito | Início | Fim | Duração |
|---|-------|------------------------|--------|-----|---------|
| 1 | Domínio: as regras de preenchimento da tratativa e da designação, cobertas por testes | Primeiro escreve a cobertura de testes das validações puras, antes de qualquer código. A tratativa exige ao menos uma disposição marcada, com marcação repetida sendo descartada; quando a marcação inclui "Outro", o texto livre vira obrigatório — e quando não inclui, o texto digitado antes é jogado fora, para não gravar resíduo de um campo que a tela escondeu. A descrição da disposição é obrigatória e tem limite. A data da resolução precisa existir no calendário e não pode ser futura: quem assina declara que a disposição **foi** executada, e uma data futura mandaria para a reinspeção algo que ainda não aconteceu — é uma regra assumida, o escopo só diz "selecionável". A designação valida pessoa e setor informados e descarta qualquer campo extra vindo do cliente, para que ninguém consiga forjar o estado do registro ou quem designou. A condicional do "Outro" é escrita uma vez só e usada tanto pela validação quanto pela tela, senão a tela esconderia um campo que a validação exige. | 2026-07-21 18:42:29 | 2026-07-21 19:05:39 | 23min |
| 2 | Banco: gravação da designação e da tratativa com guarda de concorrência | Escreve antes os testes e depois as duas gravações. A designação registra a pessoa responsável, o setor, quem designou e quando, e move o registro para "em tratativa"; ela serve tanto para a primeira designação quanto para a troca de responsável no meio do caminho — a diferença é só o estado de origem. A tratativa grava as disposições, a descrição, a data da resolução e a assinatura, e move o registro para "aguardando verificação". As duas gravações levam o estado esperado dentro da condição de escrita e conferem que uma linha foi de fato afetada: entre ler o registro para autorizar e gravar, outra pessoa pode ter mudado o estado, e sem essa condição um envio atrasado sobrescreveria uma troca de responsável que já aconteceu. Na tratativa a condição inclui também o responsável, o que faz o envio de quem foi substituído falhar com mensagem em vez de gravar por cima. **Não há migração nesta entrega** — todos os campos já existem no banco desde a fundação; o que muda é que agora alguém os escreve. | 2026-07-21 19:05:39 | 2026-07-21 19:12:59 | 7min |
| 3 | Web: designação e troca de responsável a partir da tela do registro | Escreve antes os testes das actions do servidor e da montagem da lista de candidatos, cobrindo autorização por perfil e por estado, validação, o caso do registro que a pessoa não pode enxergar e o caso do estado que mudou no meio. Depois implementa: um modal na tela do registro onde a gestão da qualidade escolhe a pessoa responsável — escolher a pessoa preenche o setor a partir do cadastro dela, e o campo continua editável, como o escopo pede. Só entram na lista pessoas e setores ativos, e o servidor reconfere os dois no envio, porque a lista foi montada antes e pode ter envelhecido. A designação **não** pede confirmação de senha: o escopo reserva a assinatura para a abertura, a tratativa e a verificação. Enquanto o registro estiver em tratativa, a gestão da qualidade pode trocar o responsável; a troca renova o carimbo de designação, o que reinicia a contagem de tempo parado — quem acabou de receber o registro não nasce com o atraso de quem estava antes. Os botões que estavam desabilitados na tela passam a funcionar, e o painel de pendências passa a levar direto ao preenchimento. | 2026-07-21 19:12:59 | 2026-07-21 19:15:10 | 2min |
| 4 | Web: tela de tratativa com assinatura e envio | Escreve antes os testes do envio: só a pessoa designada preenche — nem a gestão da qualidade preenche tratativa alheia, mas ela preenche a própria quando é a designada —, o estado precisa ser o de tratativa, a validação roda de novo no servidor mesmo com a tela satisfeita, a senha só é verificada depois de o formulário passar (para um erro de digitação não aproximar ninguém do bloqueio por tentativas), e a assinatura e a gravação recebem o mesmo instante. Depois implementa a tela: no topo, tudo o que o emitente preencheu em somente leitura, incluindo o carimbo da assinatura dele — o mesmo bloco já usado na tela de leitura do registro, reaproveitado em vez de reescrito. Abaixo, responsável e setor em somente leitura, as disposições em marcação múltipla com o campo de texto livre aparecendo apenas quando "Outro" é marcado, a descrição da disposição e a data da resolução. O envio abre a confirmação de senha já existente e, confirmado, move o registro para "aguardando verificação". Quem enxerga o registro mas não pode preenchê-lo recebe "não encontrado" ao tentar chegar pela barra de endereço: ver não é preencher. | 2026-07-21 19:15:10 | 2026-07-21 19:16:31 | 1min |
| 5 | Atualizar os reference docs | Refletir nos reference docs (.claude/commands/rnc-*.md) as três transições de estado que passaram a existir e por que a centralização delas continua sendo trabalho da próxima épica, o contrato das duas actions novas, a regra de que só a pessoa designada preenche, a decisão de a designação não exigir senha, a troca de responsável renovando a contagem de tempo parado, a guarda de concorrência na gravação, as telas e rotas novas, o novo destino do painel de pendências, e a nota de que o banco não mudou nesta entrega — para que próximos trabalhos tenham o contexto correto. | 2026-07-21 19:16:31 | 2026-07-21 19:19:41 | 3min |
| 6 | Validar tudo manualmente | Executar a bateria de testes dos três pacotes e a verificação de tipos. Depois validar na tela, com os três perfis: a gestão da qualidade designa alguém e o registro sai da fila de "sem responsável" e entra nas pendências da pessoa; a pessoa designada abre a tratativa pelo painel de pendências, preenche, marca "Outro" para conferir o campo condicional, assina e o registro passa a aguardar verificação; um usuário comum que não é o designado tenta chegar à tela de preenchimento pela barra de endereço e recebe "não encontrado"; a gestão da qualidade troca o responsável no meio do caminho e confere que a pendência muda de lado e que a contagem de tempo parado reinicia. **Não há migração a aplicar nesta entrega.** | 2026-07-21 19:19:41 | 2026-07-21 20:23:16 | 1h 04min |

---

## Resumo

**Tempo total:** 1h 41min — de 2026-07-21 18:42:29 a 2026-07-21 20:23:16.
Implementação (blocos 1 a 5): 37min. Validação manual (bloco 6): 1h 04min.

**Concluídas:** os seis blocos. Domínio, banco, web/designação, web/tratativa,
reference docs, e a validação manual — a bateria dos três pacotes e a
verificação de tipos rodaram antes do commit, e o roteiro de tela com os três
perfis foi conferido. **Não havia migração a aplicar nesta entrega.**

**Pendente:** nada.

**Cobertura escrita antes da implementação:** 62 casos, auditados pelo `conferir-testes` sem ressalvas.

| Pacote | Arquivo de teste | Casos |
|---|---|---|
| `@rnc/core` | `test/schemas/tratativa.test.ts` | 1–17 |
| `@rnc/db` | `test/rnc.test.ts` (acréscimo) | 18–24 |
| `@rnc/web` | `test/tratativa-actions.test.ts` | 25–53 |
| `@rnc/web` | `test/designacao.test.ts` | 54–57 |
| `@rnc/web` | `test/detalhe-rnc.test.ts` (acréscimo) | 58–60 |
| `@rnc/web` | `test/pendencias.test.ts` (caso atualizado) | 61–62 |

**Itens do backlog:** T6.1, T6.2, T6.3 e T6.4 entregues e marcados ✅ — a épica
E6 está concluída, e com ela a fase 3 da ordem sugerida ("fluxo de tratativa
fechado").

---

## Resumo do que foi implementado

**O quê.** A E6 fez a RNC *andar*. Até aqui o sistema sabia abrir (E4) e ler
(E5), mas a RNC nascia `ABERTA` e morria `ABERTA` — não havia caminho de saída
desse estado. Esta é a primeira épica que **muda o estado** de uma RNC: a
Gestão da Qualidade designa um responsável, pode trocá-lo no meio do caminho, e
o designado preenche e assina a seção 2 do FOR 004, que leva a RNC para
`AGUARDANDO_VERIFICACAO`.

**Por quê.** Sem a tratativa, o sistema era um arquivo de reclamações: registrava
a não conformidade e não tinha como registrar o que foi feito a respeito. As três
transições entregues aqui são o miolo do ciclo da ISO 9001 §10.2 que o FOR 004
documenta.

**Como.**

*Domínio (`packages/core`)* — um módulo: `schemas/tratativa.ts`, com
`criarTratativaSchema(hojeIso)` (fábrica, pela mesma razão da abertura: a regra
de data precisa de um "hoje" e o core não lê relógio) e `designacaoSchema`. A
condicional do `"Outro"` vive em `exigeDisposicaoOutro` e é consumida **pela UI
e pelo schema** — a mesma função que exige o campo decide se ele aparece.
`estado/acoes.ts` **não foi tocado**: a autorização usa `podeExecutar`, a segunda
leitura da matriz que E5 escreveu exatamente para isso, e `transicao()` continua
sendo T7.4.

*Dados (`packages/db`)* — `designarResponsavel()` e `registrarTratativa()` em
`src/rnc.ts`. **Sem migration:** todos os campos da seção 2 existem desde T1.2;
o que mudou é que agora alguém os escreve. A decisão de engenharia que sustenta
a correção: **as duas escritas são condicionais** — `updateMany` com o estado
esperado dentro do `where` e confirmação de `count === 1`. Um `update` por chave
única gravaria sempre, e entre ler a RNC para autorizar e gravar outro request
pode ter mudado o estado. Na tratativa o `where` inclui também `responsavelId`:
se o RGQ redesignou enquanto a pessoa preenchia, o envio **falha com mensagem**
em vez de sobrescrever a designação nova.

*Web (`apps/web`)* — duas server actions (`app/actions/tratativa.ts`), o modal
de designação no detalhe, a rota `/rnc/[id]/tratativa` e `lib/designacao.ts`.
Três notas que economizam tempo depois:

- **Assimetria de erro deliberada:** estado errado devolve `{ ok: false }`,
  papel/pessoa errados **lançam** `ErroAutorizacao`. `podeExecutar` devolve
  `false` nos dois casos e sozinho não os distingue, então a guarda de estado é
  explícita e vem antes dela. "A RNC não está mais nesse estado" é resposta de
  formulário; "você não pode fazer isso" é falha de permissão.
- **Designar não pede senha** — §4 lista abertura, tratativa e verificação, e
  §5.5 chama a designação de "modal simples". Grava `designadoPorId` e
  `designadoEm`, ambos do servidor.
- **Redesignar renova `designadoEm`**, e com isso o "Parado há" reinicia — quem
  acabou de receber a RNC não nasce com o atraso de quem estava antes. O
  histórico das designações anteriores é o `LogAuditoria` (T8.1).

**Testes.** 62 casos escritos antes da primeira linha de implementação e
auditados pelo `conferir-testes` sem ressalvas. Os que mais importam são os
pares que fixam distinções fáceis de colapsar: o RGQ que **não** trata RNC alheia
ao lado do RGQ que **trata** a própria quando é o designado; a transição
permitida ao lado da proibida por estado *e* por papel; e o envio de quem foi
substituído no meio do preenchimento, que prova que a guarda otimista não é
decorativa.

**Dívida registrada.** E6 foi a **terceira** épica a deixar só marcadores
`TODO(T8.1 · E8)` no lugar da escrita em `LogAuditoria` — e é a que mais produz
evento auditável (designação, redesignação, assinatura). O backlog diz que E8
deveria ter começado junto com E4. Recomendação registrada em plano e reference
doc: **subir T8.1 antes de E7**, enquanto o retrofit ainda cabe em três actions.
