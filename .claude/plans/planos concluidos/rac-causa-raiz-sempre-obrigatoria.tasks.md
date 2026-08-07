# Tracking de execução — rac-causa-raiz-sempre-obrigatoria

Tempo gasto em cada etapa. Linguagem meio termo: dá pra alguém de fora acompanhar, mas mantém os termos do trabalho.

**Início:** 2026-08-05 10:53:12

| # | Etapa | O que está sendo feito | Início | Fim | Duração |
|---|-------|------------------------|--------|-----|---------|
| 1 | Domínio: causa raiz e ações corretivas passam a ser exigidas em todo RAC | Levanta como a regra atual funciona hoje — a resposta de "a ação imediata foi eficaz?" decide se a causa raiz e o plano corretivo são pedidos. Escreve primeiro os testes da regra nova: exige causa raiz mesmo quando a contenção foi eficaz, exige ao menos uma ação corretiva, preserva o que foi digitado, e as bordas (limite de texto, ação corretiva sem setor). Só então muda a validação compartilhada: some a função que fazia a bifurcação, os dois campos deixam de ser opcionais e param de ser descartados. A única condicional que sobra é a descrição de "pode ocorrer em outros processos". | 10:53:12 | 11:16:09 | 22min57 |
| 2 | Banco: a gravação do tratamento acompanha a regra — sem migração | Ajusta os tipos e a documentação da rotina que grava a conclusão do tratamento: a causa raiz deixa de ser um dado opcional e as ações corretivas passam a ser sempre criadas. Substitui o teste que afirmava o contrário ("contenção eficaz não grava causa raiz") por um que confirma a gravação e a criação de uma linha por ação. Nenhuma coluna muda e **nenhuma migração é gerada** — o campo já era anulável porque só é preenchido no fim do tratamento. | 11:16:09 | 11:16:49 | 40s |
| 3 | Web: a conclusão do tratamento sempre pede causa raiz e plano corretivo | Cobre com testes a action de conclusão no cenário que hoje falha — RAC com contenção eficaz — verificando que a causa raiz e as ações corretivas são exigidas, que a recusa acontece antes de cobrar a senha da assinatura, e que os dados chegam ao banco. Depois ajusta o contrato da action e a tela que a alimenta: o formulário de conclusão deixa de esconder os campos, a tela de detalhe passa a exibir causa raiz e plano corretivo em todo RAC tratado, e os rótulos da análise da contenção param de anunciar um desvio que não existe mais. | 11:16:49 | 11:19:56 | 3min07 |
| 4 | Atualizar escopo, backlog e reference docs | Reescreve no escopo do módulo o trecho que descrevia a bifurcação como a peça central do formulário, registrando por que o texto do formulário em papel estava errado e por que o instrumento exige causa raiz sempre. Corrige o texto dos dois itens do backlog que descreviam a regra antiga (sem mexer em marcas de status) e atualiza os reference docs de domínio, banco e web, para que próximos trabalhos partam do contexto certo. | 11:19:56 | 11:23:25 | 3min29 |
| 5 | Validar tudo manualmente | Executar a bateria de testes e validar na tela: abrir um RAC, registrar a ação imediata marcando a contenção como **eficaz**, e conferir que a etapa seguinte exige a causa raiz e ao menos uma ação corretiva — o caminho que hoje passa direto. Conferir também o detalhe e o PDF do formulário com os campos preenchidos. Não há migração para aplicar. | 11:23:25 | 12:58:12 | 1h34min47 |

---

## Resumo

**Tempo total: 2h05min** — de 10:53:12 a 12:58:12 em 05/08/2026, sendo 30min13 de
implementação (blocos 1 a 4) e 1h34min47 de validação manual pelo usuário (bloco 5).

**Concluídos:** todos os cinco blocos. Nenhum pendente.

Observações sobre os tempos:

- O bloco 1 concentra a maior fatia (22min57) porque nele coube **toda** a escrita
  dos testes, não só a do domínio: o agente de testes cobriu os três pacotes
  (domínio, banco e web) numa passada só, e a auditoria seguinte pediu correção de
  7 pontos — dois deles enfraqueciam a prova da regra (um caso que não conseguia
  falhar e outro que só exercitava metade do que o nome prometia). O ciclo
  escrever → auditar → corrigir → reauditar roda inteiro aqui.
- Os blocos 2 e 3 são curtos porque os testes já estavam prontos e validados: sobrou
  a mudança de código propriamente dita.
- O bloco 2 não tem sinal de teste vermelho, e isso é esperado — a mudança no banco
  é de **tipo e documentação** (a causa raiz deixa de ser opcional na escrita), algo
  que não muda o comportamento em tempo de execução. A prova da regra vive no
  domínio e na web.
