# Tracking de execução — e2-autenticacao-e-assinatura

Tempo gasto em cada etapa. Linguagem meio termo: dá pra alguém de fora acompanhar, mas mantém os termos do trabalho.

**Início:** 2026-07-21 00:37:26 · **Fim da implementação:** 2026-07-21 01:23:57 · **Total:** 46min31s
**Validação e commit:** 2026-07-21 09:40:11 — plano concluído.

| # | Etapa | O que está sendo feito | Início | Fim | Duração |
|---|-------|------------------------|--------|-----|---------|
| 1 | Domínio: regras de sessão, perfil de acesso, bloqueio por tentativas e política de senha, cobertas por testes | Primeiro monta a cobertura de testes das regras puras: quanto tempo a sessão dura sem uso e quando vence; qual perfil entra em cada área e qual é barrado; o bloqueio depois de cinco erros dentro de quinze minutos, incluindo o momento em que ele solta; e os critérios mínimos que uma senha nova precisa cumprir. Só então implementa essas regras, sempre recebendo a data e a hora de fora — nunca lendo o relógio por dentro. | 00:37:26 | 01:12:10 | 34min44s |
| 2 | Domínio: contrato da assinatura eletrônica e validações compartilhadas, cobertos por testes | Cobre por testes o carimbo da assinatura (quem assinou, com que nome e em que instante), o texto padronizado que aparece na tela e a regra de que campo já assinado não se assina de novo. Cobre também as validações compartilhadas entre tela e servidor: entrar no sistema, trocar a senha e confirmar a senha na hora de assinar. Depois implementa o contrato e as validações, sem formatação de data e sem acesso a banco. | 01:12:10 | 01:14:05 | 1min55s |
| 3 | Banco: apoio para testar as ações do servidor | Cria o mock central de acesso a dados que as camadas de cima usam nos testes — usuários, setores, registros e log — já com transação preparada, e o disponibiliza para o restante do monorepo. Nenhuma mudança de schema e nenhuma migração nesta entrega. | 01:14:05 | 01:14:58 | 53s |
| 4 | Web: entrar no sistema, sair e proteção das rotas | Escreve antes os testes das ações do servidor: entra com senha correta, recusa senha errada e usuário inativo com a mesma mensagem genérica, registra o último acesso, bloqueia depois de cinco erros e apaga a sessão ao sair. Depois implementa a verificação da senha, a sessão em cookie assinado que expira em oito horas sem uso e se renova a cada navegação, o bloqueio de rotas para quem não está autenticado, a tela de entrada e a tela de acesso negado. | 01:14:58 | 01:18:40 | 3min42s |
| 5 | Web: área autenticada e ciclo de senha | Cobre por testes a troca de senha — exige a senha atual correta, recusa senha fora da política e desliga a obrigação de troca ao concluir. Depois implementa a área logada com cabeçalho, identificação do usuário e opção de sair; move a página inicial para trás da sessão; e entrega a tela de troca de senha, com o desvio obrigatório de quem ainda usa a senha temporária do primeiro acesso. | 01:18:40 | 01:20:35 | 1min55s |
| 6 | Web: assinatura eletrônica reutilizável | Cobre por testes a confirmação de assinatura: aceita a senha correta e devolve o carimbo, recusa senha errada e sem sessão, aplica o mesmo bloqueio de cinco erros e nunca devolve dado sensível. Depois implementa o modal reutilizável de confirmação de senha — o mesmo que as telas de abertura, tratativa e verificação vão usar — e a exibição padronizada "Assinado eletronicamente por…". | 01:20:35 | 01:21:40 | 1min05s |
| 7 | Atualizar os reference docs e o ambiente | Refletir nos reference docs (.claude/commands/rnc-*.md) as regras de sessão e de perfil, o bloqueio por tentativas, a política de senha, o contrato da assinatura e onde cada coisa aparece na tela, para que próximos trabalhos tenham o contexto correto. Acrescentar a variável de ambiente que controla a segurança do cookie em rede sem HTTPS. | 01:21:40 | 01:23:57 | 2min17s |
| 8 | Validar tudo manualmente | Executar a bateria de testes dos três pacotes e a verificação de tipos, subir o ambiente e validar o caminho feliz (entrar com o administrador, ser levado à troca obrigatória, chegar na área logada e sair) e as bordas que importam: senha errada cinco vezes, sessão vencida, usuário inativo e acesso negado por perfil. Não há migração a aplicar nesta entrega. | — | 2026-07-21 09:40:11 | — |

---

## Resumo

**Tempo total até a entrega: 46min31s** (00:37:26 → 01:23:57, 2026-07-21).
**8 de 8 etapas concluídas.** A etapa 8 (validação manual) foi feita pelo usuário e
fechou em 2026-07-21 09:40:11: as três baterias de teste passaram e o `pnpm typecheck`
ficou limpo nos três pacotes.

