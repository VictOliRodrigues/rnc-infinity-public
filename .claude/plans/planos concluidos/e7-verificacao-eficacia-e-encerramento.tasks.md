# Tracking de execução — e7-verificacao-eficacia-e-encerramento

Tempo gasto em cada etapa. Linguagem meio termo: dá pra alguém de fora acompanhar, mas mantém os termos do trabalho.

**Início:** 2026-07-21 21:35:08

| # | Etapa | O que está sendo feito | Início | Fim | Duração |
|---|-------|------------------------|--------|-----|---------|
| 1 | Domínio: máquina de estados centralizada, com transição permitida e proibida coberta por testes | Levantamento de como as transições estavam hoje — a regra de quem pode agir já era central, mas o estado resultante estava repetido dentro do banco. Primeiro os testes: cada caminho válido do ciclo (designar, redesignar, tratar, encerrar como eficaz, encerrar como ineficaz, cancelar) e os inválidos (papel errado, pessoa errada, estado errado e qualquer ação sobre documento já encerrado), mais uma varredura que confronta a nova regra com a de permissão já existente em todas as combinações. Depois a regra em si, construída **sobre** a tabela de permissões, sem duplicá-la. | 2026-07-21 21:35:08 | 2026-07-21 21:44:10 | 9min |
| 2 | Domínio: validação da verificação de eficácia e do cancelamento | Testes antes: número da RAC obrigatório quando a solução não foi adequada e descartado quando foi, data da reinspeção válida e não futura, observações opcionais com limite, justificativa de cancelamento obrigatória e campos forjados descartados. Em seguida a validação compartilhada entre tela e servidor, com a condicional do número da RAC definida uma vez só para os dois lados. | 2026-07-21 21:44:10 | 2026-07-21 21:46:18 | 2min |
| 3 | Banco: campos de cancelamento, migração e as duas escritas de encerramento | Novo trecho no schema para registrar quem cancelou, quando e por quê — a justificativa exigida pela regra precisa ficar no próprio documento, não só na trilha de auditoria. Testes cobrindo a escrita condicional: encerramento só grava se o documento ainda estiver aguardando verificação, cancelamento só se ainda não estiver encerrado, e o estado de destino passa a vir do domínio em vez de ser repetido aqui. Depois as duas funções de escrita e o ajuste das duas já existentes. Migração preparada, não aplicada. | 2026-07-21 21:46:18 | 2026-07-21 21:50:40 | 4min |
| 4 | Web: verificação de eficácia — tela, autorização e confirmação de que a ação é final | Testes da action primeiro: só a Gestão da Qualidade verifica, só no estado certo, validação antes de pedir a senha, senha recusada não grava, e o encerramento sai eficaz ou ineficaz conforme a resposta. Depois a action com a espinha completa (sessão, validação, visibilidade, transição, assinatura, gravação, revalidação) e a tela: as duas seções anteriores em leitura reaproveitadas do detalhe, os campos da reinspeção com o número da RAC aparecendo só no "Não", um passo de confirmação deixando claro que não há reabertura e o modal de assinatura já existente. | 2026-07-21 21:50:40 | 2026-07-21 21:56:10 | 6min |
| 5 | Web: cancelamento pelo RGQ e o encerramento visível no detalhe | Testes da action de cancelamento: justificativa obrigatória, bloqueio em documento já encerrado, recusa de quem não é da Gestão da Qualidade e ausência de pedido de senha. Depois o modal com a justificativa, a ligação dos dois botões que estavam desabilitados no detalhe, a faixa de encerramento no topo do documento (número da RAC em destaque quando ineficaz, justificativa quando cancelado) e o ajuste do atalho de pendências, que passa a levar direto à tela de verificação. | 2026-07-21 21:56:10 | 2026-07-21 21:58:05 | 2min |
| 6 | Atualizar os reference docs e aplicar a migração e validar tudo manualmente | Refletir nos reference docs (.claude/commands/rnc-*.md) a máquina de estados centralizada, os campos novos, o contrato das duas ações de encerramento e onde tudo aparece na tela, para que próximos trabalhos tenham o contexto correto. Em seguida, com o usuário: aplicar a migração no banco local, rodar a bateria de testes dos três pacotes e validar visualmente o encerramento eficaz, o ineficaz com número da RAC e o cancelamento com justificativa. | 2026-07-21 21:58:05 | 2026-07-21 22:12:11 | 14min |

---

## Resumo

**Tempo total:** 37min (21:35:08 → 22:12:11), dos quais 25min de agente e o restante até o commit.

**Concluído (6 de 6 blocos, na parte que cabe ao agente):**

