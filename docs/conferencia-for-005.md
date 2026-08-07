# Conferência do FOR 005 exportado — T12.4

**Referência:** Escopo v1.5 — Módulo RAC · FOR 005 — Ver.01
**Épica:** E12 — RAC: plano de ação, verificação e saída
**Aceite:** Responsável pela Gestão da Qualidade (RGQ)

T12.4 é **atividade humana**, não código — espelho da T9.3, que fechou o FOR 004
com `docs/conferencia-for-004.md`. O que a implementação entrega para ela é este
roteiro: os RAC de amostra a exportar e o checklist de comparação lado a lado
com o formulário em papel.

> ## A conferência já aconteceu
>
> **O RGQ conferiu o PDF gerado e o aprovou em 24/07/2026**, incluindo a forma
> de detecção impressa como linha de texto (ver "Divergência aceita", abaixo).
>
> Este documento **registra** esse aceite — não o produz. É a evidência que o
> auditor externo pede, e é o que promove T12.4 a concluída. O bloco de aceite
> no fim traz o nome, o cargo e a data; **a linha de assinatura fica em branco
> para a RGQ conferir e assinar**, formalizando por escrito um aceite que foi
> dado verbalmente. Sem a assinatura, o registro existe mas não está formalizado
> — e registro de sistema de gestão sem assinatura é exatamente o que este
> sistema veio substituir.

---

## Antes de começar

```bash
pnpm --filter @rnc/web test           # inclui for005.test.ts e for005-pdf.test.ts
pnpm --filter @rnc/web typecheck
pnpm --filter @rnc/web build          # é aqui que problema de bundling aparece
```

> O build passar **não basta**. Um problema de empacotamento do
> `@react-pdf/renderer` (Yoga em WASM + `require` dinâmico de fontes) aparece em
> **tempo de execução**, na primeira exportação — não no build. Por isso esta
> conferência exige abrir PDF de verdade, não só compilar.

Tenha o **formulário FOR 005 em papel** em mãos, impresso ou digitalizado. A
conferência é lado a lado; comparar de memória não vale.

---

## Amostras a exportar

Um RAC em cada estado, para cobrir o documento inteiro. Em cada um, abrir o
detalhe (`/rac/<id>`) e clicar em **Exportar PDF**.

| # | Estado | O que a exportação prova |
|---|---|---|
| 1 | `ABERTO` | Seções de tratamento e verificação vazias, com a frase de espera — "RAC parcialmente preenchido também exporta" |
| 2 | `EM_TRATAMENTO`, trilha **"ação imediata eficaz = Sim"** | Ação imediata e análise preenchidas, **sem** causa raiz nem ações corretivas — é o desvio do campo 4, e o papel não pode mostrar campo 5 e 6 preenchidos aqui |
| 3 | `EM_TRATAMENTO`, trilha **"= Não"** | Causa raiz (5) e plano de ações corretivas (6) presentes |
| 4 | `AGUARDANDO_VERIFICACAO` | Tratamento assinado, **um carimbo**; verificação esperando o RGQ |
| 5 | `ENCERRADO_EFICAZ` | Documento completo, **dois carimbos**, faixa de encerramento sem destaque |
| 6 | `ENCERRADO_INEFICAZ` **com Nova Ação** | Nº da Nova Ação **em destaque** na faixa de encerramento (§7.3) |
| 7 | `CANCELADO` | **Justificativa** no lugar do desfecho, e nenhum sinal de verificação de eficácia |
| 8 | RAC vindo de um **RNC reprovado** | Forma de detecção "Registro de Saídas Não Conformes" e a descrição herdada do RNC |
| 9 | Plano de ação com **8 ou mais linhas** | Quebra de página **com o rodapé em todas as folhas** e **nenhuma linha do plano partida ao meio** |
| 10 | Causa raiz longa (~4000 caracteres) | Mesma prova, pelo outro caminho |

### Amostra 11 — visibilidade (o caso que a épica existe para não vazar)

Com um usuário **COMUM** que não é responsável pelo processo nem responsável de
nenhuma ação, acessar diretamente `/rac/<id-de-outra-pessoa>/pdf` pela barra de
endereço.

