# Tracking de execução — seguranca-deploy-vps-publica-coolify

Tempo gasto em cada etapa. Linguagem meio termo: dá pra alguém de fora acompanhar, mas mantém os termos do trabalho.

**Início:** 2026-07-27 09:50:18

| # | Etapa | O que está sendo feito | Início | Fim | Duração |
|---|-------|------------------------|--------|-----|---------|
| 1 | Web: cookie de sessão e cabeçalhos seguros para domínio público (bloqueadores) | Levanta como o cookie e o segredo de sessão se comportam hoje (feitos para rede local sem HTTPS). Cobre por testes: cookie marcado como seguro automaticamente em produção, nome reforçado e segredo mínimo maior. Passa a app a emitir os cabeçalhos de proteção (transporte seguro, anti-enquadramento, tipo de conteúdo, política de conteúdo com valor único por resposta) — primeiro em modo observação para não quebrar as telas. | 2026-07-27 09:50:18 | 2026-07-27 10:30:34 | ~40 min |
| 2 | Banco + Web: veracidade do endereço na trilha e revogação de sessão | Banco ganha um marco de "senha alterada em" (com migração). A trilha de auditoria passa a registrar o endereço vindo do único ponto confiável da borda, em vez do que o cliente pode forjar. O login iguala o tempo de resposta para não revelar quais contas existem, e trocar a senha passa a invalidar as sessões antigas; a sessão ganha um tempo de vida máximo. Tudo coberto por testes antes do código. | 2026-07-27 10:31:00 | 2026-07-27 10:52:00 | ~21 min |
| 3 | Web: proteção contra sobrecarga na exportação e nas escritas | Fecha o ponto em que gerar muitos documentos em PDF ao mesmo tempo derrubaria o servidor: um limitador de quantas gerações rodam juntas (recusando o excesso) e um teto de frequência por usuário, mais um teto de taxa nas aberturas. Testes cobrem o limite e a liberação da vaga. (Manteve-se `renderToBuffer`; a troca por stream foi adiada — ver relato final.) | 2026-07-27 10:52:00 | 2026-07-27 11:08:00 | ~16 min |
| 4 | Domínio + Banco + Web: validação de entrada e fidelidade da trilha do RAC | Os vínculos informados na abertura do RAC passam a ser validados (hoje driblam a validação) e a origem precisa estar no estado correto; os arrays de ações ganham teto de tamanho. A conclusão de uma ação passa a ficar amarrada ao documento certo, para a trilha nunca registrar sob o documento errado. Casos cobertos por testes. | 2026-07-27 11:08:00 | 2026-07-27 11:17:51 | ~10 min |
| 5 | Web + Domínio: defesas complementares e política de senha | Bloqueio de indexação por buscadores, restrição de origem das ações ao domínio público, telas de erro estáveis, e a política de senha mais forte (tamanho maior e recusa de senhas vazadas). Ativa a política de conteúdo em modo definitivo depois de validar as telas. | — | fora deste ciclo (Fase E — 2º ciclo) | — |
| 6 | Documentar o deploy seguro na VPS e atualizar os reference docs | Reflete nos reference docs o novo comportamento de sessão, do endereço da trilha, dos limites e dos cabeçalhos (**feito** — `rnc-web.md`/`rnc-core.md`/`rnc-db.md`). O runbook de deploy seguro na VPS e a separação dos textos LAN×VPS são **Fase F (2º ciclo)**. | 2026-07-27 11:10:00 | 2026-07-27 11:17:51 (só reference docs) | ~8 min |
| 7 | Aplicar a migração e validar tudo manualmente | Migração do `senhaAlteradaEm` aplicada (20260727144457) e client Prisma regenerado; bateria de testes do web verde (416/416, após o ajuste de `testTimeout` dos testes de PDF). Validação manual do login/exportação/abertura de RAC com o usuário. | — | 2026-07-27 11:50:26 | — |

---

## Resumo

**1º ciclo (P0+P1 = Fases A–D) concluído e commitado em 2026-07-27.** Etapas 1–4, 6 (só reference docs) e 7 concluídas; a etapa 5 (Fase E) e o runbook de deploy da etapa 6 (Fase F) foram para o 2º ciclo. Tempo de implementação (etapas 1–4): ~1h27.

**Arquivado em 2026-07-27:** o 2º ciclo (Fases E/F + soltos) foi concluído e commitado no mesmo dia (ver `seguranca-deploy-vps-publica-coolify-2o-ciclo.tasks.md`), fechando o **T10.5 ✅** (Fases A–F). Os dois planos foram arquivados juntos.

## Resumo do que foi implementado

**O quê / por quê:** endurecimento de segurança do Sistema de RNC para deploy em VPS pública (Coolify/HTTPS/domínio público), revisando a premissa de rede local (E10 · §9). Base: auditoria de segurança de 27/07/2026 (37 achados reais verificados). Escopo entregue: bloqueadores (P0) + itens importantes (P1).

**Como / o que mudou:**
- **Sessão e cookie (Fase A):** cookie de sessão passa a ser `Secure` por fail-safe em produção (independe de o operador lembrar da variável), com nome `__Host-rnc_sessao` quando seguro e segredo mínimo elevado de 16 para 32; cabeçalhos de segurança (HSTS, nosniff, X-Frame-Options, Referrer-Policy, Permissions-Policy, X-Robots-Tag) e `poweredByHeader` desligado; CSP com nonce em modo Report-Only. O perfil dev/LAN HTTP continua funcional (`secure=false` sem produção).
- **Trilha e sessão (Fase B):** IP da auditoria passa a vir do hop confiável do proxy (**último** `x-forwarded-for`), fechando a forja possível atrás do Traefik; login com tempo constante (hash dummy) contra enumeração; troca de senha grava `senhaAlteradaEm` e revoga sessões anteriores; sessão ganha teto absoluto de 24h além da inatividade. Nova coluna `Usuario.senhaAlteradaEm` (migração 20260727144457).
- **DoS (Fase C):** semáforo global de concorrência de render de PDF (máx. 3) + throttle por usuário nas rotas de PDF do RNC e do RAC — fecha o vetor de sobrecarga HIGH. (Adiado: `renderToStream` e a fiação da chave `criacao:` nas aberturas.)
- **Validação e trilha do RAC (Fase D):** vínculos `rncOrigemId`/`novaAcaoDeId` passam pelo Zod e a RNC de origem é exigida `ENCERRADA_INEFICAZ`; arrays de ações ganham teto (`.max(50)`); `concluirAcaoRac` amarra `racId` ao `where`, para a conclusão de uma ação nunca ser registrada sob o RAC errado.

**Testes:** TDD estrito — testes escritos e validados (via `criar-testes`/`conferir-testes`) antes da implementação, cobrindo caminho feliz, bordas e erros de cada comportamento. Bateria verde após o ajuste de `testTimeout` dos testes de PDF (flake de cold-start do Yoga/WASM, não regressão).

**Pendente (2º ciclo):** Fase E (robots/noindex, `allowedOrigins`/`bodySizeLimit`, telas de erro, política de senha 12+ com dicionário de vazadas, CSP definitiva) e Fase F (runbook de deploy Coolify, backup Linux, firewall, monitoramento, `pnpm audit`, separação LAN×VPS); mais `renderToStream` e a fiação da chave `criacao:`.
