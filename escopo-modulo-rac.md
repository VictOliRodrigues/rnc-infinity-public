# Escopo — Módulo RAC (Registro de Ação Corretiva)

**Base documental:** FOR 005 — Ver.01 (Infinity System)
**Versão:** 1.5 — estende o Sistema de RNC v1.0
**Data:** 22/07/2026

---

## 1. Objetivo e relação com o RNC

Digitalizar o formulário FOR 005 dentro do sistema que já existe, cobrindo o ciclo de ação corretiva da ISO 9001 (item 10.2): da detecção da não conformidade à verificação de eficácia da ação que impede a reincidência.

O RAC **não substitui o RNC nem depende dele para existir**. São dois instrumentos com propósitos diferentes:

| | RNC (FOR 004) | RAC (FOR 005) |
|---|---|---|
| Trata de | A não conformidade e a **contenção** | A **causa raiz** e a ação que evita voltar |
| Analogia | Estancar o sangramento | Descobrir e tratar a doença |
| ISO 9001 | 8.7 (saída não conforme) | 10.2 (ação corretiva) |
| Nasce de | Qualquer colaborador | Só o RGQ abre |

Um RAC pode ser aberto **a partir de um RNC** (quando a solução do RNC se mostra insuficiente) ou **diretamente**, sem RNC nenhum — porque nem toda ação corretiva vem de uma saída não conforme registrada. O próprio FOR 005 deixa isso explícito no campo "Forma de Detecção", que lista auditoria, análise de desempenho e processo como origens possíveis, ao lado do registro de saídas não conformes.

---

## 2. O que é reaproveitado

O RAC **não é um projeto novo**. Toda a fundação da v1 é reusada sem alteração:

- Login, sessão, troca e reset de senha
- Assinatura eletrônica (confirmação de senha + carimbo de nome/usuário/data)
- Cadastro de usuários e setores, e os três perfis (Comum / Líder de setor / RGQ)
- Log de auditoria (passa a registrar também os eventos do RAC)
- Padrão de lista, filtros, coluna "Parado há" e modal de pendências
- Geração de PDF, Docker, backup

O trabalho novo é quase todo **domínio**: a entidade RAC, seu ciclo de vida, o vínculo com o RNC, o plano de ações e a análise de causa raiz. Nenhuma tela da v1 é reescrita — a de verificação do RNC ganha um ajuste (seção 8), e o resto é adição.

---

## 3. Papéis no RAC

Nenhum perfil novo é criado. O RAC introduz um papel **por registro** (não global), do mesmo jeito que o "responsável da tratativa" funcionava no RNC:

| Papel no RAC | Quem é | O que faz |
|---|---|---|
| **RGQ** | O admin de sempre | Abre o RAC, designa o responsável pelo processo, faz a verificação final (campo 10), encerra ou cancela |
| **Responsável pelo Processo** | Um usuário designado pelo RGQ em cada RAC | Preenche o tratamento: descrição, abrangência, ação imediata, análise, causa raiz e ações corretivas. Assina |
| **Responsável por uma ação** | Usuário apontado em cada linha do plano | Marca a própria ação como concluída |

O "Responsável pelo Processo" e os "Responsáveis por ação" são qualquer usuário ativo, escolhidos na hora. Continua valendo a regra de que podem existir vários RGQ, todos equivalentes.

---

## 4. Ciclo de vida do RAC

```
     [RGQ abre — direto ou a partir de um RNC reprovado]
                   │
                   ▼
                ABERTO
      (forma de detecção · descrição da NC · abrangência ·
       responsável pelo processo designado)
                   │
         [Responsável pelo Processo trata]
                   │
                   ▼
            EM TRATAMENTO ──────────────────► CANCELADO
             │                                (RGQ, com justificativa)
             │  campo 3 · ação imediata
             │  campo 4 · a ação imediata foi eficaz?  (Sim/Não — registro)
             │  campo 5 · causa raiz
             │  campo 6 · ações corretivas
             │  campos 7·8·9 · desdobramentos
             │                (riscos, outros processos, mudanças)
             │
       [Responsável pelo Processo assina]
                   │
                   ▼
         AGUARDANDO VERIFICAÇÃO
                   │
        [RGQ verifica — campo 10: implementação + eficácia]
             ┌─────┴─────┐
      Eficaz ▼           ▼  Não eficaz → abre Nova Ação
   ENCERRADO         ENCERRADO
   (EFICAZ)          (INEFICAZ) ──── gera novo RAC vinculado ────┐
                                                                  │
                          (o novo RAC entra como ABERTO) ◄────────┘
```