- [ ] A resposta é **404**, não o PDF e não `/acesso-negado`
- [ ] Um usuário **inativado** (com a aba ainda aberta) recebe **401** na mesma URL
- [ ] Um usuário que é **responsável de uma ação** do plano **consegue** exportar

---

## Divergência aceita — a forma de detecção sai como texto

**O que o papel tem.** O FOR 005 traz as seis formas de detecção como **caixas
de marcação**: Auditoria Interna (nº) · Auditoria Externa (nº) · Registro de
Saídas Não Conformes · Análise de Desempenho · Processo (qual) · Outros
(descrever).

**O que o PDF gerado faz.** Imprime **uma linha de texto** com a forma escolhida
e outra com a referência (o nº da auditoria, o processo ou a descrição), em vez
de reproduzir as seis caixas com uma marcada.

**Por que isso é diferente do FOR 004.** No FOR 004 as caixas foram mantidas
porque os tipos de não conformidade e as disposições são de **múltipla
marcação** — ver quais foram marcadas *e quais não* é informação. A forma de
detecção do RAC é **escolha única**: as cinco caixas vazias não acrescentam
nada, e a linha de texto é mais legível impressa em preto e branco.

**Status:** **aceita pelo RGQ em 24/07/2026.** Não há correção pendente no
gerador. Fica registrada aqui porque uma divergência em relação ao formulário
aprovado precisa estar escrita — não descoberta por um auditor.

---

## Checklist de comparação lado a lado

Marcar cada item **com o RGQ**, com o papel ao lado.

### Estrutura

- [ ] As seções aparecem na ordem do papel: Identificação e detecção → Tratamento → Verificação da eficácia
- [ ] Cada seção tem moldura e cabeçalho, como no formulário
- [ ] O **plano de ação** aparece depois das seções, com uma linha por ação
- [ ] Rodapé **"For 005 - Ver.01"** em **todas** as páginas, inclusive na última
- [ ] Numeração de páginas ("Página X de Y") confere com o total impresso
- [ ] Cabeçalho traz "REGISTRO DE AÇÃO CORRETIVA" e "RAC Nº"

### Campos 1 a 10

- [ ] **1** Descrição da não conformidade — texto completo, sem corte
- [ ] **2** Abrangência / efeito / impacto
- [ ] **3** Ações imediatas no plano, com responsável e prazo
- [ ] **4** "A ação imediata foi eficaz?" como **Sim/Não**, com responsável pela análise, data e observações
- [ ] **5** Causa raiz — presente na trilha "não eficaz", **ausente** (travessão) na trilha "eficaz"
- [ ] **6** Ações corretivas no plano, com responsável, **setor** e prazo
- [ ] **7** "Atualizar Riscos e Oportunidades?" como Sim/Não
- [ ] **8** "Pode ocorrer em outros processos?" como Sim/Não, com a descrição quando "Sim"
- [ ] **9** "Precisa de mudança no SG?" como Sim/Não
- [ ] **10** Implementada / Eficaz como **Sim/Não**, nunca `true`/`false`, com observações

### Plano de ação

- [ ] Cada linha traz **tipo** (Imediata / Corretiva), descrição, responsável, setor e prazo
- [ ] Ação concluída mostra **"Concluída em dd/mm/aaaa por Fulano"**; pendente mostra **"Pendente"**
- [ ] Nenhuma linha do plano é **partida entre duas folhas**
- [ ] RAC sem nenhuma ação **não** imprime um cabeçalho de plano vazio

### Campos e formatação

- [ ] Nº do RAC no formato `RAC 0001/2026` — **série própria**, não continuando a do RNC
- [ ] Datas em `dd/mm/aaaa`, no horário de Brasília (conferir um RAC aberto à noite)
- [ ] Campo sem valor aparece com **travessão (—)**, nunca em branco
- [ ] Textos longos quebram linha sem cortar conteúdo nem estourar a margem
- [ ] **Acentuação correta em todo o documento** (ç, ã, é, õ, ú, Ç)
- [ ] O **travessão longo (—)** do carimbo de assinatura sai correto, e não como quadrado ou espaço

