---
description: Referência da web do Sistema de RNC (apps/web). Next.js App Router, server actions, auth por cookie + Argon2id, assinatura eletrônica, telas do FOR 004 e convenções de UI. Fonte de verdade para planejamento.
---

# RNC Web — `apps/web`

Monolito Next.js (App Router): UI + server actions + auth. Sem camada REST. Reutiliza `@rnc/core` (regras/Zod) e `@rnc/db` (dados).

## Stack e estrutura

- Next.js App Router (RSC por padrão), React + Tailwind + shadcn/ui, ícones Lucide. Sessão cookie `httpOnly` + Argon2id. Testes Vitest em `apps/web/test/`. pt-BR, fuso `America/Sao_Paulo`, datas `dd/mm/aaaa`.

```
apps/web/
  middleware.ts          proteção de rota + renovação deslizante do cookie (Edge)
  app/
    (auth)/login/        page.tsx + form-login.tsx
    (auth)/trocar-senha/ page.tsx + form-troca-senha.tsx
    (app)/layout.tsx     shell autenticado (sessão + guarda de senha temporária)
                         + link "RNC" e sino de pendências com contador (E5)
    (app)/page.tsx       redirect('/rnc') — a lista é a tela inicial (E5)
    (app)/rnc/page.tsx   a lista, com filtros e paginação (E5 · T5.2)
    (app)/rnc/filtros.tsx  barra de filtros — <form method="get">, sem JS (E5)
    (app)/rnc/[id]/      page.tsx + secoes.tsx — o detalhe (E5 · T5.4)
                         acoes.tsx — painel de ações + modal de designação (E6)
                         tratativa/ page.tsx + form-tratativa.tsx (E6 · §5.6)
                         verificacao/ page.tsx + form-verificacao.tsx (E7 · §5.7)
                         cancelamento.tsx — ModalCancelamento (E7 · T7.3)
                         historico.tsx — linha do tempo do documento (E8 · T8.2)
                         correcao/ page.tsx + form-correcao.tsx (E8 · T8.3)
                         pdf/ route.ts + documento.tsx — o FOR 004 (E9)
                         racs-originados.tsx — RAC gerados (§8) — E11 · T11.1
    (app)/rnc/abertura/  page.tsx + form-abertura.tsx  (E4)
    (app)/rac/           page.tsx + filtros-rac.tsx  (lista — Plano 2)
                         abertura/ page.tsx + form-abertura-rac.tsx (§7.1)
                         [id]/ page.tsx + secoes-rac.tsx + acoes-rac.tsx (detalhe)
                         [id]/tratamento/ page.tsx + form-acao-imediata.tsx (etapa 1)
                         [id]/conclusao/  page.tsx + form-conclusao.tsx (etapa 2)
    (app)/usuarios/      page.tsx + tabela-usuarios.tsx + form-usuario.tsx
    (app)/setores/       page.tsx + tabela-setores.tsx
    acesso-negado/       tela de permissão insuficiente
    robots.ts · not-found.tsx · global-error.tsx  robôs + telas de erro (T10.5 · E-4)
    actions/             server actions por domínio
                         autenticacao.ts, setores.ts, usuarios.ts, rnc.ts,
                         pendencias.ts (E5), tratativa.ts (E6),
                         encerramento.ts (E7), correcao.ts (E8 · T8.3),
                         rac.ts (abrirRac — Plano 2) e tratamento-rac.ts
                         (registrarAcaoImediataRac, concluirTratamentoRac)
  components/ui/         primitivos shadcn
  components/<dominio>/  ModalAssinatura, CarimboAssinatura, BadgeStatus,
                         ParadoHa, SinoPendencias
  lib/                   sessao-token.ts (HMAC edge-safe + config do cookie)
                         sessao.ts (cookie + usuário do banco)
                         auth.ts (Argon2id), rate-limit.ts, assinatura.ts, format.ts
                         csp.ts (CSP pura + gates CSP_ENFORCE/CSP_UPGRADE_INSECURE)
                         config-server-actions.ts (serverActions) — T10.5 · Fase E
                         cadastros.ts (rótulo de papel, opções de setor)
                         senha-temporaria.ts (injeta randomInt no core)
                         status-rnc.ts · tipos-rnc.ts · disposicoes-rnc.ts (rótulos)
                         parado.ts (faixas de urgência) — E5
                         filtros-rnc.ts · consulta-rnc.ts · pendencias.ts
                         rota-pendencia.ts · detalhe-rnc.ts — E5
                         designacao.ts (candidatos do modal) — E6
                         auditoria.ts (IP da requisição + carimbo do log) — E8
                         consulta-auditoria.ts (leitura do log, com
                         visibilidade no where) · historico-rnc.ts (puro) — E8
                         for004.ts (montagem do documento, puro) — E9
                         consulta-rac.ts (listarRacsDoRnc — RAC originados,
                         SEM visibilidade de RAC — E11 · T11.1;
                         + obterRac/listarRacs COM whereVisibilidadeRac — Plano 2)
                         filtros-rac.ts · status-rac.ts · forma-deteccao-rac.ts
                         pendencias-rac.ts (+ rota-pendencia-rac.ts) ·
                         candidatos-rac.ts — E11 · T11.2–T11.5 (Plano 2)
  test/
```

## Server action — espinha obrigatória

1. `'use server'`
2. **Autenticar** (sessão do cookie; sem sessão → erro/redirect)
3. **Autorizar** — papel + estado da matriz (seção 6) via **`transicao(acao, ctx)`** de `@rnc/core`, que numa chamada só autoriza (delegando a `podeExecutar`) **e devolve o `statusDestino`**; lança `ErroTransicao` em combinação inválida, que a action converte em `ErroAutorizacao`. Páginas que só decidem se renderizam usam `podeExecutar` direto — não gravam, então não precisam do destino. Revalidar sempre no servidor
4. **Validar** — `schema.parse(input)` com o Zod compartilhado
5. **Executar** — domínio + `@rnc/db`, em `$transaction` quando grava estado + log
6. **Auditar** — `carimboAuditoria(usuarioId, acao, detalhe)` (`lib/auditoria.ts`)
   montado **na action**, que é quem conhece a sessão e o request; a escrita é de
   `@rnc/db`, **dentro da transação da escrita que a originou**. **Falha esperada
   não audita**: senha recusada, estado mudado, validação Zod e recusa por
   visibilidade não geram linha — o log conta o que aconteceu, não o que foi
   tentado
7. **Revalidar** — `revalidatePath('/rnc')` e `/rnc/[id]`
8. **Retornar** — nada de `senhaHash`; nada fora da visibilidade

> Visibilidade é aplicada no `where` (via `whereVisibilidade` de `@rnc/core`), nunca filtrada no cliente — e composta com **`AND`**, nunca por espalhamento (ver `rnc-core.md`). Em `apps/web`, **toda** leitura de conteúdo de `Rnc` passa por `lib/consulta-rnc.ts` ou `lib/pendencias.ts`, e **toda leitura de `prisma.logAuditoria` passa por `lib/consulta-auditoria.ts`** (E8 · T8.2); nenhuma página chama os delegates direto. É o que torna "sem exceção" verificável por busca (`grep prisma.rnc`, `grep prisma.logAuditoria`).
>
> No log a regra entra por **filtro de relação**: `where: { rnc: { is: { AND: [whereVisibilidade(sessao), { id: rncId }] } } }`. O `is` faz um trabalho a mais que o `AND` da RNC: como ele exige **relação presente**, linhas com `rncId: null` (login, criação de usuário, renomeação de setor) nunca aparecem no histórico de RNC nenhuma. Sem isso, o detalhe de uma RNC mostraria os logins do sistema inteiro.
>
> **A única exceção é `contarImpactoDoSetor` em `app/actions/setores.ts` (E3)**: um `count` agregado de RNC em aberto do setor, para o aviso de inativação (§5.10). Ele não devolve documento nenhum — só um número —, é exclusivo do RGQ (que enxerga tudo de qualquer forma) e precisa contar o setor inteiro, não o recorte de quem pergunta. Aplicar visibilidade ali faria o aviso mentir. Qualquer `prisma.rnc` **novo** que devolva linha é bug.

## Sessão e proteção de rotas (E2)

- Cookie de sessão `httpOnly`, `sameSite: lax`, `path: /`, `maxAge` 8h. **Nome e `secure` derivam do modo seguro (`ehCookieSeguro()`), não são fixos** (endurecimento para exposição pública):
  - **`secure` com fail-safe de produção:** `SESSION_COOKIE_SECURE === 'true'` **ou** `NODE_ENV === 'production'`. Na internet, a ausência da variável NÃO pode significar cookie sem `Secure`; em produção ele liga sozinho. No perfil dev/LAN HTTP (T10.2), sem produção e sem a variável, continua `false` — a ordem de virada permanece HTTPS no proxy primeiro, variável depois (sobre HTTP o `Secure` descarta o cookie **em silêncio** e quebra o login).
  - **Nome `nomeCookieSessao()`:** `__Host-rnc_sessao` no modo seguro, `rnc_sessao` no inseguro. O prefixo `__Host-` é trava do navegador (exige `Secure` + `Path=/` + sem `Domain`). `NOME_COOKIE_SESSAO` é só o nome-base; **quem grava/lê/apaga o cookie (login, `lerSessao`, logout, middleware) usa `nomeCookieSessao()`**, nunca a constante, senão o nome divergiria entre escrita e leitura em produção.
