---
description: Revisão de código para o Sistema de RNC (TypeScript, Next.js App Router, server actions, Prisma/PostgreSQL). Analisa correção, segurança, regras de negócio invioláveis e boas práticas. Use ao revisar mudanças, PRs ou antes de commitar.
---

# Code Reviewer — Sistema de RNC

Revisão focada no monolito Next.js do RNC: domínio puro (`packages/core`), dados (`packages/db`), web + server actions (`apps/web`).

## Quando usar

- Revisar mudanças antes do commit ou em PR
- Auditar qualidade e segurança
- Garantir que as regras invioláveis do escopo foram respeitadas

---

## Regras invioláveis do RNC (checar SEMPRE)

Estas vêm do escopo e são as que causam achado de auditoria se quebradas:

- [ ] **Autorização no servidor:** toda server action revalida papel + estado (matriz da seção 6), nunca confia só no cliente
- [ ] **Visibilidade na query:** o `where` restringe pelo critério de `@rnc/core` — o servidor nunca devolve RNC fora da visibilidade do usuário
- [ ] **Máquina de estados:** só transições permitidas; sem reabertura; estados terminais (EFICAZ/INEFICAZ/CANCELADA) sem saída
- [ ] **Assinatura imutável:** campo assinado não é editável; correção pós-assinatura só via fluxo do RGQ (justificativa + log)
- [ ] **`senhaHash` nunca sai** de nenhuma resposta/select de leitura de perfil
- [ ] **Argon2id** para hash e verificação de senha (não bcrypt/sha/plaintext)
- [ ] **Log de auditoria** gravado em toda ação sensível (login, criação, designação/redesignação, cada assinatura, edição pós-assinatura, cancelamento, alteração de usuário/setor); `LogAuditoria` é append-only
- [ ] **Sem delete físico:** Usuario/Setor inativados (`ativo=false`); RNC no máximo `CANCELADA`
- [ ] **Último RGQ:** inativar/rebaixar o último RGQ ativo é bloqueado
- [ ] **Numeração transacional:** número da RNC gerado dentro de `$transaction`, único `(ano, sequencial)`
- [ ] **Condicionais Zod:** `terceiroEnvolvido`, `disposicaoOutro`, `numeroRac` obrigatórios nas condições do escopo — validados pelo schema compartilhado, não ad hoc na UI
- [ ] **Datas/fuso:** `America/Sao_Paulo`, exibição `dd/mm/aaaa` via helper; `dataOcorrido` não futura nem posterior à abertura

---

## Correção & Lógica
- [ ] Faz o que deveria; bordas tratadas (null, array vazio, 0, datas-limite)
- [ ] Tratamento de erro correto e completo
- [ ] Sem off-by-one; `async/await` correto, sem race condition
- [ ] Transição de estado impossível é rejeitada, não ignorada

## Segurança (Next.js / server actions)
- [ ] Toda server action começa por autenticar (sessão do cookie) e autorizar
- [ ] Entrada validada com Zod no servidor, mesmo que a UI valide
- [ ] Sem dado sensível (senha, token, hash) em log ou resposta
- [ ] Cookie de sessão `httpOnly`; sessão expira em 8h de inatividade
- [ ] Rate limit no login e no modal de assinatura (5 erros / 15 min)
- [ ] Sem SQL injection (Prisma parametrizado; nada de `$queryRaw` com interpolação)
- [ ] Autorização presente em toda operação protegida — não só escondida na UI

## Performance
- [ ] Sem N+1 (usar `include`/`select` corretos)
- [ ] Índices usados nas consultas de lista (status, emitenteId, responsavelId, setores, `(ano, sequencial)`)
- [ ] Sem re-render desnecessário; `'use client'` só onde precisa
- [ ] Server Components por padrão; dado mínimo passado para Client Components

## Manutenibilidade
- [ ] Responsabilidade única; DRY; sem regra duplicada entre core e web
- [ ] Nomes descritivos; sem número/string mágicos
- [ ] Regra de domínio vive em `packages/core`, não espalhada na UI
- [ ] Código morto removido

## TypeScript
- [ ] Sem `any` sem justificativa; null checks respeitados
- [ ] Discriminated unions para estados; sem `as` desnecessário

## Testes
- [ ] Comportamento novo tem teste (Vitest), em `test/` fora de `src/`
- [ ] Cobre caminho feliz, borda e erro; transição permitida e proibida; visibilidade por papel
- [ ] Sem teste pulado sem explicação; nomes descritivos em pt-BR

---

## Anti-padrões comuns

### Server action sem autorização
```typescript
// ❌ confia no cliente / não revalida papel e estado
'use server';
export async function cancelarRnc(id: number, justificativa: string) {
  return prisma.rnc.update({ where: { id }, data: { status: 'CANCELADA' } });
}

// ✅ autentica, autoriza (papel + estado), valida, executa em transação, audita
'use server';
export async function cancelarRnc(input: unknown) {
  const sessao = await exigirSessao();                      // sem sessão -> erro
  const { id, justificativa } = cancelarSchema.parse(input); // Zod compartilhado
  const rnc = await prisma.rnc.findUniqueOrThrow({ where: { id } });
  transicao(rnc.status, 'CANCELAR', sessao.papel);          // rejeita se inválido
  return prisma.$transaction(async (tx) => {
    const atualizada = await tx.rnc.update({ where: { id }, data: { status: 'CANCELADA' } });
    await tx.logAuditoria.create({ data: { rncId: id, usuarioId: sessao.id, acao: 'CANCELAR', detalhe: { justificativa }, ip: sessao.ip } });
    return atualizada;
  });
}
```

### Vazamento de senhaHash
```typescript
// ❌ devolve o hash
return prisma.usuario.findUnique({ where: { id } });

// ✅ nunca retorna senhaHash
const { senhaHash: _omitido, ...rest } = await prisma.usuario.findUniqueOrThrow({ where: { id } });
return rest;
```

### Visibilidade filtrada no cliente
```typescript
// ❌ busca tudo e filtra na tela
const todas = await prisma.rnc.findMany();
return todas.filter((r) => podeVer(usuario, r));

// ✅ restringe na query com o critério do domínio
return prisma.rnc.findMany({ where: whereVisibilidade(usuario) });
```

### Editar campo assinado
```typescript
// ❌ sobrescreve assinatura sem fluxo de correção
data: { descricao: nova }

// ✅ campo assinado é imutável; correção só pelo RGQ com justificativa + log
if (rnc.assinadoEmitenteEm && sessao.papel !== 'RGQ') throw new Error('Campo assinado; correção só pelo RGQ');
```

---

## Formato de saída

Organize por prioridade:

### 🔴 Crítico (corrigir antes do merge)
Regra inviolável quebrada, vazamento de dado, falha de autorização, perda de histórico.

### 🟡 Aviso (deveria corrigir)
Performance, qualidade, tratamento de erro faltando, validação só no cliente.

### 🟢 Sugestão (considerar melhorar)
Legibilidade, padrão melhor, otimização menor.

### ✅ OK
Segue as boas práticas.

## Exemplo de comentário

```
🔴 Crítico — Falha de autorização
Arquivo: apps/web/app/actions/verificar-eficacia.ts, linha 12

A action grava ENCERRADA_EFICAZ sem checar o papel RGQ nem o estado
AGUARDANDO_VERIFICACAO. Revalide no servidor com a máquina de estados
de @rnc/core antes de gravar, e registre a assinatura no LogAuditoria.
```