**Não há desvio no campo 4.** O texto impresso no FOR 005 sugere que a causa raiz e as ações corretivas só são preenchidas quando a ação imediata não foi eficaz. **Está errado** e foi corrigido pela Qualidade (05/08/2026): **todo RAC determina a causa raiz (campo 5) e propõe ações corretivas (campo 6)**. Faz sentido pelo próprio instrumento — o RAC atende à ISO 9001 item 10.2 (ação corretiva), que é sobre eliminar a causa para evitar reincidência; uma contenção eficaz estanca o sangramento, não trata a doença. O campo 4 continua sendo respondido e registrado (a contenção segurou ou não), mas não governa mais o resto do formulário. A única condicional que resta na etapa 2 é a descrição do campo 8.

**Reprovação não reabre — encadeia.** Igual ao que fechamos no RNC: quando o RGQ verifica e a ação não foi eficaz, o RAC encerra como ineficaz e uma **Nova Ação** (um novo RAC, vinculado ao anterior) é aberta para o próximo ciclo. Cada RAC permanece um registro imutável de uma rodada. O campo "Nova Ação Nº" do formulário passa a ser esse vínculo. A cadeia pode ter quantos elos precisar: RAC-A → RAC-B → RAC-C.

**Regra transversal (herdada):** campo assinado não é mais editável; correção só pelo RGQ, com justificativa e registro no log.

---

## 5. As duas portas de entrada

### 5.1 A partir de um RNC reprovado

Na verificação de eficácia do RNC, quando o RGQ marca que a solução **não** foi adequada, em vez de digitar um número de RAC (comportamento atual), o sistema oferece **abrir o RAC ali**. O novo RAC nasce:

- com **Forma de Detecção** já definida como *"Registro de Saídas Não Conformes"*,
- **vinculado** ao RNC de origem,
- com a **descrição da não conformidade** pré-preenchida a partir do RNC.

O RGQ pode abrir na hora ou depois — o RNC encerra como ineficaz de qualquer forma, e o RAC pode ser criado e vinculado mais tarde. Não force os dois formulários pesados no mesmo instante.

### 5.2 Direto

O RGQ abre um RAC do zero e escolhe a Forma de Detecção entre as opções do formulário (seção 7.1). Não há RNC nem emitente envolvidos.

---

## 6. Numeração

Série **própria e independente** do RNC, no formato `RAC 0001/2026` — o prefixo evita qualquer confusão entre um RNC 0001/2026 e um RAC de mesmo número. Sequencial por ano, reiniciando em janeiro, gerado dentro da transação de criação. Número inicial configurável no seed.

> ⚠️ **Mesmo cuidado do RNC:** se já existem RAC em papel (FOR 005) emitidos em 2026, começar do `RAC 0001/2026` colide com a série manual. Definir no cutover: continuar do próximo número da série em papel, ou iniciar a série digital em 2027.

---

## 7. Telas e campos (mapeados ao FOR 005)

O RAC segue o mesmo padrão visual do RNC: seção em leitura no topo, campos editáveis conforme o estado e o papel, seções ainda não preenchidas esmaecidas.

### 7.1 Abertura (RGQ)