### Assinaturas

- [ ] Cada assinatura do papel foi substituída pelo **carimbo**: "Assinado eletronicamente por Fulano (fulano) — dd/mm/aaaa HH:mm"
- [ ] Os carimbos são os **dois** de §4 do módulo: responsável pelo processo (fim do tratamento) e RGQ (verificação, campo 10)
- [ ] Seção **não assinada não tem carimbo** nem linha para assinar à caneta
- [ ] O nome e o usuário do carimbo são os de quem de fato assinou aquela seção

### Encerramento e vínculos

- [ ] Nº da **Nova Ação em destaque** no encerramento ineficaz (§7.3)
- [ ] Justificativa **por extenso** no cancelamento
- [ ] RAC em aberto **não tem** faixa de encerramento (nem uma faixa vazia)
- [ ] RAC cancelado **não** aparece como verificação de eficácia em lugar nenhum

### Leitura e completude

- [ ] Impressão em **preto e branco** continua legível — nenhuma informação depende de cor
- [ ] Nenhum campo do papel ficou de fora (fora a divergência aceita, acima)
- [ ] Nenhum campo do PDF é invenção que não existe no papel

---

## Se algo não bater

| Sintoma | Onde corrigir |
|---|---|
| Texto do campo, rótulo, ordem, travessão, frase de espera, carimbo | `apps/web/lib/for005.ts` (puro — tem teste) |
| Rótulo da forma de detecção | `apps/web/lib/forma-deteccao-rac.ts` |
| Margem, fonte, tamanho, moldura, quebra de página, rodapé | `apps/web/app/(app)/rac/[id]/pdf/documento-for005.tsx` (só desenha) |
| Campo que **não existe** na consulta | `apps/web/lib/consulta-rac.ts` (`SELECAO_DETALHE_RAC`) — o detalhe ganha junto |
| Status HTTP, nome do arquivo, cabeçalhos | `apps/web/app/(app)/rac/[id]/pdf/route.ts` |
| Glifo acentuado faltando | registrar uma TTF (ex.: Roboto) em `documento-for005.tsx` — muda só esse arquivo |

Frase nova de seção vazia ou de encerramento **não se escreve aqui**: ela sai de
`apps/web/lib/detalhe-rac.ts`, que a tela também usa. Duas fontes fariam o
documento contradizer o sistema.

---

## Aceite

> O RGQ confirma que o PDF exportado **pode substituir o formulário FOR 005 em
> papel** como registro do sistema de gestão da qualidade.

| | |
|---|---|
| Responsável pela Gestão da Qualidade | _(nome, na via assinada)_ |
| Cargo | Responsável pela Gestão da Qualidade (RGQ) |
| Data do aceite | 24/07/2026 |
| Forma do aceite | **Verbal**, sobre o PDF gerado. Esta assinatura formaliza por escrito o aceite já dado |
| Observações / ressalvas | Aceito **com a divergência registrada acima**: a forma de detecção é impressa como linha de texto, e não como as seis caixas de marcação do papel. A escolha é única, e as cinco caixas vazias não acrescentam informação. Nenhuma outra divergência de conteúdo, ordem, carimbo, acentuação ou glifo. |
| Assinatura | |

Sem este aceite, T12.4 permanece em aberto e a E12 não fecha — e o backlog fixa
a ordem `E11 → E12 → E10`, então o go-live estaria rodando fora de ordem.

> **Reconferência.** O checklist acima não afirma sozinho que um RAC de conteúdo
> normal cabe em uma folha, nem que o plano de ação longo pagina sem partir uma
> linha ao meio — foi exatamente esse tipo de lacuna que deixou a divergência de
> paginação do FOR 004 passar até alguém imprimir. Quem repetir esta conferência
> não precisa cobrir isso a olho: `apps/web/test/for005-pdf.test.ts` mede a
> paginação a cada `pnpm test`, inclusive a contraprova de que um campo muito
> longo **continua** transbordando em vez de ser cortado.
