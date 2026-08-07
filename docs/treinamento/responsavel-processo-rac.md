# Como tratar um RAC (ação corretiva)

**Para quem:** quem a Qualidade designou como **responsável pelo processo** de um RAC
**Endereço do sistema:** `http://<ip-do-servidor>:8091`

---

## RNC e RAC não são a mesma coisa

| RNC | RAC |
|---|---|
| Trata **o problema** que apareceu | Trata **a causa** do problema |
| "A peça saiu fora da medida — separei e devolvi" | "Por que o processo deixou sair fora da medida, e o que muda para não repetir" |

Você recebeu um RAC porque o problema é do **seu processo**. O sino de
pendências, no topo da tela, avisa.

---

## ⚠️ Antes de tudo: no RAC, assinatura não volta

**No RNC existe correção pós-assinatura pela Qualidade. No RAC, não existe.**

Erro de digitação em RAC assinado é **permanente** — nem o RGQ conserta. A
única saída é cancelar o RAC com justificativa e abrir outro, o que queima um
número da série e deixa um cancelamento no histórico.

**Confira tudo antes de assinar. Aqui não volta.**

---

## Tratar — passo a passo

### 1. Ação imediata (campo 3)

O que foi feito **na hora** para conter o problema. Uma ou mais ações, cada uma
com **descrição**, **responsável** e **prazo**.

O responsável de cada ação recebe a tarefa no **sino dele** e é ele quem marca
como concluída.

### 2. Análise da ação imediata (campo 4) — **a pergunta que decide o resto**

*A ação imediata foi eficaz?* Com responsável pela análise, data e observações.

| Resposta | O que acontece |
|---|---|
| **Sim** — a contenção resolveu | Causa raiz e ações corretivas **não aparecem**. Você segue direto para os desdobramentos |
| **Não** — o problema persiste ou volta | Causa raiz e ações corretivas **passam a ser obrigatórias** |

Responda com honestidade. "Sim" só porque é mais rápido fecha o RAC sem tocar na
causa — e o problema volta, agora com um RAC encerrado dizendo que estava
resolvido.

### 3. Causa raiz (campo 5) — só na trilha "Não"

Texto livre. **Por que** aconteceu, não *o que* aconteceu. Pergunte "por quê" até
chegar em algo que você consiga mudar: método, ferramenta, treinamento,
especificação, manutenção.

- ❌ "Falha do operador."
- ✅ "O gabarito não tem batente, então a posição da peça depende do olho do
  operador; em troca de turno, a variação passa a tolerância."

### 4. Ações corretivas (campo 6) — só na trilha "Não"

O plano que **elimina** a causa raiz. Uma ou mais ações, cada uma com
**descrição**, **responsável**, **setor** e **prazo**. Cada responsável recebe a
ação no sino dele.

### 5. Desdobramentos (campos 7, 8 e 9) — três Sim/Não que todo RAC responde

| # | Pergunta | Se "Sim" |
|---|---|---|
| 7 | Precisa atualizar Riscos e Oportunidades do processo? | Atualize o registro de riscos **fora do sistema** — ele não vive aqui |
| 8 | Pode ocorrer em outros processos ou serviços? | Abre um campo: descreva **onde mais** |
| 9 | Precisa de mudança no Sistema de Gestão? | Abra um **PGM fora do sistema** |

### 6. Assinar

Releia tudo. **Confira antes de assinar — no RAC não volta.** Confirme com a sua
senha. O RAC vai para a Qualidade, para verificação.

---

## O que você **não** consegue fazer, e por quê

| Não dá para... | Por quê |
|---|---|
| Editar depois de assinar | **No RAC não há correção pós-assinatura.** Nem pela Qualidade |
| Dizer se o RAC foi eficaz | Verificação e encerramento são **só da Qualidade** (campo 10) |
| Marcar concluída uma ação de outra pessoa | Cada responsável marca a **própria** ação |
| Passar o RAC para outra pessoa | **Não existe troca de responsável pelo processo no RAC.** Se você vai sair de férias ou se afastar, avise o RGQ **antes** — a única saída é cancelar e abrir outro |
| Abrir um RAC | Quem abre é a Qualidade |

---

## Quem chamar

**O RGQ — Responsável pela Gestão da Qualidade**

Procure o RGQ para: senha travada · RAC designado a você por engano · **férias,
afastamento ou saída com RAC em aberto** · erro num RAC já assinado (a saída é
cancelar e reabrir) · dúvida sobre causa raiz.
