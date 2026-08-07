# Tracking de execução — e8-auditoria-e-correcao-pos-assinatura

Tempo gasto em cada etapa. Linguagem meio termo: dá pra alguém de fora acompanhar, mas mantém os termos do trabalho.

**Início:** 2026-07-22 10:17:36
**Fim (blocos 1 a 6):** 2026-07-22 11:11:57 — **54 min**

> Os blocos 1 a 6 rodaram em sequência contínua, numa passada só. Só os dois
> extremos da execução foram carimbados com o relógio; não há marca individual
> por bloco, e inventar uma seria pior que não ter — a coluna abaixo registra
> "concluído" em vez de um horário fabricado. O total medido é o da janela acima.

| # | Etapa | O que está sendo feito | Início | Fim | Duração |
|---|-------|------------------------|--------|-----|---------|
| 1 | Domínio: vocabulário do log de auditoria e a nova permissão de correção | Levanta as ações que o sistema precisa registrar (login, abertura, designação, cada assinatura, cancelamento, correção, mudanças de usuário e de setor) e escreve os testes antes do código. Entrega a regra pura que compara o valor anterior com o novo e monta o registro de "antes e depois", mais a guarda que impede qualquer senha de entrar nesse registro. Acrescenta à matriz de permissões a ação de corrigir, liberada só para a Gestão da Qualidade e válida em qualquer situação do documento — inclusive nos já encerrados, que é onde ela importa. Fecha com a validação da correção: justificativa obrigatória e a lista de campos que podem ser corrigidos em cada seção. | 2026-07-22 10:17:36 | concluído | — |
| 2 | Banco: gravação do log junto com cada escrita e a garantia de que ele não pode ser alterado | Cria o ponto único que insere no log e transforma as cinco escritas de RNC em operações atômicas: o registro só nasce se a gravação de fato aconteceu, e some junto se ela for desfeita. Acrescenta a gravação da correção. Escreve a migração que instala no próprio banco a recusa a qualquer alteração ou exclusão de linha do log — a garantia que o auditor consegue verificar sem ler código. Nenhum campo novo entra no modelo de dados. | contíguo | concluído | — |
| 3 | Web: registro das ações do fluxo de RNC e dos cadastros | Liga o log nos doze pontos que estavam marcados no código desde as épicas anteriores: entrada no sistema, troca de senha, abertura, designação e redesignação, tratativa, verificação, cancelamento, e as mudanças de usuários e setores. Cada registro guarda quem fez, de onde (endereço de rede), quando e o que mudou — com os nomes das pessoas junto dos identificadores, para o histórico continuar legível anos depois. Falha esperada (senha recusada, situação mudada, formulário inválido) não vira registro. | contíguo | concluído | — |
| 4 | Web: linha do tempo do documento | Entrega a leitura do histórico com a mesma regra de visibilidade do documento aplicada na consulta — quem enxerga a RNC enxerga a trilha dela, e nada de outra RNC aparece por engano. Traduz cada evento numa frase em português e desenha a linha do tempo abaixo das seções do detalhe, no lugar onde a marcação de pendência esperava desde a listagem. Documento antigo, sem registros, mostra o estado vazio em vez de erro. | contíguo | concluído | — |
| 5 | Web: correção pós-assinatura e marcação do campo corrigido | Entrega a tela de correção, restrita à Gestão da Qualidade: os campos das seções já assinadas vêm preenchidos, a justificativa é obrigatória e a confirmação avisa que a correção fica registrada. A ação do servidor confere permissão, descarta o que não é corrigível, compara valor por valor e recusa envio sem mudança nenhuma. No detalhe, o botão de corrigir passa a aparecer também no documento encerrado, e cada campo alterado ganha uma marca textual — derivada do próprio histórico, sem campo novo no banco. | contíguo | concluído | — |
| 6 | Atualizar os reference docs | Refletir nos reference docs (.claude/commands/rnc-*.md) as ações auditadas e o formato do registro, a nova permissão de correção e o que ela nunca alcança, a extensão da regra de visibilidade à consulta do histórico, e a garantia de imutabilidade em duas camadas — para que próximos trabalhos tenham o contexto correto. | contíguo | 2026-07-22 11:11:57 | — |
| 7 | Aplicar a migração e validar tudo manualmente | Rodar no banco local a migração pendente da épica anterior e a nova migração de imutabilidade, executar a bateria de testes dos três pacotes e validar visualmente: percorrer o fluxo completo, conferir a linha do tempo nos três perfis, corrigir um campo e ver a marca aparecer, e tentar alterar o log direto no banco para confirmar que é recusado. | — | 2026-07-22 12:01:05 | — |

---

## Resumo

**Tempo total (blocos 1 a 6):** 54 minutos — de 10:17:36 a 11:11:57 em 22/07/2026.

**Concluídos:** blocos 1 a 6. Domínio, banco, web (log, histórico, correção) e os
três reference docs. Verificação automática que coube nesta sessão: `typecheck`
dos três pacotes e `eslint` no repositório inteiro, os dois limpos (o único erro
de lint que sobra é de `apps/web/next-env.d.ts`, arquivo **gerado** pelo Next e
ignorado pelo git — preexistente e fora do alcance da épica).

**Bloco 7 — concluído fora da sessão**, em 22/07/2026 12:01:05, que é o momento
do commit. Ele é manual por contrato: nenhuma migração e nenhum teste foi
executado pelo agente, e o commit só foi pedido depois de a validação ter sido
feita. Fazia parte dele o **débito de E7**: a migration `cancelamento_rnc` nunca
chegara a ser gerada, e as três colunas de cancelamento estavam no
`schema.prisma` sem migration correspondente.