| Campo | Origem |
|---|---|
| Nº RAC | **Gerado pelo sistema**, somente leitura |
| Data de abertura | **Gerada pelo sistema**, imutável |
| Data da detecção | Selecionável, não futura |
| Responsável pelo processo | Selecionado entre os usuários ativos |
| Forma de detecção | Escolha única: Auditoria Interna (nº) · Auditoria Externa (nº) · Registro de Saídas Não Conformes · Análise de Desempenho · Processo (qual) · Outros (descrever) |
| — campo condicional | O nº da auditoria, o processo ou a descrição aparecem conforme a forma escolhida. "Registro de Saídas Não Conformes" acende o vínculo com o RNC |
| Descrição da NC (campo 1) | Texto longo. Pré-preenchido quando vem de um RNC |
| Abrangência / efeito / impacto (campo 2) | Texto longo |

Ao salvar, o RAC entra em `ABERTO` e o responsável pelo processo passa a vê-lo nas pendências.

### 7.2 Tratamento (Responsável pelo Processo)

Topo com a abertura em leitura. Campos editáveis, em ordem:

**Ação imediata (campo 3)** — uma ou mais ações de contenção, cada uma com descrição, **responsável** e **prazo**.

**Análise das ações imediatas (campo 4)** — a ação imediata foi eficaz? **Sim / Não**, com responsável pela análise, data e observações. A resposta **registra o resultado da contenção** e não altera o que o formulário pede adiante — os campos 5 e 6 são obrigatórios nos dois casos.

**Causa raiz (campo 5)** — texto livre, **obrigatória em todo RAC**. (Método estruturado — 5 porquês, Ishikawa — fica fora desta versão; ver seção 11.)

**Ações corretivas (campo 6)** — o plano que elimina a causa raiz: **uma ou mais** ações (ao menos uma, em todo RAC), cada uma com descrição, **responsável**, **setor** e **prazo**.

**Desdobramentos ISO (campos 7, 8, 9)** — três perguntas Sim/Não que todo RAC responde:

| Campo | Pergunta | "Sim" leva a |
|---|---|---|
| 7 | Precisa atualizar Riscos e Oportunidades do processo? | Nota de que o gerenciamento de riscos deve ser atualizado (instrumento externo) |
| 8 | Pode ocorrer em outros processos/serviços? | Campo de descrição |
| 9 | Precisa de mudança no Sistema de Gestão? | Nota de que um PGM deve ser aberto (instrumento externo) |

> Os artefatos que os campos 7 e 9 apontam — o registro de Riscos e Oportunidades e o PGM (Plano de Gestão de Mudanças) — **não fazem parte deste sistema**. Aqui eles são Sim/Não + texto, exatamente como o "Nº da RAC" era só um texto no RNC original. São candidatos naturais a módulos futuros.

Ao final, o responsável pelo processo **assina** e o RAC vai para `AGUARDANDO_VERIFICACAO`.

### 7.3 Verificação e encerramento (RGQ, campo 10)

Topo com todo o tratamento em leitura. O RGQ preenche:

| Campo | Observação |
|---|---|
| Implementação | Sim / Não |
| Eficaz | Sim / Não |
| Nova ação | Sim / Não — se "Sim", o sistema abre um novo RAC vinculado e grava o número aqui |
| Observações | Texto longo |
| Assinatura do RGQ | Carimbo eletrônico |

Encerramento:

- **Eficaz = Sim** → `ENCERRADO_EFICAZ`.
- **Eficaz = Não** → `ENCERRADO_INEFICAZ`; o RGQ abre a **Nova Ação** (novo RAC, já vinculado a este) e o número aparece em destaque. A cadeia continua no novo RAC.

Tela de confirmação antes do envio, deixando claro que o encerramento é irreversível — mesma lógica do RNC.

### 7.4 Plano de ação — visão do responsável

Cada linha das ações (imediatas e corretivas) tem um responsável que é usuário do sistema. Para ele, a ação aparece no **mesmo sino de pendências** já existente, com o RAC e o prazo. Ele marca a ação como **concluída**, e o carimbo (quem, quando) fica registrado. O RGQ e o responsável pelo processo acompanham o plano inteiro no detalhe do RAC.

### 7.5 Lista, detalhe e PDF