- Token assinado com **HMAC-SHA256** (`SESSION_SECRET`, **mínimo 32 caracteres** — piso subiu de 16 na exposição pública) carregando **apenas** `{ sub, iat, exp }`. Papel, setor, `ativo` e `precisaTrocarSenha` **sempre** vêm do banco em `lerSessao()`/`exigirSessao()` — inativar ou rebaixar usuário (E3) vale no request seguinte, não em até 8h.
- **Renovação deslizante no middleware** (Server Component não grava cookie no App Router): cada navegação reemite o cookie com `exp = agora + 8h`, **preservando o `iat` de ORIGEM** (só empurra o `exp`). A preservação do `iat` é o que faz o **teto absoluto** valer de verdade.
- **Revogação de sessão (Fase B), em `lerSessao()`, além da inatividade que permanece:**
  - **Troca de senha:** `Usuario.senhaAlteradaEm` (`DateTime?`). Token com `iat < senhaAlteradaEm` foi emitido com a senha antiga → `null`. `trocarSenha` grava o carimbo E **reemite** a sessão de quem trocou (token novo com `iat >= senhaAlteradaEm` sobrevive; os demais caem) — sem isso o próprio usuário seria deslogado e o middleware o levaria a um laço com `/login`.
  - **Teto absoluto (`TETO_ABSOLUTO_SESSAO_MS`, 24h):** sessão com `iat` de origem além do teto é recusada mesmo com `exp` fresco. Pura função do token + relógio (não precisa do banco). Ver "Limitação conhecida" abaixo.
- **Limitação conhecida (loop de redirect):** o middleware só confere assinatura/expiração (Edge, sem banco), então uma sessão com assinatura válida que o `lerSessao()` recusa (usuário inativado — já existia —, sessão revogada por troca em outro dispositivo, ou teto absoluto) leva o layout a `redirect('/login')` e o middleware a devolver ao `/` (laço) até o token expirar. O caso primário (troca da própria senha) é coberto pela reemissão. Fechar os demais (teto/revogação cross-device) exige o middleware enforçar o teto ou um redirect de logout que limpe o cookie — **fica para o 2º ciclo**.
- `lib/sessao-token.ts` usa **Web Crypto** (`crypto.subtle`), não `node:crypto`: o middleware roda no Edge. É também onde moram `NOME_COOKIE_SESSAO`, `ehCookieSeguro()`, `nomeCookieSessao()` e `opcoesCookieSessao()` — o middleware precisa deles e **não pode importar `lib/sessao.ts`**, que carrega o Prisma. `verificar()` nunca lança; devolve `null`.
- Middleware faz checagem *otimista* (cookie válido). **Guarda de papel é no servidor** — `exigirPapelNaSessao(sessao, [Papel.RGQ])` no layout, página ou action; papel insuficiente → `/acesso-negado`.
- **`exigirSessao()` lança** (use em server actions); **páginas e layouts usam `lerSessao()` + `redirect('/login')`** — em navegação a resposta certa é levar para o login, não estourar.
- Redirecionamentos: sem sessão → `/login?destino=…`; `precisaTrocarSenha` → `/trocar-senha` (guarda no `(app)/layout.tsx`); já autenticado em `/login` → `/`. O `destino` da query é validado antes de navegar (só caminho interno, `//host` barrado) — senão vira redirecionamento aberto.
- `/trocar-senha` fica em `(auth)`, **fora** do `(app)/layout.tsx`: dentro dele o desvio de senha temporária entraria em laço.
- Login devolve **mensagem genérica** em qualquer falha (usuário inexistente, senha errada, usuário inativo), a partir de uma constante única — não permite enumerar contas.

## Rate limit (E2 + Fase C)

5 falhas / 15 min. A **regra** é pura e vive em `@rnc/core`; o **armazenamento** é um `Map` em memória do processo, em `lib/rate-limit.ts`. Chaves **separadas por finalidade**, com namespaces próprios:

- `login:<username>` e `assinatura:<usuarioId>` (E2) — errar o login não trava a assinatura de quem já está dentro. Verificado **antes** do Argon2id (caro por projeto).
- **`pdf:<usuarioId>` (Fase C)** — teto de exportações de PDF por usuário; o render é caro. **Não zera no sucesso**: cada download `registrarFalha` na chave (ao contrário do login, que `limpar` ao acertar a senha), e a rota responde **429** ao exceder o teto.
- **`criacao:<usuarioId>` (Fase C, fiada no 2º ciclo · T10.5)** — teto de escrita (abertura de RNC/RAC), também não zerado pelo sucesso. **Fiada em `abrirRnc`/`abrirRac`:** CHECK cedo (após a sessão — e, no RAC, após `exigirPapelNaSessao([RGQ])` —, ANTES do Zod e do Argon2id/consulta) via `garantirNaoBloqueado(chaveCriacao(id), agora, MAX_CRIACAO)`; INCREMENTO tardio via `registrarFalha(chaveCriacao(id))` **após** `criarRnc`/`criarRac` com sucesso, **sem `limpar`** (o sucesso não zera, ao contrário do login). O teto é `MAX_CRIACAO` (~20/15 min, de `@rnc/core`), passado como `max` a `garantirNaoBloqueado` — separado do 5/15 do login. Bloqueio volta como `{ ok:false, mensagem }`, **nunca lançado** (como a recusa de assinatura).

Trocar o armazenamento (Redis/tabela) não muda a regra. `limparTudo()` existe para reset entre testes.

- **Semáforo de render de PDF — `lib/limite-render.ts` (Fase C):** contador de módulo (`MAX_RENDERS_SIMULTANEOS = 3`) que limita renders SIMULTÂNEOS. `adquirirVagaRender()` → `false` quando cheio → a rota responde **503** ("tente já") em vez de aceitar a carga e cair; `liberarVagaRender()` num `finally` devolve a vaga. `limparRenders()` reseta entre testes. É defesa contra DoS por exportação, complementar ao throttle `pdf:`.
- **Login em tempo constante (Fase B):** `entrar` verifica o Argon2id **sempre**, mesmo para usuário inexistente — contra o `HASH_DUMMY` (hash Argon2id fixo, válido, exportado por `app/actions/autenticacao.ts`). Iguala o TEMPO de resposta (anti-enumeração), nunca o RESULTADO: a recusa continua genérica e sem sessão. `HASH_DUMMY` precisa ser um hash **válido** (params default `m=19456,t=2,p=1`), não uma string qualquer — um formato inválido lançaria rápido e reabriria o vazamento de tempo.

## Cabeçalhos de segurança e CSP (Fase A + Fase E)

Endurecimento para exposição pública, em duas frentes:

- **Cabeçalhos ESTÁTICOS — `next.config.mjs` `headers()`** (iguais em toda resposta) + `poweredByHeader: false`: `Strict-Transport-Security` (`max-age=63072000; includeSubDomains`, **sem `preload`** — compromisso difícil de reverter, decisão de operação; ignorado sobre HTTP, então inócuo no perfil LAN e correto no VPS), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` (câmera/microfone/geolocalização desligados), `X-Robots-Tag: noindex, nofollow` (app 100% autenticada).
- **CSP com nonce — política em `lib/csp.ts` (pura, Edge-safe), aplicada no `middleware.ts`** (o nonce é por requisição, não cabe em `headers()` estático). **O corte "reporta → bloqueia" é por ENV (Fase E-3):** o header de REQUISIÇÃO é **sempre** `Content-Security-Policy` (enforcing) — é dele que o Next extrai o nonce (`getScriptNonceFromHeader` lê o `script-src`); o de RESPOSTA é `Content-Security-Policy-Report-Only` por padrão e vira `Content-Security-Policy` quando **`CSP_ENFORCE=true`** (`nomeHeaderCspResposta()`). Virar o bloqueio é rollback de **uma variável**, sem novo build, após confirmar que nenhum inline script legítimo é acusado. Diretivas: `default-src 'self'`; `script-src 'self' 'nonce-…' 'strict-dynamic'` (+ `'unsafe-eval'` só em dev); `style-src 'self' 'unsafe-inline'`; `frame-ancestors 'none'`; `object-src 'none'`; `base-uri 'self'`; `form-action 'self'`.
  - **`upgrade-insecure-requests` por gate PRÓPRIO — `CSP_UPGRADE_INSECURE` (`perfilHttps()`).** Deliberadamente NÃO reusa `ehCookieSeguro()` nem `NODE_ENV`: o perfil de produção da E10 é production + HTTP simples atrás do proxy, e derivar de `NODE_ENV=production` promoveria subrecursos same-origin a `https` inexistente e quebraria o cenário. Só a variável liga; no VPS com HTTPS, `CSP_UPGRADE_INSECURE=true`.
  - **`lib/csp.ts` é puro e testável** — `politicaCsp(nonce, { upgradeInsecure, ehDev })`, `cspEnforce()`, `perfilHttps()`, `nomeHeaderCspResposta()` e `NOME_HEADER_CSP_REQ`. `ehDev`/`upgradeInsecure` chegam por PARÂMETRO (não de `process.env`), então o middleware decide o perfil num lugar só e a política se testa sem mexer no ambiente.
  - **Consequência documentada:** CSP com nonce força render dinâmico de todas as páginas (o nonce é por request). Para esta app, 100% autenticada e já dinâmica, é inócuo.
- **`serverActions` endurecido (Fase E-4) — `next.config.mjs`:** `experimental.serverActions.{ bodySizeLimit: '1mb', allowedOrigins }`. As origens vêm de **`ALLOWED_ORIGINS`** (CSV → array, aparado, sem vazios; ausente → `[]`) — lista ADICIONAL de origens seguras além da same-origin (anti-CSRF cross-site), vazia no perfil LAN e com o domínio público no VPS. A lógica pura mora em `lib/config-server-actions.ts` (`origensPermitidas`/`serverActionsConfig`), que é o alvo de teste; o `.mjs` **espelha** a mesma lógica trivial (ESM não importa `.ts` no build do Next).
- **`robots.txt` e telas de erro estáveis (Fase E-4):** `app/robots.ts` devolve `{ rules: { userAgent: '*', disallow: '/' } }` — barra o CRAWLING na porta (o `X-Robots-Tag` do `headers()` já barra a INDEXAÇÃO). `app/not-found.tsx` reusa o padrão `Card` do acesso-negado, com `metadata.robots` `{ index: false, follow: false }` e mensagem genérica (não vaza rota — "não existe" e "existe mas você não pode ver" contam o mesmo). `app/global-error.tsx` é Client Component com `<html>/<body>` próprios e **estilos inline** (substitui o layout raiz, sem Tailwind): mensagem genérica + `reset()`, **nunca** `error.message`/`digest` na tela.
- **Política de senha no servidor (Fase E-2):** `trocarSenha` revalida com o username real E injeta `SENHAS_COMUNS` (`validarPolitica(nova, { username, senhasComuns })`) — o schema compartilhado do cliente **não** carrega o dicionário (bundle leve); a autoridade das senhas comuns/vazadas é só do servidor. O texto de ajuda do formulário cita "não pode ser uma senha muito comum". Ver `rnc-core.md` (política de senha, mín. 12).
- **Deploy VPS público (Fase F) — fonte de verdade `docs/deploy-coolify.md`.** As envs que LIGAM este endurecimento no perfil VPS ficam **ausentes** no LAN (defaults seguros): `SESSION_COOKIE_SECURE=true` (só após o HTTPS de pé), `CSP_ENFORCE=true` (só após validar o Report-Only), `CSP_UPGRADE_INSECURE=true` e `ALLOWED_ORIGINS=<domínio>`. O runbook (Coolify + Traefik + HTTPS, firewall de host, Postgres privado, seed one-off, contrato do IP com **1 hop** confiável, buffering/timeouts do Traefik para o PDF, backup offsite cifrado com `age`) e o **pin da base por digest** (`docker/Dockerfile.web`, placeholder `PREENCHER_NO_GOLIVE` até o go-live) estão lá. O gate de supply chain (piso do `next` ≥15.2.3 + `pnpm audit --prod --audit-level=high`) roda no **CI** (`.github/workflows/ci.yml`), não no build — o Coolify constrói do Dockerfile.

## Cadastros administrativos (E3)

Rotas `/setores` e `/usuarios` — **exclusivas do RGQ**. As páginas usam
`lerSessao()` + `ehRgq(sessao.papel)` e mandam para `/acesso-negado`; as actions usam
`exigirSessao()` + `exigirPapelNaSessao(sessao, [Papel.RGQ])`.

```ts
// app/actions/setores.ts
criarSetor({ nome })                                  → { ok } | { ok: false, mensagem }
renomearSetor({ id, nome })                           → idem
definirSituacaoSetor({ id, ativo, confirmado? })      → { ok }
                                                      | { ok: false, mensagem }
                                                      | { ok: false, confirmacaoNecessaria: true,
                                                          impedimentos, contagens }
