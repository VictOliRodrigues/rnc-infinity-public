# Política de segurança

## Reportar uma vulnerabilidade

Encontrou uma falha de segurança? **Não abra uma issue pública** — ela ficaria
visível para todo mundo antes de existir correção.

Use o **Private vulnerability reporting** do GitHub, na aba **Security** deste
repositório. É um canal privado entre você e o mantenedor.

Descreva o que conseguiu fazer, os passos para reproduzir e o impacto. Não há
SLA de resposta nem programa de recompensa: este é um projeto interno publicado
como referência, mantido sem equipe dedicada.

## Escopo

O que interessa aqui é o **código deste repositório** — sessão, assinatura
eletrônica, regra de visibilidade, server actions, migrations.

**Fora de escopo:** instâncias de terceiros rodando este código. Cada
implantação tem o próprio servidor, o próprio `.env` e os próprios segredos; um
problema de configuração numa instância é com quem a opera.

## O que não é vulnerabilidade

O repositório é público de propósito, e a segurança não depende de esconder o
código:

- **O algoritmo de sessão é conhecido.** Cookie `httpOnly` assinado com
  HMAC-SHA256; a força está no `SESSION_SECRET`, que fica no ambiente e nunca no
  repositório. O piso é 32 caracteres, verificado em runtime.
- **A política de senha e o rate limit são públicos.** Ver
  `packages/core/src/autenticacao/`.
- **Os valores em `.env.example` são placeholders.** `troque-por-...` não é
  segredo vazado — é o que você precisa substituir.

## Uso seguro

Antes de subir uma instância, siga o runbook do seu perfil
(`docs/deploy-coolify.md` para VPS pública, `docs/runbook-implantacao.md` para
LAN). Os dois cobrem geração de segredos, backup e o que fazer quando a senha do
admin se perde.
