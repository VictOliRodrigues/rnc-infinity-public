# Tracking de execução — e12-rac-plano-verificacao-saida

Tempo gasto em cada etapa. Linguagem meio termo: dá pra alguém de fora acompanhar, mas mantém os termos do trabalho.

**Início:** 2026-07-23 12:39:09

| # | Etapa | O que está sendo feito | Início | Fim | Duração |
|---|-------|------------------------|--------|-----|---------|
| 1 | Domínio: ciclo de vida completo do RAC, coberto por testes | Fecha o ciclo do RAC no domínio puro. Levanta-se o fluxo atual (o RAC hoje entra em verificação e para) e escrevem-se primeiro os testes: verificação que aprova ou reprova (com o desdobramento eficaz/ineficaz), cancelamento com justificativa em qualquer etapa não encerrada, e a conclusão de uma ação do plano pelo responsável dela (que não muda o estado do documento). Entram também a partição "em aberto / encerrado" que sustenta o cancelamento, as validações de cada formulário, os novos grupos do sino (a fila de verificação do RGQ e as ações em aberto de cada responsável) e o vocabulário do log de auditoria do RAC. As varreduras que amarram "o que a tela mostra" a "o que o servidor autoriza" são recontadas para as ações novas. | 2026-07-23 12:39:09 | 2026-07-23 13:07:00 | ~28 min |
| 2 | Banco: trilha de auditoria do RAC e as escritas que faltavam | Primeiro o vínculo do log de auditoria com o RAC: campo novo, migração e índice — sem mexer na imutabilidade, que já cobre a tabela inteira. Depois as escritas de estado: verificação/encerramento, cancelamento, conclusão de ação e a abertura da nova ação encadeada, cada uma com guarda contra concorrência e deixando trilha na mesma transação. As escritas do tratamento que antes não registravam nada passam a registrar. | 2026-07-23 13:07:00 | 2026-07-23 13:14:00 | ~7 min |
| 3 | Web: verificação, cancelamento, plano de ação e nova ação | As ações de servidor com autorização por papel/pessoa e validação: verificação (só o RGQ, com assinatura e confirmação de que é irreversível), cancelamento (só o RGQ, com justificativa, sem assinatura) e conclusão de ação (só o responsável da linha). As telas correspondentes, o acompanhamento do plano inteiro no detalhe com o carimbo de quem concluiu cada ação, o desfecho em destaque quando o RAC encerra, e a abertura da nova ação já vinculada ao RAC reprovado. O sino passa a somar as filas novas. | 2026-07-23 13:14:00 | 2026-07-23 13:27:00 | ~13 min |
| 4 | Web: exportação do RAC em PDF (FOR 005) | Reproduz o formulário aprovado em PDF gerado no servidor: os campos 1 a 10, as formas de detecção, o plano de ação e o rodapé de versão, com os carimbos de assinatura (responsável do processo e RGQ) no lugar das linhas. Respeita a visibilidade e exporta mesmo o RAC ainda parcial. | 2026-07-23 13:27:00 | 2026-07-23 13:30:00 | ~3 min |
| 5 | Atualizar os reference docs | Refletir nos reference docs (.claude/commands/rnc-*.md) o ciclo de vida completo do RAC, a matriz de permissões, os grupos de pendência e as ações de auditoria novas, o campo de vínculo do log, e o PDF do FOR 005 — para que próximos trabalhos tenham o contexto correto. | 2026-07-23 13:30:00 | 2026-07-23 13:34:32 | ~5 min |
| 6 | Aplicar a migração e validar tudo manualmente | Rodar a migração no banco local, executar a bateria de testes e validar visualmente o caminho feliz e as bordas: verificar aprovando e reprovando, encadear uma nova ação, cancelar, marcar ações concluídas e exportar o PDF. | — | 2026-07-23 13:50:24 (parcial) | — |

---

## Resumo

**Tempo total (blocos 1–5):** ~56 min (2026-07-23 12:39:09 → 13:34:32).

**Concluído (blocos 1–5):** domínio (partição de status, matriz/transições
completas, schemas de verificação/cancelamento/conclusão, grupos de pendência,
vocabulário de auditoria), banco (`LogAuditoria.racId` + relação + índice, todas as
escritas do RAC agora com trilha, `verificarRac`/`cancelarRac`/`concluirAcaoRac`),
web (actions, telas de verificação/cancelamento, plano de ação com "Concluir" por
linha, faixa de desfecho, Nova Ação encadeada, PDF FOR 005) e reference docs.
Testes escritos primeiro (TDD); os três pacotes passam `tsc`, `eslint` e `prettier`.

**Testes (bloco 6, parcial):** as três suítes rodaram e passaram no momento do
commit — `@rnc/core` 337, `@rnc/db` 69, `@rnc/web` 378 (todas com mock, sem tocar
o banco). A correção do teste `historico-rnc.test.ts` (rótulos dos 7 membros de
auditoria do RAC, contagem 18 → 25) entrou junto.

**Pendente (bloco 6):** o usuário ainda **gera e aplica a migração**
(`pnpm --filter @rnc/db prisma migrate dev --name log_auditoria_rac`) — o
`schema.prisma` já tem a coluna `LogAuditoria.racId`, mas o arquivo de migração
não foi gerado — e valida manualmente o caminho feliz e as bordas (verificar
aprovando/reprovando, encadear Nova Ação, cancelar, concluir ações, exportar o PDF).

---

## Resumo do que foi implementado

**O quê / por quê.** Fecha o ciclo de vida do RAC — verificação, encerramento,
saída e exportação — completando o módulo iniciado em E11 (que parava na entrada em
verificação).

**Domínio (`packages/core`).** Partição de status `STATUS_RAC_EM_ABERTO` /
`_ENCERRADOS` (base da guarda de cancelamento "qualquer não encerrado", §9); ações
`VERIFICAR`/`CANCELAR`/`CONCLUIR_ACAO` e transições `VERIFICAR_EFICAZ`/
`VERIFICAR_INEFICAZ`/`CANCELAR` (5 no total; `CONCLUIR_ACAO` marca a linha do plano
e **não** move o RAC); schemas Zod de verificação e conclusão; grupos de pendência
`MINHAS_ACOES` e `VERIFICACAO`; +7 ações de auditoria do RAC (25 no total).

**Dados (`packages/db`).** `LogAuditoria.racId` + relação + índice; `criarRac` e as
duas etapas do tratamento passam a deixar trilha (fim do "criarRac sem trilha");
novos `verificarRac`, `cancelarRac` (guarda pela partição) e `concluirAcaoRac`
(guarda fina em `racAcao.updateMany`, sem mexer em `Rac.status`) — cada um com
guarda otimista e trilha na mesma transação.

**Web (`apps/web`).** Actions de verificação e conclusão de ação (autorização pela
matriz do core + Zod compartilhado); telas de verificação/cancelamento/conclusão,
faixa de desfecho no detalhe, acompanhamento do plano com "Concluir" por linha,
Nova Ação encadeada (`?novaAcaoDe`); PDF do FOR 005 (campos 1 a 10, formas de
detecção, rodapé, carimbos de assinatura), respeitando a visibilidade; `historico-
rnc.ts` traduz as 7 ações novas do RAC.

**Como / cobertura.** TDD estrito — testes escritos e auditados (sem asserção
hardcodada) antes da implementação, na ordem domínio → dados → web. Reference docs
(`rnc-core.md`, `rnc-db.md`, `rnc-web.md`) atualizados. Fora de escopo, por decisão
confirmada: `CORRIGIR` (pós-assinatura) e redesignação do responsável pelo processo
do RAC — nenhum subtask do E12 os lista.