- **Lista de RAC** — mesma estrutura da lista de RNC (colunas, filtros, "Parado há", ordenação do mais antigo). Filtro por forma de detecção entra como coluna/filtro próprio.
- **Detalhe do RAC** — as seções em leitura, carimbos de assinatura, o plano de ação com status por linha, o vínculo com o RNC de origem (se houver) e com a Nova Ação (se gerou), e o histórico de auditoria.
- **PDF** — replica o FOR 005, com os carimbos no lugar das linhas de assinatura, respeitando a regra de visibilidade.

---

## 8. Vínculo RNC ↔ RAC e migração

O RNC atual guarda o número da RAC como **texto livre** no campo da verificação (`numeroRac`). Com o módulo RAC isso vira um **vínculo real**:

- Um RAC pode apontar para o RNC que o originou (`rncOrigemId`).
- O detalhe do RNC passa a mostrar o(s) RAC(s) gerado(s); o detalhe do RAC mostra a origem.
- Um RNC pode originar mais de um RAC ao longo do tempo; um RAC nasce ligado a no máximo um RNC (ou a nenhum).

**Migração:** o campo texto `numeroRac` é preservado apenas como nota legada de leitura (para RAC que só existem em papel). Novas reprovações de RNC criam/vinculam um RAC de verdade. Como o sistema está em pré-produção, a migração é direta e sem risco de perda.

> Isto **altera um comportamento já entregue** (E7): a verificação do RNC, no "Não", deixa de exigir um número digitado e passa a oferecer abrir/vincular um RAC. Sinalizado aqui pelo mesmo motivo que a mudança de visibilidade foi, quando o líder de setor entrou.

---

## 9. Matriz de permissões

| Ação | Quem | Estado exigido |
|---|---|---|
| Abrir RAC (direto) | RGQ | — |
| Abrir RAC a partir de RNC | RGQ | RNC `ENCERRADA_INEFICAZ` |
| Designar/trocar responsável pelo processo | RGQ | não encerrado |
| Preencher tratamento e assinar | responsável pelo processo | `EM_TRATAMENTO` |
| Marcar ação concluída | responsável da ação | `EM_TRATAMENTO` |
| Verificar e encerrar | RGQ | `AGUARDANDO_VERIFICACAO` |
| Abrir Nova Ação (encadear) | RGQ | na verificação, quando ineficaz |
| Cancelar | RGQ (com justificativa) | qualquer não encerrado |
| Editar após assinatura | RGQ (com justificativa, gera log) | qualquer |
| Ver / exportar PDF | conforme visibilidade abaixo | qualquer |

**Visibilidade do RAC** (espelha a do RNC):

```
COMUM           →  responsável pelo processo = eu
                   OU responsável por alguma ação = eu

LÍDER DE SETOR  →  o acima, mais:
                   setor do responsável pelo processo = meu setor
                   OU setor de alguma ação = meu setor

RGQ             →  tudo
```

---

## 10. Modelo de dados

```
Rac
  id · numero ("RAC 0001/2026") · ano · sequencial  → único (ano, sequencial)
  status

  ── Abertura ──────────────────────────────────────
  dataDeteccao · dataAbertura (imutável)
  responsavelProcessoId · responsavelProcessoSetorId
  formaDeteccao · formaDeteccaoRef        (nº AI/AE, processo ou texto, condicional)
  rncOrigemId?                            (quando veio de um RNC)
  novaAcaoDeId?                           (quando nasceu como Nova Ação de outro RAC)

  ── Não conformidade (campos 1, 2) ────────────────
  descricaoNc · abrangencia

  ── Ação imediata e análise (campos 3, 4) ─────────
  acaoImediataEficaz (bool)
  analiseResponsavelId · analiseData · analiseObs
  assinadoResponsavelProcessoEm

  ── Causa raiz (campo 5) ──────────────────────────
  causaRaiz                               (anulável só porque é preenchida
                                           na conclusão do tratamento —
                                           obrigatória em todo RAC)

  ── Desdobramentos ISO (campos 7, 8, 9) ───────────
  atualizarRiscos (bool)
  podeOutrosProcessos (bool) · podeOutrosProcessosDesc
  necessitaMudancaSg (bool)               (Sim → PGM externo)

  ── Verificação (campo 10) ────────────────────────
  rgqId · implementado (bool) · eficaz (bool)
  verificacaoObs · assinadoRgqEm

  criadoEm · atualizadoEm

RacAcao                                   (campos 3 e 6)
  id · racId · tipo (IMEDIATA | CORRETIVA)
  descricao · responsavelId · setorId? · prazo
  concluida (bool) · concluidaEm · concluidaPorId
  criadoEm

Rnc  (alteração)
  numeroRac  →  mantido como numeroRacLegado (texto, só leitura)
  // o vínculo novo vive em Rac.rncOrigemId; o RAC gerado é derivado dele
```