// app/actions/usuarios.ts
criarUsuario({ username, nome, setorId, papel })      → { ok, senhaTemporaria } | { ok: false, mensagem }
editarUsuario({ id, nome, setorId, papel, ativo })    → { ok } | { ok: false, mensagem }
definirSituacaoUsuario({ id, ativo })                 → { ok } | { ok: false, mensagem }
resetarSenha({ id })                                  → { ok, senhaTemporaria } | { ok: false, mensagem }
```

- **Senha temporária** aparece **uma única vez**, no retorno da action, para o RGQ
  entregar à pessoa. Nunca é gravada em claro, nunca vai para log, e `precisaTrocarSenha`
  vai a `true`. A geração pura é do core; `lib/senha-temporaria.ts` injeta `randomInt`
  de `node:crypto` (não `Math.random` — é uma credencial, ainda que de vida curta).
- **Nome de setor duplicado** é checado com `mode: 'insensitive'` antes do `create`: o
  `@unique` do Postgres é sensível a caixa e deixaria passar "Produção" e "produção".
  Na renomeação a checagem leva `NOT: { id }`, senão salvar sem mudar o nome falharia.
- **Inativação de setor** é aviso + confirmação, e a action **reconta no servidor** quando
  `confirmado: true` chega — confiar no aviso já exibido não protege chamada direta nem
  dado que mudou no meio. Reativar não pede confirmação nem gasta consulta.
- **Último RGQ ativo** é bloqueio duro em `editarUsuario` e `definirSituacaoUsuario`, via
  `garantirRgqAtivoRemanescente` com `usuario.count({ where: { papel: RGQ, ativo: true } })`.
- **Inativos somem das seleções** (`opcoesSetor` em `lib/cadastros.ts`) — com uma exceção:
  o setor atual do usuário editado continua na lista mesmo inativo, senão o formulário não
  consegue representar o valor corrente. Em leitura de histórico, inativo aparece sempre.
- `username` é somente leitura na edição (aparece no carimbo de assinatura).
- **Reset de senha não encerra sessões abertas**: o cookie é stateless e vale até vencer.
  Para cortar acesso na hora, inative — `lerSessao()` confere `ativo` no banco e devolve
  `null` já no request seguinte.
- `lib/cadastros.ts` — `rotuloPapel` (fallback neutro, como `rotuloStatus`),
  `PAPEIS_SELECIONAVEIS`, `opcoesSetor`. O mapa inline que estava em `(app)/layout.tsx`
  saiu de lá; a navegação para Usuários/Setores no cabeçalho só aparece para o RGQ
  (esconder o link não é a guarda — quem barra é a página).
- **Log de auditoria de cadastro é T8.1**: os pontos de inserção estão marcados em
  comentário em cada caminho de sucesso.

## Abertura de RNC (E4)

```ts
// app/actions/rnc.ts
abrirRnc({ dataOcorrido, tipos, terceiroEnvolvido?, descricao, senha })
  → { ok: true; id: string; numero: string } | { ok: false; mensagem: string }
```

- **Única ação sem guarda de papel** (§6: "qualquer usuário ativo"). `exigirSessao()` sem `exigirPapelNaSessao` é deliberado — registrar isso evita que uma revisão futura "conserte" a ausência.
- Emitente e setor vêm **da sessão**, nunca do cliente. A carga para `@rnc/db` é montada campo a campo, nunca por espalhamento da entrada: é o que impede a senha em claro e um `emitenteId` forjado de chegarem à camada de dados (e, com T8.1, ao `LogAuditoria`).
- **Valida antes de assinar**: Argon2id é caro e consome tentativa do rate limit; formulário inválido não pode gastar uma.
- **Teto de escrita `criacao:` (T10.5 · Fase soltos)** — ver "Rate limit". CHECK após `exigirSessao()`, ANTES do Zod e do Argon2id; INCREMENTO após `criarRnc` com sucesso, **sem `limpar`**. Bloqueio vira `{ ok:false }`, não lançado. Vale igual em `abrirRac` (o CHECK vem após a guarda de papel do RGQ).
- Erro de assinatura (`ErroAssinaturaRecusada` **e** `ErroBloqueio`) volta como `{ ok: false, mensagem }` e **quem lança é o formulário**, para o `ModalAssinatura` exibir a mensagem: o Next redige mensagens de erro lançadas por server action em produção. `ErroNaoAutenticado` continua lançando, como nas actions de E3.
- `dataAbertura`, `assinadoEmitenteEm` e o carimbo recebem **o mesmo instante** (o mesmo objeto `Date`, não duas leituras do relógio).

## Tratativa (E6)

```ts
// app/actions/tratativa.ts
designarResponsavel({ rncId, responsavelId, responsavelSetorId })
  → { ok: true } | { ok: false; mensagem: string }     // designa E redesigna
registrarTratativa({ rncId, disposicoes, disposicaoOutro?, descricaoDisposicao,
                     dataResolucao, senha })
  → { ok: true } | { ok: false; mensagem: string }
```

- **Uma action para designar e redesignar.** A diferença é só o estado de origem (`ABERTA` × `EM_TRATATIVA`), e as duas gravam `EM_TRATATIVA`. Separá-las duplicaria a guarda inteira por causa de um literal.
- **Designar não pede senha** (§4 lista abertura, tratativa e verificação; §5.5 chama a designação de "modal simples"). Grava `designadoPorId` e `designadoEm` — quem trocou e quando; para quem é o `responsavelId`.
- **Redesignar renova `designadoEm`**, e com isso o "Parado há" reinicia: quem acabou de receber a RNC não nasce com o atraso de quem estava antes. O histórico das designações anteriores é o `LogAuditoria` (T8.1).
- **Só o designado preenche** (T6.4): `podeExecutar(TRATAR, …)` autoriza pela **pessoa**, não pelo papel — o RGQ que não é o responsável não trata, e o RGQ que é, trata.
- **Estado errado devolve `{ ok: false }`; papel/pessoa errados LANÇAM `ErroAutorizacao`.** "A RNC não está mais nesse estado" é resposta de formulário; "você não pode fazer isso" é falha de permissão.
- A tela de tratativa (`/rnc/[id]/tratativa`) responde `notFound()` para quem enxerga a RNC mas não pode preenchê-la: chegar por URL não pode virar formulário.
- `lib/designacao.ts` monta o modal com usuários **ativos** e setores **ativos**; a action **reconfere** os dois no servidor, porque a lista foi montada antes e pode ter envelhecido.
- `lib/detalhe-rnc.ts` ganhou `rotaAcao(acao, rncId)`: ponto único do destino de cada botão. `TRATAR` e `VERIFICAR` devolvem rota; `DESIGNAR`/`REDESIGNAR`/`CANCELAR` devolvem `null` porque são modal do próprio detalhe — `null` é **decisão**, não implementação faltando.
- **Nenhum `prisma.rnc` novo entrou em `apps/web`**: as duas escritas moram em `@rnc/db` (`designarResponsavel`, `registrarTratativa`), com guarda otimista — ver `rnc-db.md`. A leitura para autorizar é `obterRnc(sessao, id)`.

## Encerramento (E7)

```ts
// app/actions/encerramento.ts — as DUAS saídas do ciclo (§3)
registrarVerificacao({ rncId, dataReinspecao, solucaoAdequada, numeroRacLegado?,
                       observacoes?, senha })
  → { ok: true } | { ok: false; mensagem: string }