- Máquina de estados centralizada em `transicao(acao, ctx)`, construída sobre a tabela de permissões e delegando a guarda a `podeExecutar` — com a varredura de coerência de 216 combinações.
- Validação da verificação e do cancelamento, com a condicional do número da RAC definida uma vez e consumida pelos dois lados.
- Três campos de cancelamento no schema e as duas escritas novas de banco, mais o ajuste das duas existentes para receberem o estado de destino do domínio.
- Tela de verificação com as duas seções anteriores em leitura, confirmação de irreversibilidade em etapa própria e a assinatura já existente.
- Modal de cancelamento, os dois botões que estavam desabilitados agora ligados, faixa de encerramento no detalhe e atalho de pendências levando à tela certa.
- Os três reference docs atualizados.

**Pendente, e é com o usuário** (o agente não roda migração nem teste):

1. Aplicar a migração `cancelamento_rnc` — **é o primeiro passo, e destrava o resto**: até ela rodar, o client do Prisma não conhece os três campos novos e quatro arquivos ficam com erro de tipo.
2. Rodar a bateria dos três pacotes.
3. Validar na tela os três desfechos: encerramento eficaz, ineficaz com número da RAC em destaque e cancelamento com justificativa.

> ⚠️ **Os três itens acima continuavam pendentes no momento do commit.** O commit foi
> pedido logo após a implementação, então o código foi versionado **sem** a migração
> aplicada e **sem** a bateria de testes executada — ao contrário do fluxo usual, em que
> o commit vem depois da validação. Se algo falhar na validação, o conserto é um commit
> novo por cima, não uma reescrita destes.

---

## Resumo do que foi implementado

**O quê.** A E7 inteira — as duas únicas saídas do ciclo de vida da RNC e a máquina de
estados que as governa.

- **Domínio.** `transicao(acao, ctx)` passa a ser a fonte única do estado resultante das
  seis transições. A tabela dela guarda só `{ acaoUi, destino }` — **sem estado de
  origem** — e a autorização é delegada a `podeExecutar` na matriz de `estado/acoes.ts`.
  A ação de UI `VERIFICAR` se desdobra em `VERIFICAR_EFICAZ`/`VERIFICAR_INEFICAZ`.
  `schemas/verificacao.ts` valida a seção 3 do FOR 004 (nº da RAC obrigatório no "Não",
  descartado no "Sim") e o cancelamento.
- **Dados.** `Rnc` ganha `canceladoPorId`, `canceladoEm` e `justificativaCancelamento`
  (migração `cancelamento_rnc`). `registrarVerificacao` e `cancelarRnc` entram com guarda
  otimista; as duas escritas de E6 passam a receber `statusDestino` do domínio.
- **Web.** `app/actions/encerramento.ts` com as duas actions, a tela
  `/rnc/[id]/verificacao`, o modal de cancelamento, a faixa de encerramento no detalhe e
  os dois botões que estavam desabilitados desde E5 agora ligados.

**Por quê.** Sem E7 a RNC não fechava: entrava no fluxo e ficava em
`AGUARDANDO_VERIFICACAO` para sempre. E os destinos das transições estavam repetidos como
literais dentro do banco — duas fontes para o mesmo fato, que é o que T7.4 existe para
acabar.

**Como.** Três decisões carregam o resto: (1) `transicao` construída **sobre** a matriz
existente, não ao lado dela, porque duas tabelas divergiriam na primeira mudança;
(2) a justificativa do cancelamento gravada **no documento**, não só na trilha de
auditoria — desvio consciente do modelo do escopo §7, porque justificativa que não é
gravada não é justificativa, e o `LogAuditoria` só chega em T8.1; (3) a confirmação de
irreversibilidade como etapa de UI separada, porque o `ModalAssinatura` é compartilhado
por E4/E6/E7 e um aviso de E7 dentro dele vazaria para a abertura e a tratativa.

**Testes.** A varredura de coerência `transicao × podeExecutar` cobre 216 combinações
(6 status × 3 papéis × 2 `ehResponsavel` × 6 ações), com 17 permitidas e 199 negadas
fixadas em número literal e o esperado derivado do outro lado da regra. Somam-se os casos
de transição proibida por papel, por pessoa e por estado terminal; a condicional do nº da
RAC nos dois sentidos; as escritas de banco com guarda otimista; e as actions com
autorização negada, validação antes da assinatura e ausência de Argon2id no cancelamento.

**Uma armadilha que a auditoria dos testes pegou:** os casos do encerramento esperavam
`statusDestino` como literal, então uma action com ternário local — **sem** chamar
`transicao()` — passaria em todos eles. Seria a segunda fonte do destino reaparecendo
justamente onde moram as três transições novas. O esperado passou a ser derivado da
própria `transicao()`.