Duas correções apareceram só na validação, nenhuma delas de lógica do E2:

- **`@rnc/db` sem `@types/node`** — defeito **pré-existente**, não introduzido por
  esta entrega. `packages/db/src/index.ts` usa `process.env` desde a fundação, mas o
  pacote nunca declarou `@types/node` e o pnpm isola dependências por pacote; o
  typecheck do db quebrava com `TS2580`. Resolvido declarando a dependência.
- **`.next` desatualizado** — o arquivo de tipos gerado pelo Next ainda apontava para
  `app/page.js`, que esta entrega moveu para `app/(app)/page.tsx`. Como o `tsconfig`
  da web inclui `.next/types/**`, o typecheck acusava módulo inexistente. Resolvido
  apagando o cache de build.

O grosso do tempo foi a etapa 1 (34min): ela concentrou a leitura do plano e dos
reference docs, a escrita dos **71 testes** dos nove arquivos e a auditoria que os
conferiu antes de qualquer implementação. A auditoria valeu o tempo — pegou um
teste que nunca poderia passar (comparação de lista de campos com os dois lados
em ordens diferentes) e três asserções que passariam mesmo com a implementação
errada, entre elas a que deveria provar que a senha **nova** é a que vira hash na
troca. Corrigidos antes de escrever a primeira linha de produção.

Da etapa 2 em diante o ritmo foi rápido justamente porque os testes já fixavam o
contrato: implementar virou preencher o que eles descreviam.

**Nenhuma migração foi criada e o `schema.prisma` não foi tocado** — os campos
`senhaHash`, `ativo`, `precisaTrocarSenha` e `ultimoLoginEm` já existiam desde a
fundação e passaram a ser *usados*, não criados.

**Três decisões que valem registro** (todas previstas no plano):

1. A sessão guarda no cookie só *quem* é a pessoa; perfil, setor e situação da
   conta são lidos do banco a cada acesso. Consequência prática: desativar
   alguém tem efeito imediato, e não em até 8 horas.
2. O bloqueio por tentativas usa contas separadas para o login e para a
   assinatura — errar a senha na entrada não trava quem já está trabalhando
   dentro do sistema.
3. O cookie **não** é marcado como "só HTTPS" por padrão, e isso é proposital:
   a rede local ainda pode ser HTTP simples, e marcar essa exigência sem HTTPS
   faria o login parar de funcionar sem nenhuma mensagem de erro. Existe uma
   variável de ambiente para virar a chave quando houver HTTPS interno.

**Registro de auditoria (log de quem fez o quê) não entra aqui** — é entrega da
épica de auditoria, conforme o backlog. Os pontos de inserção já estão marcados
em comentário no código.

---

## Resumo do que foi implementado

Entrega da épica **E2 — Autenticação e assinatura** (T2.1 a T2.5), escopo v1.0
§2, §4, §5.1, §5.11, §6, §8 e §9.

### Por que

Antes desta entrega o sistema subia, tinha banco e tinha um RGQ semeado — mas
**toda rota era pública** e não existia nada que transformasse um `Usuario` em
sessão. Faltava a porta de entrada. Faltava também o contrato de assinatura
eletrônica, que E4, E6 e E7 vão reutilizar em cada envio de formulário: sem ele,
cada tela recriaria a própria confirmação de senha e o texto do carimbo
divergiria entre elas.

### O que foi entregue

**Domínio (`packages/core`)** — regra pura, sem Prisma, sem `next/*`, sem React
e sem I/O. A data/hora é sempre injetada por parâmetro; o core nunca lê o
relógio.

- `tipos.ts` — `UsuarioSessao`, o mesmo tipo que `whereVisibilidade` vai
  consumir em E5.
- `autenticacao/sessao.ts` — duração de 8h, `expiraEm`, `sessaoExpirada`.
- `autenticacao/papeis.ts` — `podeAcessar`, `ehRgq`, `exigirPapel`, com
  **negação por padrão** (lista vazia de permitidos nega).
- `autenticacao/rate-limit.ts` — 5 falhas em 15 minutos, estado imutável de
  timestamps podado na escrita.
- `autenticacao/politica-senha.ts` — mínimo 8 caracteres, ao menos uma letra e
  um dígito, diferente do username; acumula **todas** as violações de uma vez.
- `assinatura/index.ts` — `Carimbo`, `carimboAssinatura`, `textoAssinatura`
  (fonte única do enunciado do escopo §4) e `garantirNaoAssinado`, que impõe a
  imutabilidade do campo já assinado.
- `schemas/autenticacao.ts` — `loginSchema`, `trocaSenhaSchema` e
  `confirmacaoSenhaSchema` em Zod, compartilhados cliente/servidor. `zod` passou
  a ser dependência de `@rnc/core`.