**Desvio registrado:** o plano dizia que a varredura `podeExecutar ×
acoesDisponiveis` passaria a ter **29 permitidos**. A conta certa é **27** — e é
a do próprio plano, que diz "12 permitidos a mais" sobre uma base de 15. O número
29 veio de somar os 12 sobre os 17 da *outra* varredura (`transicao ×
podeExecutar`), que continua em 216/17 e não muda em E8. O teste e os reference
docs registram 27, com a conta aberta caso a caso.

---

## Resumo do que foi implementado

**Backlog entregue:** E8 · T8.1 (log de auditoria), T8.2 (histórico no detalhe) e
T8.3 (correção pós-assinatura). Com isso a **fase 4 fecha** — E7 e E8 concluídas,
e o sistema passa a substituir o papel.

### Por que a épica existia

O `LogAuditoria` estava no schema desde a T1.2 e **nunca fora escrito**. O backlog
avisava que "E8 começa junto com E4 — o log precisa nascer com as primeiras ações,
não ser retrofitado depois", e foi exatamente o que aconteceu: cada épica seguinte
deixou o ponto de inserção marcado em comentário, somando **12 marcas
`TODO(T8.1)`** vivas no repositório, mais o `TODO(T8.2)` no detalhe e o gancho de
T8.3 na docstring de `garantirNaoAssinado`. Essas marcas não eram lembrete — já
tinham fixado decisões (log dentro da transação, senha nunca na camada de dados,
`designadoPorId` nunca vindo do cliente), e a execução as cumpriu em vez de
rediscutir.

### O que foi entregue

**Domínio (`packages/core`).** Módulo `auditoria/` novo: `AcaoAuditoria` com 18
membros, cada um derivado da lista nominal de §9; `alteracoes()` comparando
marcação múltipla como **conjunto** (as caixas do FOR 004 não têm ordem) e data
por instante, gravada em ISO; e `garantirSemSegredo()` que **lança** ao encontrar
chave de senha ou hash, inclusive aninhada — vazamento silencioso num jsonb
append-only é irreversível por construção. `schemas/correcao.ts` novo, com a
justificativa obrigatória de §6 e `camposCorrigiveis()`. E `AcaoRnc.CORRIGIR`
entrou na matriz de `estado/acoes.ts` para o RGQ nos **seis** status.

**Dados (`packages/db`).** `src/auditoria.ts` como ponto único de inserção, com o
cliente por parâmetro para servir dentro e fora de transação. As cinco escritas de
`src/rnc.ts` passaram a rodar em `$transaction` e só gravam log quando a guarda
otimista confirmou (`count === 1`) — o log conta o que aconteceu, não o que foi
tentado. Entrou `corrigirRnc()`. A migration `log_auditoria_append_only` é **SQL
escrito à mão** (não há diff que o Prisma gere): função `plpgsql` mais trigger
`BEFORE UPDATE OR DELETE`, e bloqueio de `TRUNCATE`. **Nenhuma coluna, enum ou
índice novo** — `schema.prisma` ficou intocado.

**Web (`apps/web`).** As 12 marcas saíram: `lib/auditoria.ts` extrai o IP do
proxy, e as sete actions registram os 18 eventos. `lib/consulta-auditoria.ts`
virou a única leitura de `prisma.logAuditoria`, com a visibilidade no `where` por
filtro de relação. O detalhe ganhou a linha do tempo, a tela de correção e a marca
`(corrigido)` em cada campo alterado.

### Como, e as decisões que sustentam a entrega

Quatro decisões foram tomadas com o usuário antes de planejar:

1. **O histórico é visto por quem enxerga a RNC**, não só pelo RGQ — §5.8 põe o
   histórico dentro do detalhe sem qualificar perfil.
2. **Imutabilidade garantida no banco**, com trigger, além do código: é a garantia
   que o auditor verifica sem ler código.
3. **A correção não pede senha** — §4 lista três assinaturas e §6 pede aqui
   "justificativa, gera log". Mesma decisão já tomada no cancelamento em E7.
4. **`solucaoAdequada` não é corrigível** — trocar a resposta mudaria o desfecho
   gravado e seria reabertura pela porta dos fundos (§3).

A mudança de regra mais relevante: **"estado terminal não aceita ação de ninguém"
deixou de ser verdade literal** e virou "não aceita ação **de fluxo**". §6 é
explícito ao exigir estado *qualquer* para editar após assinatura, e é justamente
na RNC encerrada que a correção importa — não sobra outro caminho de escrita.
`CORRIGIR` é a única ação da matriz que **não é transição**, então `AcaoTransicao`
não mudou.

Duas decisões nasceram na execução: a migration também bloqueia `TRUNCATE` (que
não dispara trigger de linha), e o Argon2id saiu de dentro das transações de
`criarUsuario`/`resetarSenha`, porque segurar lock durante centenas de ms de CPU
é contenção à toa.

### Cobertura de testes

Sete arquivos novos e nove ampliados, escritos **antes** da implementação. O que
eles ancoram, além do caminho feliz: a guarda otimista negando log (`count === 0`
não grava **nada**), a ausência de senha em todo `detalhe`, a visibilidade do
histórico com um caso que enxerga e um que não **para cada um dos três perfis**, e
a varredura `podeExecutar × acoesDisponiveis` em 216 casos com 27 permitidos e 189
negados em números literais — nunca derivados do `length` das listas iteradas.

### Limitação conhecida, registrada e não corrigida

Quando a correção retira um tipo que exigia cliente/fornecedor, o schema descarta
`terceiroEnvolvido` e a action só grava o que recebe — **o valor antigo permanece
no banco** em vez de virar `null`. Corrigir exigiria escrever `null` explicitamente,
o que o plano não previa. Fica anotado para quem passar por aqui.
