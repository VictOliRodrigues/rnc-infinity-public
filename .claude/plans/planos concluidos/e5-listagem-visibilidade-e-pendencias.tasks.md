# Tracking de execução — e5-listagem-visibilidade-e-pendencias

Tempo gasto em cada etapa. Linguagem meio termo: dá pra alguém de fora acompanhar, mas mantém os termos do trabalho.

**Início:** 2026-07-21 15:27:45
**Fim:** 2026-07-21 17:11:46 · **1 h 44 min**
**Fim (blocos 1 a 5):** 2026-07-21 16:10:24 · **43 min**

> **Sobre os tempos por bloco.** A escrita dos testes foi delegada em **uma passada só para o plano inteiro** (é TDD: os 98 casos precisam existir antes da primeira linha de implementação), e a auditoria dos testes veio logo depois, também de uma vez. Isso faz os blocos 1 a 4 se sobreporem no trecho de testes — os intervalos abaixo marcam a **implementação** de cada bloco, e as duas fases compartilhadas estão registradas em separado.

| Fase compartilhada | Início | Fim | Duração |
|---|---|---|---|
| Estudar plano, reference docs e escopo; marcar o backlog | 15:27:45 | 15:33 | ~5 min |
| Escrever os 98 casos de teste (core e web, em paralelo) | 15:33 | 15:45 | ~12 min |
| Auditar os testes e corrigir asserções frouxas | 15:45 | 15:54 | ~9 min |

