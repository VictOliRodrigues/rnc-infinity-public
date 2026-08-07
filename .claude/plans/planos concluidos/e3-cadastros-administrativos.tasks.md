# Tracking de execução — e3-cadastros-administrativos

Tempo gasto em cada etapa. Linguagem meio termo: dá pra alguém de fora acompanhar, mas mantém os termos do trabalho.

**Início:** 2026-07-21 10:06:51

| # | Etapa | O que está sendo feito | Início | Fim | Duração |
|---|-------|------------------------|--------|-----|---------|
| 1 | Domínio: regras de integridade dos cadastros, senha temporária e validações compartilhadas, cobertas por testes | Primeiro escreve a cobertura de testes das regras puras: quais situações de um registro contam como "em aberto" e quais já estão encerradas; o bloqueio de tirar o último administrador do ar, tanto por desativação quanto por rebaixamento de perfil, incluindo os casos em que a mudança é inofensiva e precisa passar; quais condições fazem um setor pedir aviso antes de ser desativado; e a senha temporária, que precisa sempre atender à política mínima para o primeiro acesso funcionar. Cobre também as validações compartilhadas entre tela e servidor para setor e usuário — nome, identificador de acesso normalizado, perfil e setor obrigatórios. Só então implementa as regras, sem banco, sem tela e recebendo o sorteio de fora — nunca gerando aleatoriedade por dentro. | 2026-07-21 10:06:51 | 2026-07-21 10:32:10 | 25min |
| 2 | Web: gestão de setores com aviso antes de desativar | Escreve antes os testes das ações do servidor: cria setor com o nome já normalizado, recusa quem não é da Gestão da Qualidade, recusa nome repetido mesmo escrito com outra caixa, renomeia, e — o caso central — devolve o aviso com a contagem de pessoas e registros afetados sem gravar nada, gravando só quando a confirmação chega junto. Depois implementa a action com autorização e validação, a tela de listagem com a situação de cada setor, o fluxo de criar e renomear e o modal de confirmação que mostra o impacto antes de desativar. Acrescenta a navegação administrativa no cabeçalho, visível apenas para a Gestão da Qualidade. | 2026-07-21 10:32:10 | 2026-07-21 10:35:05 | 3min |
| 3 | Web: gestão de usuários, perfil, setor e reset de senha | Escreve antes os testes: cria usuário com senha temporária e troca obrigatória no primeiro acesso, provando que a senha entregue é a mesma que foi guardada de forma cifrada e que ela passa na política; recusa identificador repetido; edita nome, setor e perfil; bloqueia desativar ou rebaixar o último administrador; e o reset, que devolve uma senha nova uma única vez e nunca expõe o dado cifrado. Depois implementa a action com autorização, a tela de listagem, o formulário de criar e editar — com o identificador de acesso somente leitura na edição — e a exibição única da senha temporária para ser entregue à pessoa. Os campos de seleção passam a esconder setores desativados, mantendo o setor atual de quem está sendo editado. | 2026-07-21 10:35:05 | 2026-07-21 10:40:26 | 5min |
| 4 | Atualizar os reference docs | Refletir nos reference docs (.claude/commands/rnc-*.md) as regras novas — bloqueio do último administrador, aviso antes de desativar setor, senha temporária e seleções sem inativos —, os contratos das novas ações do servidor e onde tudo aparece na tela, para que próximos trabalhos tenham o contexto correto. Inclui corrigir um ponto em que o reference doc dizia "bloquear" onde o escopo pede "avisar". | 2026-07-21 10:40:26 | 2026-07-21 10:43:13 | 3min |
| 5 | Validar tudo manualmente | Executar a bateria de testes dos três pacotes e a verificação de tipos, subir o ambiente e validar o caminho feliz — criar setor, criar usuário, entregar a senha temporária, entrar com ela e ser levado à troca obrigatória — e as bordas que importam: tentar desativar o último administrador, tentar rebaixá-lo, desativar um setor com gente dentro e confirmar o aviso, e conferir que quem não é da Gestão da Qualidade não alcança as telas administrativas. **Não há migração a aplicar nesta entrega** — o banco não muda. | 2026-07-21 10:43:13 | 2026-07-21 10:50:01 | 7min |

---

## Resumo