cancelarRnc({ rncId, justificativa })
  → { ok: true } | { ok: false; mensagem: string }
```

- **Um arquivo para as duas** porque compartilham a leitura de autorização, as mensagens de estado e a conversão `ErroTransicao → ErroAutorizacao`. Um `verificacao.ts` com um `cancelarRnc` dentro mentiria no nome.
- **A guarda de ESTADO vem antes de `transicao()`**, de propósito: chamá-la primeiro faria "a RNC já está encerrada" chegar à tela como erro de permissão. Estado errado → `{ ok: false }`; papel/pessoa errados → **lança** `ErroAutorizacao` (contrato de E6, preservado).
- **A resposta de "solução adequada" escolhe a transição**: `VERIFICAR_EFICAZ` ou `VERIFICAR_INEFICAZ`. A ação de UI é uma só; quem desdobra é o core.
- **Cancelar não pede senha** (§4 lista três assinaturas — abertura, tratativa e verificação). É ato administrativo do RGQ, como a designação; o que o protege é a **justificativa obrigatória** (§6) mais a confirmação de irreversibilidade. Registrar isso evita que uma revisão futura "conserte" a ausência — ou remova a justificativa por achá-la redundante com a senha.
- **A confirmação de irreversibilidade é etapa de UI**, um `Dialog` próprio **antes** do `ModalAssinatura`: validar → confirmar ("a RNC será encerrada como…, não há reabertura") → assinar → action. Pôr o aviso dentro do `ModalAssinatura` vazaria a irreversibilidade de E7 para a abertura e a tratativa, que não são irreversíveis.
- **`/rnc/[id]/verificacao` responde `notFound()`** para quem enxerga a RNC mas não pode verificá-la — mesma política da tela de tratativa. Responder `/acesso-negado` confirmaria que a RNC existe e está aguardando verificação.
- `canceladoEm` e `canceladoPorId` vêm do **servidor**, como `designadoEm`/`designadoPorId`. `rgqId` vem da sessão (§5.7 — o usuário logado, somente leitura na tela).
- **Nenhum `prisma.rnc` novo entrou**: as duas escritas moram em `@rnc/db` (`registrarVerificacao`, `cancelarRnc`), com guarda otimista; a leitura para autorizar é `obterRnc(sessao, id)`.

## Auditoria (E8 · T8.1)

```ts
// lib/auditoria.ts — servidor apenas
export const IP_DESCONHECIDO = 'desconhecido';
export async function ipDaRequisicao(): Promise<string>;
export async function carimboAuditoria(usuarioId, acao, detalhe?): Promise<AuditoriaDaEscrita>;
```

- **Contrato do IP (reescrito na Fase B — leftmost → rightmost):** lê o **último**
  endereço do `x-forwarded-for` → `'desconhecido'`. **O ramo `x-real-ip` foi
  REMOVIDO.** Descarta entradas em branco (cabeçalho presente e vazio, vírgula à
  toa) e **nunca devolve string vazia**: a coluna `ip` é `NOT NULL` (§7), e o log
  entra na mesma transação da escrita — uma falha de inserção aqui desfaria o
  login, a abertura ou a designação.
- **Por que o último, e não o primeiro.** O Caddy do perfil LAN **sobrescrevia** o
  `X-Forwarded-For` com o IP do peer (`header_up ... {remote_host}`, sem `+`),
  então o *primeiro* era confiável. O **Traefik do Coolify anexa** o IP observado
  ao FINAL da cadeia, e o que o cliente pré-injetou fica ANTES; ler o primeiro
  passaria a gravar o valor forjado. Com **um** proxy confiável, o hop verdadeiro
  é o **último**. Uma estação que enviasse `X-Forwarded-For: 1.2.3.4` não engana:
  o real é o que o Traefik anexou depois.
- **O cabeçalho é evidência, não identidade.** Quem fala direto com a aplicação
  o forja à vontade. Quem responde "quem fez" é o `usuarioId`, que sai da sessão
  e é conferido no banco a cada request — isso não muda. **A garantia vale
  enquanto o acesso passar por exatamente um proxy confiável:** publicar a porta do
  serviço `web` direto no host, ou pôr mais de um hop sem ajustar o contrato, a
  altera.
- **`rncId` não vem do carimbo**: quem o conhece é a escrita — na abertura ele só
  existe depois do `create`, dentro da transação.

**Os 12 pontos de escrita** (as marcas `TODO(T8.1)` saíram todas):

| Onde | Ações |
|---|---|
| `@rnc/db` · `criarRnc` | `RNC_ABERTA` (com o `numero` fundido lá dentro) |
| `@rnc/db` · `designarResponsavel` | `RNC_DESIGNADA` / `RNC_REDESIGNADA` |
| `@rnc/db` · `registrarTratativa` | `TRATATIVA_REGISTRADA` |
| `@rnc/db` · `registrarVerificacao` | `VERIFICACAO_REGISTRADA` |
| `@rnc/db` · `cancelarRnc` | `RNC_CANCELADA` |
| `@rnc/db` · `corrigirRnc` | `RNC_CORRIGIDA` |
| `actions/autenticacao.ts` | `LOGIN` · `SENHA_ALTERADA` |
| `actions/setores.ts` | `SETOR_CRIADO` · `SETOR_RENOMEADO` · `SETOR_INATIVADO`/`SETOR_REATIVADO` |
| `actions/usuarios.ts` | `USUARIO_CRIADO` · `USUARIO_ALTERADO` · `USUARIO_INATIVADO`/`USUARIO_REATIVADO` · `SENHA_RESETADA` |

- As três actions que escrevem **fora** de `@rnc/db` (login, setores, usuários)
  chamam `registrarAuditoria` de **`@rnc/db/auditoria`** (subpath), dentro de uma
  `$transaction` junto do próprio `update`/`create`. O subpath existe para que um
  `vi.mock('@rnc/db', …)` de teste troque o `prisma` **sem** trocar a função que
  grava o log — que é justamente o que os casos observam.
- **Nome junto do id.** A reconferência de responsável e de setor em
  `actions/tratativa.ts` devolve o **nome** (não um booleano) para o `detalhe`
  ficar legível sem join: a mesma razão pela qual o carimbo de assinatura copia
  `nome`/`username` (§2 — usuário é inativado, nunca excluído).
- **Login recusado não audita.** §9 audita `login`; o que trata tentativa errada é
  o rate limit. Registrar a falha com o `usuarioId` do alvo entregaria a lista de
  quem tem conta — a mesma informação que a mensagem genérica esconde.

## Histórico (E8 · T8.2)

```ts
// lib/consulta-auditoria.ts — a ÚNICA leitura de prisma.logAuditoria
listarHistoricoDaRnc(sessao, rncId) → EventoAuditoria[]

// lib/historico-rnc.ts — puro (sem Prisma), como detalhe-rnc.ts
rotuloAcaoAuditoria(acao) · rotuloCampoAuditado(campo)
linhaDoTempo(eventos) → ItemLinhaDoTempo[] · camposCorrigidos(eventos) → string[]
```

- **Quem enxerga a RNC enxerga a trilha dela.** §5.8 põe o histórico dentro do
  detalhe sem qualificar perfil, e a regra de visibilidade já é o filtro do
  documento inteiro. Não é "o RGQ vê tudo e os outros veem menos": é a **mesma**
  regra, aplicada a mais uma tabela — no `where`, por filtro de relação.
- **A divisão puro/Prisma espelha `detalhe-rnc.ts` × `consulta-rnc.ts`** (E5), e
  pelo mesmo motivo: o ambiente de teste é `node`, sem DOM, e componente React não
  se testa aqui. Regra de leitura mora em `lib/`; `historico.tsx` só desenha.
- **Fallback neutro para ação desconhecida** (como `rotuloStatus`), e nenhuma
  função lança: o log é append-only, e uma linha gravada por uma versão futura não
  pode derrubar o detalhe de uma RNC antiga. O `detalhe` é jsonb — toda leitura
  passa por guarda de tipo, e forma inesperada vira lista vazia.
- **Estado vazio é esperado**, não erro: RNC anterior a E8 não tem log, e o log
  **não é retroativo**. Inventar eventos a partir dos carimbos seria fabricar
  trilha.

## Correção pós-assinatura (E8 · T8.3)

```ts
// app/actions/correcao.ts
corrigirRnc({ rncId, justificativa, ...campos })
  → { ok: true } | { ok: false; mensagem: string }