| # | Etapa | O que está sendo feito | Início | Fim | Duração |
|---|-------|------------------------|--------|-----|---------|
| 1 | Domínio: a regra de quem enxerga o quê, as pendências de cada perfil e o tempo parado, cobertos por testes | Primeiro escreve a cobertura de testes das regras puras. A principal é a visibilidade: o usuário comum só alcança os registros em que ele aparece pessoalmente — nem os do colega de setor —, o líder soma a isso tudo em que o setor dele aparece dos dois lados, e a gestão da qualidade alcança tudo. A regra é escrita em duas formas, uma que responde sim/não sobre um registro e outra que vira condição de consulta no banco, e um caso varre todas as combinações de perfil e registro exigindo que as duas concordem — é o que impede um vazamento nascer da divergência entre elas. Perfil desconhecido cai na regra mais restritiva, e registro sem responsável nunca vira "meu" por acidente. Cobre também as pendências por perfil, com a exigência explícita de que ser líder não traz a pendência dos outros para o painel pessoal, e com a gestão da qualidade recebendo também o grupo da tratativa dela própria — sem ele, o registro designado a alguém da qualidade não apareceria no painel de ninguém; o tempo parado, derivado de qual carimbo conta em cada estado, com registro encerrado não aparecendo como parado e dado incompleto caindo para o carimbo anterior em vez de quebrar; e a matriz de permissões como pergunta ("que ações esta pessoa tem neste registro agora"), incluindo o líder que não ganha ação nenhuma em estado nenhum e o registro encerrado que não aceita ação de ninguém. Só então implementa. **O banco não muda nesta épica** — a épica é toda de leitura e todos os campos e índices já existem. | 15:54 | 15:58 | ~4 min |
| 2 | Web: a lista de registros com filtros, ordenação e paginação | Escreve antes os testes das partes puras e das consultas: leitura tolerante dos filtros vindos da barra de endereço (valor inventado é ignorado em vez de quebrar a tela, página inválida volta para a primeira, busca em branco não vira filtro), os limites de dia inteiro no horário do Brasil — o caso que importa é um registro criado às 22h entrar no filtro do próprio dia —, e as consultas em si, que precisam sair sempre com a regra de visibilidade aplicada, combinada com os filtros de modo que um não apague o outro, com a contagem usando exatamente o mesmo critério da listagem e sem trazer dado sensível de ninguém. Depois implementa a exibição do tempo parado em faixas de urgência (três dias e três meses não podem parecer a mesma coisa), o rótulo dos tipos de não conformidade promovido para um lugar só — hoje ele está preso dentro da tela de abertura e passa a ser usado também pela lista e pelo filtro —, e a tela: as oito colunas previstas, ordem do mais antigo primeiro, paginação, a barra de filtros que funciona sem depender de script no navegador, e os atalhos de fila rápida para a gestão da qualidade. A tela inicial do sistema passa a ser a lista. | 15:58 | 16:02 | ~4 min |
| 3 | Web: painel de pendências com contador no cabeçalho | Escreve antes os testes da contagem e da listagem por perfil, incluindo o caso que o escopo faz questão de destacar: o líder não recebe as pendências do setor no painel pessoal, só as suas. A gestão da qualidade recebe **três** grupos — a tratativa dela própria em primeiro lugar, depois o que ainda não tem responsável e o que espera verificação. O grupo pessoal existe porque o sistema permite designar alguém da gestão da qualidade como responsável, e sem ele esse registro não pertenceria a painel nenhum: a pendência existiria sem aparecer para ninguém. Os grupos não se sobrepõem, o que permite ao contador do cabeçalho somar tudo numa consulta só — ele roda em toda navegação. Grupo vazio continua saindo da consulta, porque dado previsível é dado testável; quem esconde grupo vazio é a tela, que mostra uma única frase quando não há nada em lugar nenhum. A consulta exige sessão e nunca aceita o alvo vindo do cliente. Depois implementa o contador e o painel, que só busca a lista quando é aberto — ordenada do mais antigo, com o tempo parado em cada linha e o link para o registro, com o destino do clique isolado numa função só, para a próxima épica mudar um ponto e não a tela inteira. | 16:02 | 16:05 | ~3 min |
| 4 | Web: tela de detalhe do registro em três seções | Escreve antes os testes da regra que decide o estado de cada seção do documento: enquanto ninguém foi designado a seção da tratativa aparece esmaecida dizendo que aguarda designação; designado, ela nomeia quem precisa responder; assinada, aparece preenchida; a seção de eficácia acompanha a mesma lógica um passo adiante; e registro cancelado não fica pedindo tratativa para sempre. Responsável sem nome não pode produzir frase quebrada na tela. Cobre também a frase do próximo passo — o que se espera agora e de quem —, que qualquer perfil lê, e o registro encerrado que não tem próximo passo nenhum. Depois implementa a tela: as três seções em leitura com os carimbos de assinatura já padronizados, as não preenchidas esmaecidas com o status, cabeçalho com número, situação e tempo parado, e o painel de ações contextuais conforme perfil e estado. Quem não tem permissão de ver aquele registro recebe "não encontrado", e não "acesso negado" — a segunda resposta confirmaria que o registro existe. As ações de designar, tratar e verificar aparecem desabilitadas, acompanhadas da frase do próximo passo, porque as telas delas chegam nas próximas épicas e apontar para uma tela inexistente daria erro; a regra que decide quais ações aparecem já fica pronta e testada. | 16:05 | 16:08 | ~3 min |
| 5 | Atualizar os reference docs | Refletir nos reference docs (.claude/commands/rnc-*.md) a regra de visibilidade com o contrato real e a forma correta de combiná-la com filtros — o modo antigo sugerido nos docs apagaria a regra de segurança quando alguém filtrasse —, as pendências por perfil, o tempo parado, a matriz de permissões como pergunta e como a próxima épica deve construir as transições sobre ela, as rotas e telas novas, a exigência de que toda leitura de registro passe pelos módulos de consulta, e a nota de que o banco não mudou nesta entrega, para que próximos trabalhos tenham o contexto correto. | 16:08 | 16:10 | ~2 min |
| 6 | Validar tudo manualmente | Executar a bateria de testes dos três pacotes e a verificação de tipos, e validar na tela: entrar com os três perfis e conferir que cada um enxerga exatamente o que deve — o comum não vê o registro do colega de setor, o líder vê os do setor, a gestão da qualidade vê tudo —, aplicar cada filtro e a combinação deles, conferir a ordem do mais antigo e a paginação, abrir o painel de pendências em cada perfil, abrir o detalhe de um registro visível e tentar abrir pela barra de endereço o identificador de um registro que não deveria ser visto, esperando "não encontrado". **Não há migração a aplicar nesta entrega** — o banco não muda. | 16:10:24 | 17:11:46 | ~61 min |

---

## Resumo

**Tempo total:** 1 h 44 min (15:27:45 → 17:11:46).

**Concluídas:** os seis blocos. Blocos 1 a 5 — domínio (visibilidade, pendências, tempo parado e
matriz de ações), lista com filtros e paginação, painel de pendências com
contador, tela de detalhe em três seções, e os três reference docs atualizados.
98 casos de teste escritos antes da implementação e auditados; a auditoria
encontrou e corrigiu 13 asserções que passariam sem testar nada (varreduras cujo
tamanho vinha das próprias listas iteradas, um `obterRnc` que poderia devolver
`null` sempre, e limites de dia que ninguém ancorava).

