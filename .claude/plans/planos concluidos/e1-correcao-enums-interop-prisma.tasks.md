# Tracking de execução — e1-correcao-enums-interop-prisma

Tempo gasto em cada etapa. Linguagem meio termo: dá pra alguém de fora acompanhar, mas mantém os termos do trabalho.

**Início:** 2026-07-21 11:38:40

| # | Etapa | O que está sendo feito | Início | Fim | Duração |
|---|-------|------------------------|--------|-----|---------|
| 1 | Testes: fixar a sincronia entre as listas de valores do domínio e as do banco | Escreve, antes de qualquer mudança, a cobertura que hoje não existe: para cada uma das quatro listas fixas do sistema — perfil de acesso, situação do registro, tipo de não conformidade e disposição da tratativa — compara os valores que o domínio conhece com os que o banco efetivamente gerou, exigindo conjuntos idênticos. Acrescenta a checagem de que os dois lados são intercambiáveis na verificação de tipos, e uma guarda negativa provando que um valor inventado não pertence a nenhum dos lados. Esta cobertura fecha um buraco anterior a esta correção: até aqui, divergir a lista do domínio da lista do banco não acusava em lugar nenhum — só apareceria como erro em produção. | 2026-07-21 11:38:40 | 2026-07-21 11:59:12 | 20min 32s |
| 2 | Domínio: listas fixas na mesma forma que o banco gera | Reescreve as quatro listas fixas do domínio na forma de objeto constante com o tipo derivado dele, que é exatamente a forma emitida pelo banco. Hoje o domínio usa uma construção de tipo fechado que o banco não reconhece, e por isso todo dado lido do banco é recusado na fronteira com as regras de negócio. Os valores, a quantidade de itens e a ordem permanecem idênticos — muda só a forma do tipo, não o conteúdo. O comentário do arquivo passa a registrar o motivo da escolha, para que ninguém "arrume" de volta e reabra a falha. | 2026-07-21 11:59:12 | 2026-07-21 12:00:05 | 53s |
| 3 | Web: consumo da lista de situações em consulta ao banco | Ajusta o único ponto em que uma lista fixa do domínio é passada direto para uma consulta ao banco: o banco exige uma lista modificável e o domínio entrega uma protegida contra alteração. Passa a entregar uma cópia no ponto de uso, mantendo a proteção do domínio intacta — quem precisa da lista solta é a consulta, e é lá que a cópia é feita. As três outras falhas de verificação de tipos, todas na fronteira entre banco e regras de negócio, deixam de existir sem que os arquivos sejam tocados. | 2026-07-21 12:00:05 | 2026-07-21 12:00:35 | 30s |
| 4 | Atualizar os reference docs | Refletir nos reference docs (.claude/commands/rnc-*.md) a nova forma das listas fixas do domínio, com o registro explícito de por que não voltar à forma anterior, e apontar onde a sincronia entre domínio e banco passa a ser verificada automaticamente. | 2026-07-21 12:00:35 | 2026-07-21 12:01:55 | 1min 20s |
| 5 | Validar tudo manualmente | Executar a bateria de testes dos três pacotes e a verificação de tipos, conferindo que os testes existentes passam sem nenhuma edição — é isso que prova que nada de comportamento mudou. Depois gerar o pacote de produção da web e a imagem do contêiner, que é o objetivo final desta correção. **Não há migração a aplicar nesta entrega** — o banco não muda. | — | 2026-07-21 12:41:27 | — |

---

## Resumo

**Tempo total:** 1h 2min 47s — de 2026-07-21 11:38:40 a 2026-07-21 12:41:27.
Implementação (etapas 1-4): 23min 15s. Validação manual (etapa 5): o restante.

**Concluídas:** 1 (testes), 2 (domínio), 3 (web), 4 (reference docs), 5 (validação manual).
**Pendente:** nenhuma.

Observações de execução:

- A auditoria de testes (`conferir-testes`) apontou três achados, todos corrigidos
  antes da implementação: `Object.keys(sessao)` conferido contra lista redigitada à
  mão (agora derivada de `keyof UsuarioSessao`), `expect(sessao.papel).toBe(doBanco.papel)`
  tautológico (trocado por confronto das duas fontes: `$Enums.Papel.X` vs `Papel.X`) e
  `UsuarioSelecionado` redigitado (agora `Pick<Usuario, …>` do modelo gerado).
- **Desvio do plano, deliberado:** o teste importa `$Enums` de `@rnc/db`, não de
  `@prisma/client` como o plano escrevia. Sob o node_modules estrito do pnpm o
  `@prisma/client` só existe em `packages/db/node_modules` — `apps/web` não o declara
  como dependência e o import não resolveria, nem no Vitest nem no `tsc`. O
  `packages/db/src/index.ts` reexporta o client gerado (`export * from '@prisma/client'`),
  então `@rnc/db` entrega os mesmos `$Enums`.