```

- **Não há guarda de ESTADO, e isso é deliberado.** É a única action do sistema
  sem uma: §6 diz que o estado exigido para editar após assinatura é *qualquer*,
  encerrados inclusive. É na RNC encerrada que a correção importa — não sobra
  nenhum outro caminho de escrita. Não "conserte" a ausência.
- **Não pede senha** (mesmo registro defensivo que E7 fez para o cancelamento):
  §4 lista três assinaturas — abertura, tratativa e verificação —, e corrigir não
  é nenhuma delas. O que protege o ato é a **justificativa obrigatória** (§6) mais
  a confirmação explícita da tela. Não "conserte" a ausência, nem remova a
  justificativa por achá-la redundante.
- **Papel errado LANÇA `ErroAutorizacao`** (contrato de E6). Sem guarda de estado
  antes dela, esta é a primeira e única guarda de permissão.
- **`/rnc/[id]/correcao` responde `notFound()`** para quem enxerga a RNC mas não
  pode corrigi-la — mesma política das telas de tratativa e verificação.
- **Correção sem alteração nenhuma é recusada**, antes de qualquer escrita: um log
  com `alteracoes: []` seria ruído numa tabela append-only, que não pode ser limpa.
- **O "antes" sai do DOCUMENTO**, nunca do cliente: a action recarrega a RNC e
  compara com `alteracoes()`. Um "antes" vindo de fora deixaria a trilha nascer
  mentindo.
- **A marca de "campo corrigido" deriva do LOG**, não de coluna nova: a tela já
  carrega o histórico para desenhá-lo, então a marca custa zero consulta e tem uma
  fonte só. Ela é **texto** ("(corrigido)"), nunca só cor, com `title` remetendo ao
  histórico. (O caso de E7 foi o oposto: a justificativa do cancelamento
  **precisa** morar no documento, porque explica o estado.)

## Exportação em PDF (E9)

```ts
// GET /rnc/[id]/pdf — Route Handler (runtime nodejs)
// app/(app)/rnc/[id]/pdf/route.ts     — a espinha
// app/(app)/rnc/[id]/pdf/documento.tsx — o FOR 004 em componentes @react-pdf
// lib/for004.ts — puro (sem React, sem Prisma), como detalhe-rnc.ts
documentoFor004(rnc) → DocumentoFor004 · nomeArquivoFor004(numero) → string
RODAPE_FOR004 = 'FOR 004 - VER 01' · TITULO_FOR004 = 'RELATÓRIO DE NÃO CONFORMIDADE'
```

- **É a única rota do sistema que não é página nem server action, e a exceção
  é justificada.** A proibição de "rota REST paralela" existe para impedir uma
  segunda API de domínio; um download binário **não é expressável como server
  action** (o protocolo RSC devolve valor serializável, não define
  `Content-Type` nem `Content-Disposition`). A regra passa a ser: route handler
  é permitido para **entregar arquivo**; route handler que devolva **JSON de
  domínio** continua sendo bug.
- **Route Handler NÃO executa layout.** A guarda de `(app)/layout.tsx` não vale
  aqui, mesmo a rota morando debaixo do grupo `(app)`: a autenticação é refeita
  com `lerSessao()` no próprio handler. Sem isso, um cookie assinado de usuário
  **inativo** — que o middleware aprova, porque ele só confere assinatura —
  baixaria o documento.
- **Sem guarda de papel e sem guarda de estado**, e é deliberado: §6 dá a
  exportação a "quem enxerga o RNC", em "qualquer" estado. É a segunda escrita
  de espinha sem `exigirPapelNaSessao` (a primeira é `abrirRnc`). Não
  "conserte" a ausência. Quem separa é a **visibilidade**: `obterRnc(sessao,
  id)` → `null` vira **404**, nunca `/acesso-negado` — mesma política do
  detalhe.
- **Nenhum `prisma.rnc` novo.** `grep prisma.rnc` devolve os mesmos dois
  arquivos de E5. O PDF é mais um consumidor de `lib/consulta-rnc.ts`.
- **Exportar não audita.** §9 lista ações de **escrita**; exportar é leitura —
  a mesma decisão de E5. Exportar não fez o enum crescer: `AcaoAuditoria` tem 25
  membros (18 RNC + 7 RAC), nenhum de exportação.
- **Exportar não assina.** §4 lista três assinaturas (abertura, tratativa e
  verificação) e exportar não é nenhuma delas: nenhum `ModalAssinatura`, nenhuma
  senha, **nenhum consumo do rate limit de assinatura**. O PDF **exibe** o carimbo
  já gravado. (Consome, sim, o throttle `pdf:<id>` de DoS — ver abaixo.)
- **Endurecimento contra DoS (Fase C).** A espinha do handler ganhou, na ordem
  barato→caro: **401** (sem sessão) → **throttle por usuário** (`garantirNaoBloqueado(chavePdf(sessao.id))`,
  ANTES da leitura; bloqueado vira **429** sem tocar o banco; `registrarFalha` a cada
  sucesso, pois o throttle de PDF **não zera no sucesso**) → **404** (fora da
  visibilidade) → **semáforo de concorrência** (`adquirirVagaRender()`; cheio vira
  **503**) → render + `liberarVagaRender()` num `finally`. **Mantém `renderToBuffer`**:
  a troca por `renderToStream` foi **avaliada e DESCARTADA** (T10.5 · 2º ciclo).
  `renderToBuffer` já é `renderToStream().then(coletar chunks)`, então a parte cara
  (Yoga/WASM) é idêntica; streaming só adiaria a serialização de poucos KB (o FOR
  004/005 não embute imagem/fonte remota) e **amarraria a vaga do semáforo ao tempo
  de download do cliente** — liberar no fim do stream (não no `finally`) deixaria um
  cliente lento (slowloris) segurar as 3 vagas, enfraquecendo a proteção que a Fase C
  criou. As rotas de PDF (`rnc/[id]/pdf/route.ts`, `rac/[id]/pdf/route.ts`) **não
  mudam**; reavaliar só se os PDFs passarem a embutir imagens. Espelhado nas duas
  rotas (FOR 004 e FOR 005).
- **`EXPORTAR` não entra em `AcaoRnc`.** A matriz de `estado/acoes.ts` decide
  por papel e por estado, e a exportação não depende de nenhum dos dois. O
  botão fica ao lado de "Voltar para a lista", fora do `PainelAcoes`, e as
  varreduras de 216 casos do core não mudam.
- **Toda a decisão do documento mora em `lib/for004.ts`; `pdf/documento.tsx` só
  desenha** — mesma divisão de `detalhe-rnc.ts` × `secoes.tsx`, e pelo mesmo
  motivo: o ambiente de teste é `node` e componente não se testa aqui. As
  caixas de marcação saem de `TIPOS_SELECIONAVEIS`/`DISPOSICOES_SELECIONAVEIS`
  (derivadas do enum), nunca da lista marcada na RNC: o papel mostra as quatro
  e as cinco caixas mesmo em branco. Valor gravado **fora** do enum não é
  descartado — entra depois das canônicas, com o rótulo neutro de fallback, para
  o documento impresso não omitir o que a RNC registrou.
- **A frase de seção vazia e a faixa de encerramento são REUSADAS** de
  `lib/detalhe-rnc.ts` (`estadoTratativa`, `estadoEficacia`, `encerramentoDo`),
  e o carimbo de `textoAssinatura` + `formatarDataHora`. Tela e PDF dizem a
  mesma coisa sobre a mesma RNC, ou o documento contradiz o sistema.
- **A marca "(corrigido)" (T8.3) NÃO vai para o PDF.** Ela deriva do log e
  existe para quem lê a tela; o FOR 004 impresso é o documento, não a trilha.
- **`<a>` puro no botão, não `next/link`:** `Link` faz prefetch e navegação
  client-side — apontá-lo para uma rota binária geraria o PDF sem clique e
  faria o roteador tentar ler um PDF como payload RSC.
- **`attachment` + `Cache-Control: no-store`:** a ação de §5.8 é *exportar*
  (`inline` pareceria "não baixou"), e um proxy da rede local (T10.2) não pode
  guardar o PDF de uma RNC para entregar a outra sessão. `nomeArquivoFor004`
  troca `/` por `-` e descarta o resto fora de `[A-Za-z0-9-]`: uma aspa vinda do
  `numero` fecharia o `filename="…"` antes da hora.
- **Rodapé `fixed` em todas as páginas.** A descrição aceita 5000 caracteres e
  o documento vira a página; sem `fixed`, a identificação do formulário some
  justamente na folha que o auditor pegou solta.
- **Nada esmaecido por opacidade no PDF**: o que na tela é "ainda não chegou",
  impresso em preto e branco vira "ilegível". Seção vazia leva a frase.
- **`@react-pdf/renderer` fica em `serverExternalPackages`** e a rota declara
  `runtime = 'nodejs'`: o pacote carrega o Yoga em **WASM** e resolve fontes por
  `require` dinâmico. Empacotá-lo compila e quebra na **primeira renderização**,
  em produção. Fonte Helvetica (padrão do PDF), sem TTF embutida.
- **`vitest.config.ts` ganhou `esbuild: { jsx: 'automatic' }`**: o `tsconfig`
  diz `jsx: "preserve"` porque quem transforma JSX no Next é o SWC, e o Vitest
  não passa por ele. Sem a linha, `test/pdf-route.test.ts` receberia JSX cru ao
  carregar a rota. Continua valendo que componente React **não se testa aqui**.

## Matriz de permissões (seção 6)

| Ação | Quem | Estado |
|---|---|---|
| Abrir RNC | usuário ativo | — |
| Designar | RGQ | ABERTA |
| Redesignar | RGQ | EM_TRATATIVA |
| Preencher tratativa | responsável designado | EM_TRATATIVA |
| Verificar eficácia | RGQ | AGUARDANDO_VERIFICACAO |
| Cancelar | RGQ (justificativa) | não encerrado |
| Editar após assinatura | RGQ (justificativa + log) — `AcaoRnc.CORRIGIR` | qualquer |
| Gerir usuários/setores | RGQ | — |

Líder de setor **só** ganha visibilidade.

## Módulo RAC (E11 · T11.2–T11.5 · Plano 2)

Fluxo do RAC (FOR 005): abertura, tratamento em duas etapas, mais a visibilidade
e a lista (o backlog as põe na E12, mas o tratamento precisa delas).

**Permissões (§9 do módulo), completas após a E12:**

| Ação | Quem | Estado |
|---|---|---|
| Abrir RAC (direto, a partir de RNC reprovado, ou Nova Ação encadeada) | RGQ | — |
| Tratar — etapa 1 (ação imediata + análise) | responsável pelo processo | `ABERTO` |
| Concluir — etapa 2 (causa raiz/corretivas/desdobramentos + assinatura) | responsável pelo processo | `EM_TRATAMENTO` |
| Marcar ação concluída (por linha) | responsável da ação | `EM_TRATAMENTO` |
| Verificar e encerrar (campo 10) | RGQ (assina) | `AGUARDANDO_VERIFICACAO` |
| Cancelar | RGQ (justificativa, sem assinatura) | não encerrado |
| Ver / exportar PDF | conforme visibilidade (`podeVerRac`) | qualquer |

**Fora do escopo do E12** (decisão confirmada): correção pós-assinatura do RAC e
troca do responsável pelo processo (redesignação). Estado encerrado **sem** ação.

```ts
// app/actions/rac.ts
abrirRac(entrada)                 → { ok, id, numero } | ...   // RGQ, SEM assinatura; aceita rncOrigemId E novaAcaoDeId
// app/actions/tratamento-rac.ts
registrarAcaoImediataRac(entrada) → { ok } | ...   // etapa 1, SEM assinatura
concluirTratamentoRac(entrada)    → { ok } | ...   // etapa 2, COM assinatura
// app/actions/verificacao-rac.ts (E12)
verificarRac(entrada)             → { ok } | ...   // RGQ, ASSINA; VERIFICAR desdobra em eficaz/ineficaz
cancelarRac(entrada)              → { ok } | ...   // RGQ, justificativa, SEM senha
// app/actions/plano-rac.ts (E12)
concluirAcaoRac({ racId, racAcaoId }) → { ok } | ...   // responsável da ação, SEM senha
```

**Auditoria do RAC ligada (E12):** `abrirRac` monta `carimboAuditoria` e escolhe
`RAC_ABERTO`/`RAC_NOVA_ACAO`; as duas etapas do tratamento passam a montar
`auditoria`; as três actions novas idem. `concluirAcaoRac` usa
`podeExecutarRac(CONCLUIR_ACAO, …)` **direto** (não é transição — como `CORRIGIR`);
`verificarRac`/`cancelarRac` usam `transicaoRac`. Espinha: estado errado →
`{ ok:false }`; papel/pessoa errados → `ErroAutorizacao`.

- **Abertura do RAC (`/rac/abertura`):** só o RGQ (§11, premissa 1) — a página
  manda o resto para `/acesso-negado`, a action **lança** `ErroAutorizacao`.
  **Sem assinatura** (ato administrativo, como a designação). Forma de detecção
  com o campo condicional (`exigeFormaDeteccaoRef` + `ROTULO_REF_POR_FORMA`);
  ao escolher a pessoa, o setor vem do cadastro dela. `?rncOrigem=<id>`
  pré-preenche forma `REGISTRO_SAIDAS_NAO_CONFORMES` (travada), descrição e
  `rncOrigemId` (§5.1/§8). **`?novaAcaoDe=<id>` (E12)** pré-preenche descrição e
  abrangência do RAC pai e grava `novaAcaoDeId` — a Nova Ação encadeada (§7.3/§4).
  O número só existe depois do envio.
- **Tratamento em duas etapas:** `/rac/[id]/tratamento` (etapa 1) e
  `/rac/[id]/conclusao` (etapa 2). As páginas respondem `notFound()` para quem
  não é o responsável pelo processo ou para RAC fora do estado da etapa. A
  **etapa 1 não assina**; a **etapa 2 assina** com o **mesmo `ModalAssinatura`**
  do RNC (`assinadoResponsavelProcessoEm`). A conclusão pede **sempre** causa raiz
  e ao menos uma ação corretiva, independentemente do campo 4 — a página não passa
  mais `acaoImediataEficaz` ao form, e o form monta o schema só com a data. No
  detalhe, o card "Causa raiz e ações corretivas" aparece em todo RAC tratado, ao
  lado do card dos desdobramentos.
- **Detalhe do RAC (`/rac/[id]`):** seções em leitura (`SecoesRac`, incl. a
  verificação campo 10 com carimbo do RGQ), o `PainelAcoesRac`
  (`TRATAR`/`CONCLUIR`/`VERIFICAR` navegam, `CANCELAR` é modal —
  `cancelamento-rac.tsx`, sem senha; `CONCLUIR_ACAO` **não** entra no painel), o
  plano de ação com **"Concluir" por linha** (`concluir-acao-rac.tsx`, só o dono,
  só em `EM_TRATAMENTO`), a **faixa de desfecho** (`encerramentoDoRac` — nº da Nova
  Ação quando ineficaz, justificativa quando cancelado), **"Abrir Nova Ação"** (RGQ,
  ineficaz, ainda não encadeado) e **"Exportar PDF"** (`<a>` para `/rac/[id]/pdf`,
  todo perfil que enxerga). O contexto de `acoesDisponiveisRac` inclui
  `ehResponsavelAcao`. `obterRac(sessao, id)` → `null` vira `notFound()`.
- **Verificação (`/rac/[id]/verificacao` — E12):** exclusiva do RGQ, `notFound()`
  para quem enxerga mas não verifica (`podeExecutarRac(VERIFICAR, …)`). Topo com o
  tratamento em leitura (reusa `SecoesRac`). Fluxo de três etapas: valida →
  `Dialog` de irreversibilidade → `ModalAssinatura` → action. "Eficaz = Não"
  encerra ineficaz; o detalhe oferece "Abrir Nova Ação".
- **Lista do RAC (`/rac`):** espelha a lista de RNC (colunas, "Parado há", ordem
  do mais antigo), com filtro por **forma de detecção** e status. "Abrir RAC"
  aparece só para o RGQ. `listarRacs` compõe `whereVisibilidadeRac` com
  `whereFiltroRac` sob `AND`.
- **Sino somando RNC + RAC (§7.4):** o contador do layout é
  `contarPendencias + contarPendenciasRac`; o `SinoPendencias` busca
  `listarMinhasPendencias` **e** `listarMinhasPendenciasRac`. Grupos de RAC (E12):
  `MEU_TRATAMENTO`, `MINHAS_ACOES` (ações minhas em aberto — `acaoDe` → `acoes:
  { some }`) e `VERIFICACAO` (só RGQ), todos com `rotaPendenciaRac` → `/rac/[id]`.
  O `count` conta linhas de `Rac` — grupos sobrepostos não duplicam.
- **PDF FOR 005 (`/rac/[id]/pdf` — E12 · T12.4):** `GET` route handler (runtime
  `nodejs`), espelho do FOR 004. `lib/for005.ts` monta (puro): campos, plano de
  ação, carimbos (responsável do processo + RGQ, via `textoAssinatura`), faixa de
  desfecho, rodapé **`For 005 - Ver.01`**. Respeita a visibilidade (`obterRac` →
  `null` = 404); **RAC parcial também exporta**; não audita, não assina.
  `documento-for005.tsx` só desenha. `nomeArquivoFor005` saneia `/` e espaço.
- **Leitura de RAC** passa por `lib/consulta-rac.ts` (`obterRac`/`listarRacs`,
  com visibilidade — `SELECAO_DETALHE_RAC` estendido na E12: campo 10, cancelamento,
  `novaAcaoDe`/`novasAcoes`, `acoes.responsavelId`/`concluidaPor`) e
  `lib/pendencias-rac.ts` — nunca `prisma.rac` direto. `lib/detalhe-rac.ts` (E12,
  espelho de `detalhe-rnc.ts`) decide o estado das seções, a faixa de desfecho e os
  rótulos/rotas das ações. `listarRacsDoRnc` é a exceção (referência dentro do RNC).

## Assinatura eletrônica

```ts
// lib/assinatura.ts (servidor) — sessão → rate limit → Argon2id → carimbo do core
export async function confirmarAssinatura(senha: string): Promise<Carimbo>;
```

- Abertura, tratativa e verificação exigem **reconfirmação de senha** no `ModalAssinatura` antes de enviar. Ele é o **único** ponto de reconfirmação — E4/E6/E7 reutilizam, não recriam. **E7 fechou as três**: a verificação é a última, e o `ModalAssinatura` **não mudou** para recebê-la (a confirmação de irreversibilidade ficou fora dele, como etapa própria da tela — ver "Encerramento"). Contrato: `onConfirmar(senha)` **lança** quando recusado, e o modal mostra a mensagem do erro (é o formato que `confirmarAssinatura` já produz, inclusive para o bloqueio com hora de liberação).
- A ordem em `confirmarAssinatura` é deliberada: **sessão → rate limit → Argon2id → carimbo**. Sem sessão ou bloqueado, a senha nem chega a ser verificada. O relógio é lido **aqui** (borda de I/O) e injetado no core.
- Devolve o `Carimbo` (4 campos). `senhaHash` é lido em `select` explícito, comparado e descartado — nunca sai.
- `components/rnc/carimbo-assinatura.tsx` renderiza o texto padronizado (`textoAssinatura` do core + `formatarDataHora` de `lib/format`), server-friendly. Nenhuma tela monta esse texto na mão.
- Campo assinado vira somente leitura. Rate limit 5 erros / 15 min (mesmo do login, chave separada).

## Telas (seção 5 — pontos que costumam escapar)

- **Login:** sem cadastro/recuperação; `precisaTrocarSenha` → troca. Rate limit.
- **Lista (`/rnc`, tela inicial — E5 · T5.2):** colunas Nº · Data · Emitente · Setor · Tipo · Responsável · Status · **Parado há**. "Parado há" é **derivado** dos carimbos (`dataAbertura`, `designadoEm`, `assinadoResponsavelEm`) — não é campo. Ordem padrão: mais antigo primeiro. Filtros: status, período, setor, tipo, nº. Paginada (20). O RGQ ganha os dois atalhos de fila, que são links para a própria lista com `?status=…` — fila é recorte da lista, não outra tela.
- **Pendências (modal — E5 · T5.3):** COMUM/LÍDER veem o que *eu* respondo; RGQ vê (a) a tratativa **dele**, (b) sem responsável, (c) aguardando verificação. Ordenado do mais antigo, com o tempo parado em cada linha. Ver `rnc-core.md` para o porquê do grupo pessoal do RGQ.
- **Abertura (`/rnc/abertura`):** número e data de abertura só existem **após** o envio (a numeração é transacional), então a tela os mostra como "gerado no envio" e o sucesso substitui o formulário por um painel com o número gerado. Desde E5 a RNC também aparece na lista, que o `revalidatePath('/rnc')` da action já atualiza. Sem guarda de papel — o link aparece para todos os perfis no cabeçalho.
- **Designação (modal do detalhe — E6 · T6.1/T6.2):** `Select` de pessoa + `Select` de setor, **sem** modal de assinatura. Escolher a pessoa **preenche** o setor a partir do cadastro dela quando esse setor ainda está ativo, e o campo continua editável (§5.5). Mora em `acoes.tsx` porque é o único consumidor.
- **Tratativa (`/rnc/[id]/tratativa` — E6 · T6.3/T6.4):** topo com a seção do emitente em leitura, incluindo o carimbo — via `SecaoEmitente`, **reaproveitada** do detalhe (`secoes.tsx`), não reescrita. Responsável e setor em somente leitura (vêm da designação). Disposições em `<input type="checkbox">` nativo; campo "Outro" condicional por `exigeDisposicaoOutro`; `Textarea` para a descrição; `<input type="date">` com `max={hojeIso}` para a data da resolução. Valida com `criarTratativaSchema(hojeIso)` e só então abre o `ModalAssinatura`; sucesso navega para o detalhe.
- **Verificação (`/rnc/[id]/verificacao` — E7 · T7.1/T7.2):** topo com **as duas seções anteriores** em leitura (§5.7), via `SecaoEmitente` (E6) e `SecaoTratativa` (**extraída em E7**) do detalhe — nenhuma reescrita. RGQ somente leitura (vem da sessão); `<input type="date">` com `max={hojeIso}`; Sim/Não em `radio` nativo; `Textarea` de observações. **§8 (T11.3) fechou a mudança:** o "Não" **não coleta mais número digitado** — `numeroRacLegado`/`exigeNumeroRac` saíram do schema, da action e do formulário. Ao reprovar, o RNC encerra ineficaz direto e o **detalhe** passa a oferecer "Abrir ação corretiva (RAC)" (RGQ) → `/rac/abertura?rncOrigem=<id>`; o vínculo real é `Rac.rncOrigemId`, e `numeroRacLegado` é somente-leitura legado (exibido só quando presente). Fluxo de três etapas: valida → `Dialog` de irreversibilidade → `ModalAssinatura` → action. Sucesso navega para o detalhe.
- **Cancelamento (modal do detalhe — E7 · T7.3):** `ModalCancelamento` em arquivo próprio (`cancelamento.tsx`), botão `outline` destrutivo + `Dialog` com `Textarea` de justificativa obrigatória e a frase de irreversibilidade. **Sem assinatura.** `router.refresh()` no sucesso. Mora fora de `acoes.tsx` — ao contrário do modal de designação — porque tem regra própria e faria o painel carregar duas máquinas de estado sem relação.
- **Detalhe (`/rnc/[id]` — E5 · T5.4):** documento em 3 seções (Emitente → Tratativa → Eficácia) com carimbos, histórico e exportar PDF; seções não preenchidas esmaecidas com o status (`lib/detalhe-rnc.ts` decide o estado e a frase; o componente só desenha). Desde E7, RNC encerrada ganha a **faixa de encerramento** no topo (`encerramentoDo`): título do desfecho, **nº da RAC em destaque** quando ineficaz (§5.7 — lê `numeroRacLegado` desde E11 · T11.1) e a **justificativa** quando cancelada (§6); em aberto, a faixa não renderiza. Desde E8, abaixo das seções vem a **linha do tempo** (`historico.tsx`) com data/hora, autor, o que aconteceu e — na correção — o antes/depois de cada campo; e cada campo alterado por correção ganha a marca textual **"(corrigido)"**. Desde **E9**, "Exportar PDF" é um `<a>` para `/rnc/[id]/pdf` — disponível a **todo** perfil que enxerga a RNC (§6), em qualquer estado. Desde **E11 · T11.1**, entre as seções e o histórico vem a seção **"Ações corretivas originadas"** (`racs-originados.tsx`): lista os RAC gerados por este RNC (número + status + link para `/rac/[id]`, que chega no Plano 2), lidos por `listarRacsDoRnc(rncId)` **sem visibilidade de RAC** — quem vê o RNC já passou pela visibilidade dele, e a referência é do naipe do antigo `numeroRac` texto. Nasce **vazia** (nenhum RAC tem `rncOrigemId` em pré-produção). **Nenhum botão desabilitado sobrou em lugar nenhum do sistema.**
  - **O painel de ações renderiza quando `proximoPasso !== null` OU há ação disponível** (E8). `PainelAcoes` recebe `passo: string | null`. RNC encerrada não tem próximo passo e mesmo assim tem `CORRIGIR` para o RGQ; manter só a primeira condição esconderia o botão exatamente onde ele é o único caminho de escrita que sobra.
- **Correção (`/rnc/[id]/correcao` — E8 · T8.3):** exclusiva do RGQ, `notFound()` para quem enxerga mas não corrige. Mostra **só as seções já assinadas**, com os campos pré-preenchidos, e envia **só o que mudou**. Duas etapas: valida → `Dialog` de confirmação ("a correção fica registrada no histórico, com o valor anterior e o novo") → action. **Sem `ModalAssinatura`.**
- **Usuários/Setores (RGQ):** CRUD + inativar + reset de senha + trocar papel; bloquear inativar/rebaixar último RGQ ativo.

## Convenções de UI

- **Base visual (Tailwind v4 + shadcn):** config por CSS — `app/globals.css` com `@import "tailwindcss"` + tokens de tema (`:root`/`.dark`, oklch neutro) e `@theme inline`; `postcss.config.mjs` com `@tailwindcss/postcss`; `components.json` (estilo new-york, base neutral, aliases `@/*`). **Sem** `tailwind.config.js`. `lib/utils.ts` expõe `cn()`.
- **shadcn primeiro:** nunca recriar componente que já existe. Já vendorizados em `components/ui/`: `button`, `input`, `label`, `card`, `badge` (exporta `badgeVariants`), `dialog`, `table`, `select`, `textarea`. Checar antes de adicionar.
- **Datas em formulário:** campo de dia inteiro usa `<input type="date">` e trafega como string ISO — a conversão é do core (`dataIsoParaData`). O "hoje" de referência sai de `dataIsoEmSaoPaulo` (`lib/format.ts`), tanto para o `max` do campo quanto para a validação; é o mesmo valor no cliente e no servidor, e **o servidor é o que vale** (`max` não impede envio programático).
- **Marcação múltipla** usa `<input type="checkbox">` nativo — não há `checkbox` vendorizado e não vale trazer `@radix-ui/react-checkbox` por causa das caixas do FOR 004. `textarea` **é** vendorizado (o primitivo shadcn não usa Radix, é um `<textarea>` estilizado) e E6/E7 o reutilizam.
- **Server por padrão:** `'use client'` só com estado/efeito/handler. Passar props serializáveis; formatar datas para string antes de cruzar a fronteira.
- **Formulário:** label + campo; obrigatório com `*`; validação pelo Zod compartilhado (mesma mensagem no cliente e no servidor).
- **BadgeStatus:** `components/rnc/badge-status.tsx` (server-friendly) envolve o `Badge` e consome `lib/status-rnc.ts` — **`rotuloStatus(status)`** (rótulo pt-BR) e **`estiloStatus(status)`** (classes de cor semântica). Mapa puro `StatusRnc → string` com fallback neutro (não lança em status desconhecido); cor definida uma vez e reutilizada.
- **Datas:** sempre via `lib/format.ts` — **`formatarData(data: Date): string`** (`dd/mm/aaaa`) e **`formatarDataHora(data: Date): string`** (`dd/mm/aaaa HH:mm`, 24h). Fuso fixo `America/Sao_Paulo` via `Intl`; funções puras; data inválida → `''`. Limites de **dia inteiro** para filtro de período: `inicioDoDiaEmSaoPaulo(iso)` / `fimDoDiaEmSaoPaulo(iso)`, que devolvem `null` para data inválida (o filtro é ignorado, não lança). `new Date('2026-07-21')` é meia-noite **UTC** e comeria o fim do turno da noite — é o bug clássico do filtro de período.
- **Rótulos de enum, um lugar só:** `rotuloStatus`/`estiloStatus` (`lib/status-rnc.ts`), `rotuloPapel` (`lib/cadastros.ts`), `rotuloTipo`/`TIPOS_SELECIONAVEIS` (`lib/tipos-rnc.ts`) e `rotuloDisposicao`/`DISPOSICOES_SELECIONAVEIS` (`lib/disposicoes-rnc.ts`). Todos com **fallback neutro** e sem lançar. Mapa inline dentro de componente já teve de ser promovido duas vezes (papel em E3, tipo em E5) — nasça em `lib/`.
- **"Parado há" sempre via `components/rnc/parado-ha.tsx`**, na lista e no modal. O `agora` é **injetado** por quem renderiza, não lido dentro do componente: senão duas linhas da mesma lista poderiam exibir números diferentes. O rótulo textual acompanha **sempre** a cor — a cor nunca é o único sinal.
- **Responsivo:** funciona no celular (chão de fábrica abre RNC pelo mobile).
- **PDF (E9):** `@react-pdf/renderer` no servidor (`serverExternalPackages`, runtime `nodejs`), A4, rodapé `fixed` "FOR 004 - VER 01", caixas de marcação com moldura + `×`, carimbos no lugar das linhas de assinatura, nº da RAC em destaque quando ineficaz. A montagem é pura, em `lib/for004.ts`.

## Template — página de lista (Server Component)

```tsx
export default async function ListaRncPage({
  searchParams,
}: { searchParams: Promise<QueryLista> }) {
  const sessao = await lerSessao();
  if (!sessao) redirect('/login');

  const query = await searchParams;
  const filtro = lerFiltro(query);              // tolerante: valor inválido é ignorado
  const agora = new Date();                     // UM instante para a página inteira

  const { itens, total, pagina, totalPaginas } = await listarRnc(sessao, filtro);
  // listarRnc monta: where: { AND: [whereVisibilidade(sessao), whereFiltro(filtro)] }
  //                  orderBy: { dataAbertura: 'asc' }, skip/take, select explícito
  return <TabelaRnc itens={itens} agora={agora} />; // "Parado há" via <ParadoHa/>
}
```

**Nunca** `prisma.rnc.findMany` na página, e **nunca** espalhamento no `where`.

## Listagem, visibilidade e pendências (E5)

```ts
// lib/consulta-rnc.ts — as DUAS leituras de RNC do sistema
listarRnc(sessao, filtro) → { itens, total, pagina, totalPaginas, tamanhoPagina }
obterRnc(sessao, id)      → RncDetalhe | null        // findFirst, nunca findUnique

// lib/filtros-rnc.ts
TAMANHO_PAGINA = 20 · lerFiltro(query) → FiltroLista · whereFiltro(filtro)

// lib/pendencias.ts
contarPendencias(sessao) → number   // UMA consulta, OR dos grupos
listarPendencias(sessao) → Array<{ grupo, itens }>   // TODOS os grupos, mesmo vazios
// lib/rota-pendencia.ts (sem Prisma — o sino é Client Component)
rotaPendencia(grupo, id) · tituloPendencia(grupo)    // reexportadas por lib/pendencias

// app/actions/pendencias.ts
listarMinhasPendencias() → os grupos de QUEM ESTÁ LOGADO (sem parâmetro, de propósito)
```

- **Rotas:** `/` faz `redirect('/rnc')` — a lista é a tela inicial (§5.2) e existe
  **uma só** implementação. `/rnc/[id]` é o detalhe.
- **O contador vem do layout** (uma consulta por navegação); a **lista do modal
  vem sob demanda**, quando o modal abre. Consultar os grupos em toda navegação
  seria pedágio permanente por uma tela aberta poucas vezes ao dia.
- **Grupo vazio some no componente, não na consulta.** A consulta devolve forma
  previsível (dado previsível é dado testável); o sino oculta grupos vazios
  quando algum outro tem itens e mostra uma frase única de "nada pendente"
  quando todos estão vazios.
- **Filtros são `<form method="get">`** — Server Component, sem `'use client'`,
  funcionam com o JavaScript bloqueado. Os campos são reidratados do filtro **já
  normalizado**, não da query crua: a barra mostra o que de fato está aplicado.
  A paginação não entra no formulário — filtrar de novo volta para a página 1.
- **O detalhe usa `findFirst` + `notFound()`**, nunca `/acesso-negado`: "existe,
  mas você não pode ver" já é informação sobre documento alheio e permitiria
  varrer ids. `findUnique` não aceita `where` composto e apagaria a visibilidade.
- **`rotaPendencia` mora fora de `lib/pendencias.ts`** (que importa Prisma)
  porque o sino é Client Component; `lib/pendencias.ts` a reexporta, então o
  endereço de import do servidor e dos testes não muda.

> **E7 fechou o ciclo de ações; E8 acrescentou a sexta.** `TRATAR`, `VERIFICAR` e — desde E8 — `CORRIGIR` navegam para telas de ação; `DESIGNAR`/`REDESIGNAR` e `CANCELAR` abrem modais do detalhe. Nenhum botão desabilitado sobrou. `rotaPendencia` leva `MINHA_TRATATIVA` a `/rnc/[id]/tratativa` e `AGUARDANDO_VERIFICACAO` a `/rnc/[id]/verificacao`; **`SEM_RESPONSAVEL` continua no detalhe de propósito e para sempre** — a designação é um modal **do** detalhe e nunca terá tela. **`CORRIGIR` não tem par em `rotaPendencia`**: corrigir não é pendência de ninguém, é conserto. Cada par `rotaAcao`/`rotaPendencia` que existe precisa concordar: são o botão e o clique da pendência abrindo a mesma tela. `acoesDisponiveis` (Server Component) decide **quais** botões aparecem; `PainelAcoes` (`(app)/rnc/[id]/acoes.tsx`, client) decide o que cada um **faz**. Os candidatos do modal são carregados só quando as ações incluem `DESIGNAR`/`REDESIGNAR` — não em toda abertura do detalhe.

## Testes (Vitest)

- Configurado: `apps/web/vitest.config.ts` (env `node`, `test/**/*.test.ts`, alias `@` → raiz de `apps/web`), script `test`.
- **Não há ambiente DOM** (`environment: 'node'` nos três pacotes) — portanto **não se testa componente React** aqui. A cobertura é do que tem risco: helpers puros, token de sessão e server actions.
- Server actions: `createPrismaMock()` de `@rnc/db/test/prisma-mock` (nunca mock inline), `@node-rs/argon2` mockado (`hash`/`verify`) e `next/headers` com um armazém de cookies falso em memória — é o que permite asserir `httpOnly` e a remoção no logout.
- Use `@/lib/...` nos `vi.mock()`: o especificador precisa casar com o que o módulo de produção importa.
- `lib/rate-limit.ts` é um `Map` de módulo: `beforeEach` com `vi.clearAllMocks()` **e** `limparTudo()`, senão um teste de bloqueio contamina os demais.
- Actions que gravam revalidam rota — mocke `next/cache` (`revalidatePath`), senão o Vitest quebra fora do runtime do Next.
- Ancore **argumentos**, não só contagem: `expect(verify).toHaveBeenCalledWith(hash, senha)`. Com o mock devolvendo `true` para qualquer entrada, inverter a ordem do `@node-rs/argon2` passaria em qualquer asserção que só contasse chamadas.
- Ancore o **tipo** do erro esperado (`ErroAutorizacao`, `ErroNaoAutenticado`), não um `Error` qualquer: um `rejects.toThrow()` solto é satisfeito por um `ZodError` e deixaria de provar a ordem da espinha da action.
- Quando o mesmo delegate é consultado por motivos diferentes no mesmo teste (`findUnique` por `id` para a sessão e por `username` para duplicidade), faça o mock **despachar pelo formato do `where`** — um `mockResolvedValue` único devolveria a mesma linha para as duas e mascararia o caso de duplicidade.
- Cobrir: autorização negada (papel/estado errado), validação Zod, e o efeito no banco/log.

```bash
pnpm --filter @rnc/web test
```

## Não fazer

- Rota REST paralela (usar server actions) · reescrever regra que vive em `@rnc/core` · devolver `senhaHash`/dado fora da visibilidade · editar campo assinado sem fluxo do RGQ · confiar em permissão só no cliente · formatar data fora do helper.
- **Route handler que devolva JSON de domínio** (o de E9 entrega **arquivo**, e é a única exceção) · confiar no layout para autenticar dentro de um route handler · `next/link` para rota binária · auditar exportação (é leitura) · pedir senha para exportar · pôr `EXPORTAR` em `AcaoRnc` · levar a marca "(corrigido)" para o FOR 004 impresso · esmaecer seção do PDF por opacidade · derivar as caixas do FOR 004 da lista marcada na RNC em vez do enum.
- **Auditar falha esperada como se fosse ação** (senha recusada, estado mudado, validação Zod, recusa por visibilidade) · **pôr senha, hash ou senha temporária no `detalhe` do log** (`garantirSemSegredo` lança, e jsonb append-only não tem conserto) · **derivar "campo corrigido" de coluna nova em vez do log** · montar o carimbo de auditoria fora da action (só ela conhece a sessão e o request).
- Confiar em papel vindo do cookie · marcar `secure` fixo no cookie · devolver mensagem que distingue usuário inexistente de senha errada · recriar o modal de assinatura em cada tela · ler o relógio dentro do core · importar `lib/sessao.ts` (Prisma) no `middleware.ts` (Edge) · navegar para o `destino` da query sem validar que é caminho interno.
- Apagar usuário ou setor (inativar sempre) · listar setor inativo em campo de seleção · permitir trocar `username` · devolver senha temporária mais de uma vez ou gravá-la em claro · sortear senha com `Math.random` · confiar em confirmação vinda do cliente sem recontar no servidor.
- Consultar `prisma.rnc` fora de `lib/consulta-rnc.ts`/`lib/pendencias.ts` · **consultar `prisma.logAuditoria` fora de `lib/consulta-auditoria.ts`** · compor visibilidade com espalhamento · usar `findUnique` para carregar RNC por id (não aceita `where` composto e apagaria a visibilidade) · mostrar pendência de setor no modal do líder · esconder grupo vazio na consulta em vez de no componente · aceitar usuário alvo vindo do cliente numa action de leitura · importar `lib/pendencias.ts` (Prisma) em Client Component.
- **RAC (Plano 2):** assinar a abertura do RAC ou a etapa 1 do tratamento (só a etapa 2 assina) · abrir RAC sem `exigirPapelNaSessao([RGQ])` (só o RGQ abre, §11) · coletar número digitado na verificação do RNC (§8 aposentou `numeroRacLegado`; o vínculo é `Rac.rncOrigemId`) · ler RAC (detalhe/lista) fora de `lib/consulta-rac.ts` (`obterRac`/`listarRacs`) ou `lib/pendencias-rac.ts` · autorizar o tratamento pelo papel em vez da pessoa (`ehResponsavelProcesso`, como `TRATAR` no RNC).