**Enums:**

- `StatusRac`: ABERTO · EM_TRATAMENTO · AGUARDANDO_VERIFICACAO · ENCERRADO_EFICAZ · ENCERRADO_INEFICAZ · CANCELADO
- `FormaDeteccao`: AUDITORIA_INTERNA · AUDITORIA_EXTERNA · REGISTRO_SAIDAS_NAO_CONFORMES · ANALISE_DESEMPENHO · PROCESSO · OUTROS
- `TipoAcaoRac`: IMEDIATA · CORRETIVA

A cadeia de Nova Ação usa um único FK: o RAC-filho aponta para o pai em `novaAcaoDeId`; o "Nova Ação Nº" do pai é derivado (o RAC onde `novaAcaoDeId = pai.id`).

---

## 11. Premissas assumidas

Onde o FOR 005 não definia, segui o que faz sentido e mantém a consistência com a v1. Fáceis de rever:

1. **Só o RGQ abre RAC.** É um instrumento mais pesado que o RNC e as formas de detecção (auditoria, análise de desempenho) são tipicamente identificadas pela Qualidade. Se o responsável pelo processo também precisar abrir, é relaxar uma regra.
2. **"Responsável pelo Processo" é designado por RAC, não é um perfil global.** Qualquer usuário ativo pode ser escolhido. O cadastro de usuários não muda.
3. **A análise do campo 4 (a ação imediata foi eficaz?) é do responsável pelo processo**, como autoavaliação que **registra o resultado da contenção** — não decide o que é preenchido adiante (correção de 05/08/2026; ver seção 4). A verificação formal, com peso de encerramento, é a do RGQ no campo 10.
4. **Reprovar na verificação encadeia um novo RAC**, não reabre o atual — leitura do "Nova Ação Nº" do formulário e consistente com a decisão tomada no RNC.
5. **Abrir o RAC ao reprovar um RNC é oferecido, não obrigatório.** O RNC encerra ineficaz de qualquer forma; o RAC pode ser criado depois. Evita empilhar dois formulários longos no mesmo momento.
6. **Campos 7 e 9 apenas registram a necessidade** (Sim/Não + texto). O registro de Riscos e Oportunidades e o PGM são instrumentos externos, fora deste sistema.
7. **Ações do plano são de usuários do sistema**, que marcam a própria conclusão — reaproveita o sino de pendências. Ação de terceiro sem conta no sistema teria que ser acompanhada pelo responsável pelo processo.

---

## 12. Fora de escopo (v1.5)

- **PGM — Plano de Gestão de Mudanças** (campo 9): instrumento próprio, só referenciado aqui. Candidato a módulo futuro.
- **Gerenciamento de Riscos e Oportunidades** (campo 7): registro próprio, só referenciado.
- **Método estruturado de causa raiz** (5 porquês, Ishikawa): campo 5 é texto livre, como no RNC.
- **Notificação por e-mail** ao designar responsável ou ao vencer prazo de ação — segue valendo o sino de pendências.
- **SLA / bloqueio por prazo vencido** de ação: o prazo é registrado e exibido, sem automação de alerta.
- **Indicadores e relatórios** (reincidência, tempo médio de tratamento, taxa de eficácia por processo).
- Tudo que já estava fora na v1 (integração com ERP, mobile nativo, SSO, controle de versão de formulários).