**Tempo total:** 43 minutos (10:06:51 → 10:50:01, em 21/07/2026) — 36 minutos de
execução (etapas 1 a 4) e 7 minutos de validação manual (etapa 5).

**Concluídas:** todas as 5 etapas. Nenhuma pendência.

- **1 · Domínio** (25min) — 29 casos de teste escritos antes da implementação, depois
  quatro módulos novos em `packages/core`: partição de status, integridade dos cadastros,
  senha temporária e validações compartilhadas. `packages/db` **não mudou** e não há
  migração nesta entrega.
- **2 · Setores** (3min) — action com autorização, aviso recontado no servidor antes de
  desativar, tela de listagem, criação, renomeação e confirmação de impacto. Navegação
  administrativa no cabeçalho, só para a Gestão da Qualidade.
- **3 · Usuários** (5min) — action com autorização, criação com senha temporária de
  entrega única, edição com identificador de acesso somente leitura, reset de senha e
  bloqueio duro do último administrador nos dois caminhos.
- **4 · Reference docs** (3min) — os três `.claude/commands/rnc-*.md` atualizados,
  incluindo a correção de "bloquear" para "avisar" na inativação de setor.

- **5 · Validação manual** (7min) — bateria de testes e verificação de tipos rodadas pelo
  desenvolvedor, e o caminho feliz conferido na tela. Nenhum teste e nenhuma migração
  foram executados pelo agente, por definição do fluxo. **Não havia migração a aplicar
  nesta entrega.**

### Observações levantadas durante a execução

- A auditoria dos testes apontou seis fragilidades reais (recusa aceitando `Error`
  genérico em vez do erro de autorização, `rejects.toThrow()` sem tipo, ausência de
  asserção sobre a recontagem no servidor, hash não verificado no caso de perfil sem
  permissão, vacuidade possível no teste do identificador imutável e um atalho de
  identidade no caso de borda do último administrador). **Todas foram corrigidas antes
  de a implementação começar.**
- Fica registrado como dívida, fora do escopo deste plano: não há caso de teste para
  nome de setor duplicado na **renomeação** (só na criação). A implementação já trata,
  com `NOT: { id }` para o próprio setor, mas o comportamento não está coberto.
- O client do Prisma em `node_modules` ainda é o stub anterior ao `prisma generate`
  (`PrismaClient: any`), então as leituras deste plano não têm tipagem real. Quando o
  client for gerado, vale conferir a compatibilidade entre o enum `Papel` do Prisma
  (união de literais) e o enum de `@rnc/core` — é uma condição pré-existente de E2
  (`lib/sessao.ts` faz a mesma atribuição), não introduzida aqui.

---

## Resumo do que foi implementado

### O problema

Havia um RGQ semeado e **nenhuma tela para administrar coisa alguma**: não dava para criar
um segundo usuário, criar um setor, trocar o perfil de ninguém nem resetar uma senha. E,
pior, nada impedia que o único RGQ se inativasse — fechando a administração do sistema
sem saída, já que o escopo §2 não prevê autocadastro nem "esqueci minha senha". As rotas
`/setores` e `/usuarios` estavam previstas no reference doc e não existiam no disco.

### O que foi entregue

**Domínio — `packages/core`** (4 módulos novos, tudo função pura)

- `estado/status.ts` — partição dos `StatusRnc` em `STATUS_EM_ABERTO` / `STATUS_ENCERRADOS`.
  A classificação é um `Record<StatusRnc, …>` **exaustivo**: um status novo sem
  classificação quebra a compilação, em vez de cair silenciosamente do lado errado e
  falsear a contagem do aviso de setor. É onde `transicao()` (E7 · T7.4) vai nascer.
- `cadastros/integridade.ts` — `deixaSemRgqAtivo`, `garantirRgqAtivoRemanescente`,
  `impedimentosInativacaoSetor`, `ErroIntegridade`. `totalRgqAtivos` **inclui o alvo**;
  o contrato está no JSDoc porque é um off-by-one que só apareceria em produção.
- `cadastros/senha-temporaria.ts` — 12 caracteres, sorteio **injetado** (o core não lê
  `Math.random`, mesma convenção do relógio), letra e dígito garantidos **por construção**
  e sem caracteres ambíguos (`0/O`, `1/l/I`), porque a senha é ditada ou anotada em papel.