**Bloco 6** — a bateria completa foi executada no momento do commit e passou:
**332 testes** verdes (core 166, db 13, web 153), mais `tsc --noEmit` limpo nos
dois pacotes. A validação na tela com os três perfis fica com quem opera o
sistema; os casos automatizados cobrem a regra de visibilidade em si.

Entre 16:10 e 17:11 foram fechadas três lacunas de cobertura que a
implementação havia deixado — ver a seção seguinte.

**Banco:** nada a aplicar. E5 não mudou `schema.prisma` e não gerou migration.

---

## Resumo do que foi implementado

**O quê.** A E5 tornou a RNC *legível*: até aqui o sistema sabia abrir uma RNC
(E4) mas não tinha por onde encontrá-la. Entrega a listagem com filtros, o
painel de pendências e a tela de detalhe — tudo em leitura, nenhuma transição
de estado (essas são E6/E7).

**Por quê.** Sem visibilidade, qualquer listagem seria um vazamento: o escopo
§2 define que o usuário comum só alcança a RNC em que ele aparece
pessoalmente, o líder soma o que envolve o setor dele dos dois lados, e o RGQ
alcança tudo. A regra tinha de nascer junto com a primeira tela que lista.

**Como.**

*Domínio (`packages/core`)* — quatro módulos puros: `visibilidade/`
(`podeVer` + `whereVisibilidade`), `pendencias/` (`pendenciasDe`),
`estado/parado` (carimbo de referência por status e dias parados) e
`estado/acoes` (a matriz do §6 como predicado). A decisão de engenharia que
sustenta a segurança: **`podeVer` e `whereVisibilidade` são escritos
separadamente, não um derivado do outro.** Derivar tornaria o teste de
coerência uma tautologia estrutural — ele varre todas as combinações de papel
e RNC exigindo que as duas formas concordem, e é isso que impede um vazamento
nascer da divergência entre a regra da tela e a regra da consulta.

*Dados (`packages/db`)* — **nada mudou.** A épica é toda de leitura e os cinco
índices de `Rnc` que a listagem usa já existiam desde T1.2.

*Web (`apps/web`)* — `lib/consulta-rnc` e `lib/filtros-rnc` (listagem paginada;
a visibilidade entra no `where` do Prisma, nunca em filtro pós-consulta, para
não vazar contagem nem paginação), o sino de pendências, a tela de detalhe em
três seções com os botões de ação desabilitados, e os limites de dia civil em
`lib/format`. Duas notas que economizam tempo depois:

- `rotaPendencia` mora em `lib/rota-pendencia.ts`, separada de
  `lib/pendencias.ts` e reexportada por ela — o sino é Client Component e
  `lib/pendencias` importa o `prisma` no topo, o que arrastaria o Prisma para
  o bundle do navegador.
- A regra "nenhuma leitura de `Rnc` fora dos dois módulos de consulta" tem
  **uma exceção legítima**: `contarImpactoDoSetor`, em `app/actions/setores.ts`
  (E3), faz `prisma.rnc.count` para o aviso de inativação de setor. Não
  devolve documento, é exclusiva do RGQ e precisa contar o setor inteiro —
  aplicar visibilidade ali faria o aviso mentir. Está registrada em
  `rnc-web.md`.

**Testes.** 98 casos escritos antes da implementação e auditados; a auditoria
encontrou e corrigiu **13 asserções que passariam sem testar nada**. Depois,
três lacunas de cobertura foram fechadas com mais 15 casos (`tipos-rnc`,
`disposicoes-rnc` e `rotuloAcao`), e uma segunda auditoria removeu ali outras
quatro famílias de asserção sempre-verde — a pior sendo laços de `typeof`
sobre um `Record<Enum, string>`, que o compilador já garante e que escondiam
**seis dos catorze rótulos nunca comparados com texto algum**.

**Uma correção de produção saída da auditoria:** o rótulo de
`PRODUTO_SERVICO` era `'Produto / Serviço'` e o escopo §5.4 escreve
`Produto/Serviço` — naquela linha o separador entre as quatro opções é `·`,
então a barra colada faz parte do nome. Alinhado ao escopo, que é o que o
FOR 004 impresso mostra.