**Dados (`packages/db`)** — apenas o seam de teste: `test/prisma-mock.ts` com
`createPrismaMock()` (`usuario`, `setor`, `rnc`, `logAuditoria` e `$transaction`
pré-configurado), exposto como subpath `@rnc/db/test/prisma-mock`. **O
`schema.prisma` não foi tocado e nenhuma migration foi criada** — `senhaHash`,
`ativo`, `precisaTrocarSenha` e `ultimoLoginEm` já existiam.

**Web (`apps/web`)**

- `lib/sessao-token.ts` — HMAC-SHA256 sobre `crypto.subtle`, funcionando em
  Edge e em Node. Abriga também `NOME_COOKIE_SESSAO` e `opcoesCookieSessao()`,
  porque o middleware precisa dos dois e não pode importar `lib/sessao.ts`, que
  puxa Prisma.
- `lib/sessao.ts` — ciclo do cookie `rnc_sessao` e `exigirSessao` /
  `exigirPapelNaSessao`, carregando o usuário do banco com `select` sem
  `senhaHash`.
- `lib/auth.ts` — Argon2id (`gerarHash`, `verificarSenha`).
- `lib/rate-limit.ts` — `Map` de módulo sobre a regra pura do core, com chaves
  separadas `login:<username>` e `assinatura:<usuarioId>`.
- `lib/assinatura.ts` — `confirmarAssinatura(senha)`, o mecanismo que E4/E6/E7
  reutilizam. O relógio é lido aqui, na borda de I/O.
- `middleware.ts` — proteção de rota e renovação deslizante do cookie.
- `app/actions/autenticacao.ts` — `entrar`, `sair`, `trocarSenha`.
- Telas `(auth)/login`, `(auth)/trocar-senha`, `(app)/layout.tsx` (shell
  autenticado com guarda de senha temporária), `(app)/page.tsx` (a home saiu de
  `app/page.tsx` e foi para trás da sessão) e `acesso-negado/`.
- `components/rnc/modal-assinatura.tsx` e `carimbo-assinatura.tsx`.

**Ambiente** — `SESSION_COOKIE_SECURE` no `.env.example` e no `compose.yml`.

### Como — três decisões que condicionam as próximas épicas

1. **Sessão stateless assinada, banco como fonte de verdade.** O cookie carrega
   apenas `{ sub, iat, exp }`; papel, setor e `ativo` vêm sempre do banco.
   Inativar um usuário ou rebaixar um RGQ (E3) vale no request seguinte, não em
   até 8 horas. Descartadas: papel dentro do token (privilégio revogado
   circulando até o vencimento) e tabela `Sessao` (migration + limpeza sem ganho
   real).
2. **Guarda de papel no servidor, não no middleware.** Como o token não carrega
   papel, o middleware faz só a checagem otimista e `exigirPapelNaSessao` roda
   no layout, página ou action. É o padrão do App Router.
3. **Cookie `secure` configurável, default `false`.** A rede local pode ser HTTP
   simples (§T10.2 em aberto), e com `secure=true` sobre HTTP o navegador
   descarta o cookie silenciosamente — o login para de funcionar sem mensagem de
   erro. Vira `true` quando houver HTTPS interno.

### Testes que cobrem

71 casos escritos **antes** da implementação e auditados antes de qualquer
código de produção:

- `packages/core/test/autenticacao/` — `sessao` (5), `papeis` (8), `rate-limit`
  (8), `politica-senha` (7)
- `packages/core/test/schemas/autenticacao.test.ts` (10)
- `packages/core/test/assinatura/assinatura.test.ts` (6)
- `apps/web/test/sessao-token.test.ts` (7) — os casos de segurança do token:
  payload adulterado, segredo trocado, token vencido, string malformada
- `apps/web/test/autenticacao-actions.test.ts` (14) — inclui a mesma mensagem
  genérica para senha errada / usuário inexistente / usuário inativo, o bloqueio
  na 6ª tentativa sem chamar `verify`, e a ausência de `senhaHash` no retorno
- `apps/web/test/assinatura.test.ts` (6) — inclui a prova de que as chaves de
  bloqueio de login e assinatura não se misturam

Não há ambiente DOM (`environment: 'node'` nos três pacotes), então não há teste
de componente React: a cobertura é da regra pura, do token e das server actions,
que é onde mora o risco.

### Commits

```
866e4c9 test(core): cobrir sessao, papeis, rate limit, senha e assinatura
c9066b3 feat(core): implementar autenticacao, politica de senha e assinatura
dfe649a test(db): adicionar createPrismaMock e expor como subpath
41c8ebe test(web): cobrir token de sessao, actions de login e assinatura
e22ef2d feat(web): entregar login, sessao, protecao de rotas e assinatura
d94daaf chore(config): introduzir SESSION_COOKIE_SECURE e atualizar o lockfile
```
mais o commit de documentação que arquiva este plano e fecha E2 no backlog.
