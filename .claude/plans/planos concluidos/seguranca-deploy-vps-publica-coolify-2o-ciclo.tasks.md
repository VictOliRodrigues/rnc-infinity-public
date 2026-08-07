# Tracking de execução — seguranca-deploy-vps-publica-coolify-2o-ciclo

Tempo gasto em cada etapa. Linguagem meio termo: dá pra alguém de fora acompanhar, mas mantém os termos do trabalho.

**Início:** 2026-07-27 13:14:44

| # | Etapa | O que está sendo feito | Início | Fim | Duração |
|---|-------|------------------------|--------|-----|---------|
| 1 | Domínio: política de senha mais forte | Eleva o tamanho mínimo da senha e passa a recusar senhas muito comuns/vazadas por um dicionário local injetável, mantendo a regra pura e testável; a senha temporária sobe para preservar a folga. Casos cobertos por testes antes do código. | 2026-07-27 13:41:03 | 2026-07-27 13:43:25 | ~2 min |
| 2 | Web: aplicar a política de senha na troca | A tela de troca de senha passa a checar o dicionário no servidor (autoridade), com o texto de ajuda alinhado ao novo critério, sem carregar o dicionário para o cliente. | 2026-07-27 13:48:31 | 2026-07-27 13:50:40 | ~2 min |
| 3 | Web: política de conteúdo testável e com corte por configuração | Extrai a política de conteúdo (CSP) para uma função pura e testável e governa o corte de "só observa" para "bloqueia de fato" por uma configuração reversível sem novo build; a promoção de HTTP para HTTPS entra só no perfil público. Testes cobrem o formato e o interruptor. | 2026-07-27 13:50:40 | 2026-07-27 13:56:20 | ~6 min |
| 4 | Web: restrição de origem, teto de corpo e telas de erro estáveis | Fixa a origem aceita das ações ao domínio público e o teto de tamanho do corpo; adiciona bloqueio de indexação por buscadores e telas de erro (404 e falha geral) estáveis, sem vazar detalhe interno. | 2026-07-27 13:56:20 | 2026-07-27 14:00:30 | ~4 min |
| 5 | Web: teto de taxa nas aberturas de RNC/RAC | Aplica um teto de frequência de criação por usuário (barra rajada de aberturas antes do trabalho caro, e não zera no sucesso), com a mensagem de bloqueio voltando ao formulário. A troca da geração de PDF por streaming foi avaliada e descartada (enfraqueceria o limitador). Casos cobertos por testes. | 2026-07-27 14:00:30 | 2026-07-27 14:04:10 | ~4 min |
| 6 | Config e cadeia de suprimentos: versão, imagem e verificação de dependências | Sobe o piso da versão do framework acima da correção de segurança conhecida, fixa a imagem base por identidade exata (digest como placeholder honesto, a preencher no go-live — máquina sem Docker) e adiciona um portão de CI que barra o merge em falhas altas/críticas de dependência. Teste trava o piso de versão. | 2026-07-27 14:17:03 | 2026-07-27 14:21:30 | ~4 min |
| 7 | Operação: runbook de deploy seguro na VPS e backup Linux | Escreve o roteiro de publicação segura na VPS (borda com HTTPS forçado e limites, banco privado, segredos no cofre, firewall do servidor) e um backup Linux cifrado e enviado para fora, com ensaio de restauração; separa nos textos existentes o perfil de rede local do perfil público. | 2026-07-27 14:21:30 | 2026-07-27 14:26:23 | ~5 min |
| 8 | Atualizar os reference docs | Reflete nos reference docs a política de senha, a política de conteúdo com corte por configuração, a restrição de origem, o teto de taxa e a decisão de descartar o streaming; aponta o novo runbook como fonte de verdade do perfil público. | 2026-07-27 14:04:10 | 2026-07-27 14:26:23 | ~3 min (E-2..soltos) + cross-link do deploy (Fase F) |
| 9 | Aplicar e validar tudo manualmente | Bateria de testes executada e verde (validada pelo usuário); troca de senha, telas de erro e aberturas conferidas. Sem migração nesta rodada. O ensaio do corte da CSP (Report-Only→enforce) fica para o ambiente Coolify. | — | 2026-07-27 14:41:27 | — |

---

## Resumo

**Tempo total (implementação):** ~1h11 (início 13:14:44 → fim do bloco F 14:26:23),
incluindo escrita dos testes (`criar-testes`) e auditoria (`conferir-testes`).

**Concluído (blocos 1–8):** política de senha (domínio + web), CSP testável com
corte por env, restrição de origem + teto de corpo + telas de erro, teto de taxa
`criacao:` em RNC/RAC, supply chain (piso do `next`, CI com `pnpm audit`, digest
placeholder), runbook `deploy-coolify.md` + backup offsite cifrado + banners LAN×VPS,
e reference docs (`rnc-core.md`/`rnc-web.md`). TDD mantido; testes não foram
executados aqui (proibido).

**Validação (bloco 9):** bateria de testes executada e verde pelo usuário; troca de
senha, telas de erro e aberturas conferidas. **Commitado em 27/07/2026** (2º ciclo
inteiro, por escopo, 9 commits) e **T10.5 fechado ✅** no backlog (Fases A–F). Plano
arquivado com este `.tasks.md`.

**Pendente — só go-live (execução no servidor, fora de código):** preencher o
**digest real** da base em `docker/Dockerfile.web` (placeholder `PREENCHER_NO_GOLIVE`;
passo 4 do `deploy-coolify.md`) e executar o runbook Coolify (firewall, certificado,
seed, backup + drill de restore, e o corte da CSP para enforce após observar o
Report-Only). Mora na E10 operacional (junto de T10.1/T10.3/T10.4), não em código.