- **Risco registrado, resolvido na validação:** este é o único teste do monorepo que
  carrega o `@rnc/db` real (os outros oito fazem `vi.mock`). Num clone sem
  `prisma generate`, o stub do `@prisma/client` não exporta `$Enums` e o `PrismaClient`
  lança no construtor — os 7 testes falhariam no carregamento e o `tsc` acusaria TS2305.
  Corrigido com `"postinstall": "prisma generate"` em `packages/db/package.json`. Como o
  stage `deps` do `docker/Dockerfile.web` roda `pnpm install` copiando só os
  `package.json`, ele passou a copiar `packages/db/prisma` **antes** do install, senão o
  postinstall quebraria o build da imagem por não achar o schema.
- **Limite aceito conscientemente:** a comparação é contra o *client gerado*, não contra
  o `schema.prisma`. Quem editar o schema e não rodar `generate` continua verde. Não foi
  posto um `generate` no `pretest` porque o risco se autocorrige — `prisma migrate dev`
  já regenera, e não há caminho real de levar uma mudança de schema ao banco sem migrar.
  Documentado em `rnc-db.md`.
- O vermelho do TDD aparece em `pnpm --filter @rnc/web typecheck`, **não** em
  `vitest run`: os casos 1-4 e 7 já valiam antes (o defeito nunca foi de valor) e
  `expectTypeOf` é no-op em runtime.
- **Atrito de ambiente na validação (Windows):** o `prisma generate` falhou duas vezes
  com `EPERM` ao renomear `query_engine-windows.dll.node`. Causa: o `next dev` estava de
  pé e mantinha a DLL do query engine mapeada em memória. O `Ctrl+C` não bastou — a
  árvore do `pnpm dev` tinha 10 processos aninhados e o Next respawnava o server child;
  foi preciso `taskkill /PID <pnpm dev> /T /F`. Regra prática que fica: `generate`
  **antes** de `test`, e nunca com o dev server rodando.

---

## Resumo do que foi implementado

**O quê.** Os quatro enums do domínio (`Papel`, `StatusRnc`, `TipoNaoConformidade`,
`Disposicao`) em `packages/core/src/enums.ts` deixaram de ser `enum` do TypeScript e
passaram a `const` object `as const` + `type` derivado. Um teste novo,
`apps/web/test/enums-interop.test.ts`, passou a cobrar a sincronia entre o domínio e o
client do Prisma. `apps/web/app/actions/setores.ts` passou a espalhar a constante no
filtro (`in: [...STATUS_EM_ABERTO]`).

**Por quê.** O `pnpm -r typecheck` falhava e o `pnpm --filter @rnc/web build` não
concluía, o que impedia o build da imagem Docker (T1.3). `enum` do TypeScript é tipo
**nominal**; o client do Prisma emite união de literais. Como todo dado de usuário entra
pelo Prisma e sai tipado com o enum do core, os dois deixavam de casar em toda fronteira
banco → domínio: `lib/sessao.ts:102`, `app/actions/usuarios.ts:88` e
`app/(app)/usuarios/page.tsx:61`. Nada disso aparecia antes porque o client em
`node_modules` era o stub sem tipagem (`PrismaClient: any`), e o `next dev` não roda
typecheck bloqueante — o sistema subia em desenvolvimento com o build de produção
quebrado.

**Como.** A nova forma espelha **exatamente** o que o Prisma emite, então os dois tipos
viram a mesma união e a atribuição passa a valer nas duas direções. Os três erros de
nominalidade se resolveram **sem que os arquivos fossem tocados** e sem introduzir
nenhum `as` — a correção é de representação de tipo, não de valor: mesmos membros, mesmos
valores em runtime, mesma ordem de declaração. Nada gravado no banco muda de forma e
nenhuma migração foi necessária.

A garantia de exaustividade de `Record<StatusRnc, LadoDoCiclo>` em `estado/status.ts`
("acrescentar um membro sem classificá-lo quebra a compilação") permanece intacta:
`Record<união, T>` exige uma chave por membro exatamente como exigia para o enum.

**Cobertura.** `apps/web/test/enums-interop.test.ts`, 7 casos em dois níveis — runtime
(casos 1-4 comparam `Object.values` dos dois lados, com âncora de cardinalidade; caso 7 é
a guarda negativa, que impede dois conjuntos errados juntos de passarem) e tipo (casos 5
e 6, `expectTypeOf` **e** atribuição direta sem `as`, incluindo a montagem de `lerSessao()`
linha a linha). Os oito arquivos de teste existentes passaram **sem nenhuma edição** — é
essa ausência de edição que prova que nada de comportamento mudou. O teste mora em
`apps/web/test/` e não em `packages/core/test/` porque o `include` do tsconfig do core não
alcança os testes: as asserções de tipo não seriam checadas por ninguém.