- `schemas/cadastros.ts` — sete schemas Zod compartilhados cliente/servidor.

**Web — `apps/web`** (rotas `/setores` e `/usuarios`, exclusivas do RGQ)

- `app/actions/setores.ts` e `app/actions/usuarios.ts` — sete server actions, todas com a
  mesma espinha: `exigirSessao()` → `exigirPapelNaSessao(RGQ)` → Zod → invariante →
  Prisma → `revalidatePath`. A guarda de papel vem **antes** de qualquer Argon2id.
- `lib/cadastros.ts` (`rotuloPapel`, `PAPEIS_SELECIONAVEIS`, `opcoesSetor`) e
  `lib/senha-temporaria.ts` (borda de I/O que injeta `randomInt` de `node:crypto`).
- Páginas e componentes client: listagem, modais de criar/renomear, diálogo de
  confirmação com o aviso de impacto, formulário de usuário e exibição única da senha
  temporária. Navegação administrativa no cabeçalho só para o RGQ.

**Dados — `packages/db`: nada.** Nenhum campo, nenhum enum, **nenhuma migration**. Tudo o
que E3 escreve já existia desde T1.2 e passou a ser *escrito*, não criado.

### As três regras novas, e por que cada dureza é essa

| Regra | Dureza | Fonte |
|---|---|---|
| Último RGQ ativo | **Bloqueio duro**, nos dois caminhos (inativar e rebaixar) | §2: "é bloqueado com mensagem explícita". Não há confirmação que valha derrubar o acesso administrativo do sistema inteiro |
| Inativação de setor com vínculo | **Aviso + confirmação**, recontada no servidor | §5.10: "não pode ser inativado *sem aviso*". O reference doc `rnc-db.md` dizia "bloquear" — foi corrigido |
| Inativos nas seleções | Somem, **exceto** o setor atual de quem está sendo editado | T3.3. Sem a exceção o `Select` abriria vazio e o RGQ trocaria o setor de alguém sem querer |

Duas decisões que ficaram fixadas no contrato, não só na UI: **`username` é imutável**
(está fora do `usuarioEditarSchema`, e o `strip` do Zod o descarta mesmo em chamada
direta) porque ele aparece no carimbo de assinatura §4, que é derivado na renderização —
renomear reescreveria assinaturas já dadas. E a **confirmação da inativação de setor é
revalidada no servidor**: a action reconta sempre, inclusive quando `confirmado` já vem
junto, porque confiar num aviso exibido no cliente não protege chamada direta nem dado
que mudou entre o aviso e o clique.

### Cobertura

**57 casos** escritos antes da implementação — 29 em `packages/core` (status, integridade,
senha temporária, schemas) e 28 em `apps/web` (helpers, actions de setor, actions de
usuário). Os testes de action usam o `createPrismaMock()` central e abrem a sessão pela
própria `entrar`, então o cookie é um token realmente assinado e `lerSessao()` o valida
como em produção. **Novidade em relação a E2:** `next/cache` também é mockado, porque toda
action de escrita chama `revalidatePath`.

Duas asserções valem mais que o caminho feliz: o hash é chamado com **exatamente** a senha
temporária devolvida (com o mock retornando valor fixo, uma implementação que hasheasse
outra string passaria — e a senha entregue não abriria a conta), e essa senha passa no
`validarPolitica` **de verdade** do core, senão o primeiro login recusaria o que o RGQ
acabou de entregar.

### O que ficou marcado para depois

`LogAuditoria` é **T8.1**: escopo §9 lista "alteração de usuário e de setor" entre as ações
registradas, mas nenhuma linha de log é escrita aqui — cada caminho de sucesso tem o ponto
de inserção marcado em comentário, mesmo precedente do `login` em E2.

### Commits

| Commit | Escopo |
|---|---|
| `test(core)` | 29 casos de status, integridade, senha temporária e schemas |
| `feat(core)` | Os 4 módulos do domínio + barrel e subpath exports |
| `test(web)` | 28 casos de helpers e das actions de setor e usuário |
| `feat(web)` | Actions, telas, helpers de `lib/` e navegação do layout |
| `docs` | Reference docs, backlog fechado e este arquivo arquivado |