- Nenhum teste foi executado e nenhuma migração foi gerada ou aplicada. Como
  conferência estática, rodou-se `pnpm -r typecheck` (verde nos três pacotes) e
  `pnpm lint` (só um erro pré-existente em `apps/web/next-env.d.ts`, arquivo gerado
  e não tocado por este trabalho).
- O bloco 5 fecha no momento do commit: os testes e a conferência na tela são do
  usuário, e o commit só foi pedido depois deles.

---

## Resumo do que foi implementado

### O quê

**Todo RAC passa a determinar a causa raiz (campo 5) e a propor ações corretivas
(campo 6)**, tenha a ação imediata sido eficaz ou não. A resposta do campo 4
continua obrigatória e gravada, mas deixou de bifurcar o formulário.

### Por quê

O texto impresso no FOR 005 — *"Eficaz: verificar Riscos e Oportunidades (campo 7) /
Não Eficaz: verificar Causa Raiz e propor Ações Corretivas (campos 5 e 6)"* — **está
errado**, e a Qualidade corrigiu. Faz sentido pelo próprio instrumento: o RAC atende
à ISO 9001 item 10.2, que é sobre *eliminar a causa* para evitar reincidência, e uma
contenção eficaz estanca o sangramento sem eliminar causa nenhuma.

O bug que isso causava: um RAC com o campo 4 marcado como eficaz **encerrava sem
causa raiz e sem plano de ação corretiva** — e nem havia como registrá-los, porque a
tela escondia os campos e o schema descartava o que fosse digitado.

### Como

O desvio vivia em quatro camadas, todas giradas em torno de `acaoImediataEficaz`:

- **Domínio** (`packages/core/src/schemas/tratamento-rac.ts`) — `exigeCausaRaiz`
  apagada; `criarConclusaoTratamentoSchema` perdeu o 2º parâmetro; `causaRaiz` virou
  `.trim().min(1)` e `acoesCorretivas` virou `.min(1)`; o `superRefine` ficou só com
  a regra do campo 8 (a única condicional que resta na etapa 2) e o `.transform()`
  parou de zerar os campos 5 e 6. O docblock registra o porquê da regra, para que ela
  não seja "corrigida" de volta.
- **Dados** (`packages/db/src/rac.ts`) — `causaRaiz` passou de opcional a `string` em
  `registrarConclusaoTratamentoRac`. **Sem migration:** a coluna segue `String?`
  porque é nula entre a abertura e a conclusão da etapa 2.
- **Web** — a action valida sem olhar a eficácia (que também saiu do recorte
  `RacAutorizacao`); a página de conclusão não passa mais a eficácia ao formulário;
  os campos 5 e 6 são sempre renderizados e enviados; o card do detalhe aparece em
  todo RAC tratado; e os rádios do campo 4 voltaram a ser "Sim"/"Não" simples, com
  uma linha de apoio explicando que a etapa 2 pede causa raiz de qualquer forma.
- **Docs** — `escopo-modulo-rac.md` (§4 diagrama e parágrafo, §7.2, §10, §11), os três
  reference docs e o texto de dois subtasks do backlog (T11.4 e T11.5), que
  descreviam a regra errada.

Efeito de fluxo, sem código novo: como todo RAC concluído passa a ter ações
corretivas, elas entram no sino de pendências dos responsáveis de cada linha.

**Não tocou** máquina de estados, regra de visibilidade, assinatura eletrônica,
numeração nem log de auditoria. O PDF do FOR 005 também não mudou — `lib/for005.ts`
já imprimia a causa raiz incondicionalmente e já listava o plano inteiro; o que mudou
foi o documento passar a sair preenchido.

### Testes que cobrem a mudança

- `packages/core/test/schemas/tratamento-rac.test.ts` — causa raiz vazia e lista de
  corretivas vazia são recusadas mesmo com o campo 4 eficaz; o `trim` normaliza sem
  apagar e as corretivas atravessam intactas (ancorando a morte do `transform`);
  bordas de limite de caracteres e de corretiva sem setor; os três desdobramentos nos
  ramos Sim **e** Não.
- `packages/db/test/rac.test.ts` — a causa raiz é gravada e uma linha `RacAcao`
  `CORRETIVA` é criada por ação, em todo tratamento concluído.
- `apps/web/test/rac-actions.test.ts` — a conclusão de RAC com contenção eficaz grava
  causa raiz e corretivas; sem elas a action recusa **antes** de cobrar a senha da
  assinatura (`verifyMock` não chamado), com a mensagem do campo e não a genérica.

A auditoria de testes (`conferir-testes`) reprovou 7 pontos na primeira rodada — dois
sérios: um caso logicamente incapaz de falhar e outro que prometia testar "Sim/Não"
mas só exercitava o "Sim". Corrigidos e reauditados antes de a implementação começar.
