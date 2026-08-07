# Conferência do FOR 004 exportado — T9.3

**Referência:** Escopo v1.0 · FOR 004 — VER 01
**Épica:** E9 — Exportação em PDF
**Aceite:** Responsável pela Gestão da Qualidade (RGQ)

T9.3 é **atividade humana**, não código. O que a implementação entrega para ela
é este roteiro: as RNC de amostra a exportar e o checklist de comparação lado a
lado com o formulário em papel. Sem o aceite do RGQ, a fase 5 do backlog **não
fecha** — o PDF é o registro no formato aprovado e é o artefato que o auditor
externo pede (§1 e §10).

---

## Antes de começar

```bash
pnpm install                          # @react-pdf/renderer é dependência nova
pnpm --filter @rnc/web test           # 2 arquivos novos: for004 e pdf-route
pnpm --filter @rnc/web typecheck
pnpm --filter @rnc/web build          # é aqui que problema de bundling aparece
```

> O build passar **não basta**. Um problema de empacotamento do
> `@react-pdf/renderer` (Yoga em WASM + `require` dinâmico de fontes) aparece em
> **tempo de execução**, na primeira exportação — não no build. Por isso esta
> conferência exige abrir PDF de verdade, não só compilar.

Tenha o **formulário FOR 004 em papel** em mãos, impresso ou digitalizado. A
conferência é lado a lado; comparar de memória não vale.

---

## Amostras a exportar

Uma RNC em cada estado, para cobrir o documento inteiro. Em cada uma, abrir o
detalhe (`/rnc/<id>`) e clicar em **Exportar PDF**.

| # | Estado | O que a exportação prova |
|---|---|---|
| 1 | `ABERTA` | Seções 2 e 3 vazias, com a frase de espera e **as caixas de marcação ainda impressas** — "RNC parcialmente preenchido também exporta" (T9.2) |
| 2 | `EM_TRATATIVA` | Seção 2 designada e ainda **não assinada**: responsável e setor preenchidos, sem carimbo |
| 3 | `AGUARDANDO_VERIFICACAO` | Duas seções assinadas, **dois carimbos**; seção 3 esperando o RGQ |
| 4 | `ENCERRADA_EFICAZ` | Documento completo, **três carimbos**, faixa de encerramento sem destaque |
| 5 | `ENCERRADA_INEFICAZ` | **Nº da RAC em destaque** (§5.7) — na faixa e no campo da seção 3 |
| 6 | `CANCELADA` | **Justificativa** no lugar do desfecho (§6), e nenhum sinal de verificação de eficácia |
| 7 | Descrição longa (~5000 caracteres) | Quebra de página **com o rodapé em todas as folhas** |

### Amostra 8 — visibilidade (o caso que a épica existe para não vazar)

Com um usuário **COMUM** que não é emitente nem responsável de uma RNC,
acessar diretamente `/rnc/<id-de-outra-pessoa>/pdf` pela barra de endereço.

- [ ] A resposta é **404**, não o PDF e não `/acesso-negado`
- [ ] Um usuário **inativado** (com a aba ainda aberta) recebe **401** na mesma URL

---

## Checklist de comparação lado a lado

Marcar cada item **com o RGQ**, com o papel ao lado.

### Estrutura

- [ ] As três seções aparecem na ordem do papel: Emitente → Responsável da Tratativa → Gestão da Qualidade
- [ ] Cada seção tem moldura e cabeçalho numerado (1, 2, 3), como no formulário
- [ ] Rodapé **"FOR 004 - VER 01"** em **todas** as páginas, inclusive na última
- [ ] Numeração de páginas ("Página X de Y") confere com o total impresso
- [ ] Cabeçalho traz "RELATÓRIO DE NÃO CONFORMIDADE" e "RNC Nº"

### Caixas de marcação

- [ ] Os **quatro** tipos de não conformidade aparecem como caixas, marcadas ou não
- [ ] As **cinco** disposições aparecem como caixas, marcadas ou não
- [ ] "Outro" mostra o texto livre logo abaixo, quando marcado
- [ ] Numa RNC recém-aberta, as caixas da seção 2 aparecem **todas em branco** (não somem)
- [ ] A marcação é **moldura + `×`** — nenhuma caixa depende de cor para ser lida

### Campos

- [ ] Nº da RNC no formato `0001/2026`
- [ ] Datas em `dd/mm/aaaa`, no horário de Brasília (conferir uma RNC aberta à noite)
- [ ] "A solução foi adequada?" aparece como **Sim/Não**, nunca `true`/`false`
- [ ] Campo condicional "Cliente / fornecedor envolvido" está presente e preenchido quando o tipo o exige (Provedores Externos ou Reclamação de Clientes)
- [ ] Campo sem valor aparece com **travessão (—)**, nunca em branco
- [ ] Descrições longas quebram linha sem cortar texto nem estourar a margem
- [ ] **Acentuação correta em todo o documento** (ç, ã, é, õ, ú, Ç)
- [ ] Os dois glifos de risco aparecem corretos, e não como quadrado ou espaço: o **travessão longo (—)** do carimbo de assinatura e o **`×`** dentro das caixas marcadas. Eles existem na codificação das fontes padrão do PDF, mas ficam fora do ASCII — se algum falhar, é o sinal de que uma TTF precisa ser embutida

### Assinaturas

- [ ] Cada assinatura do papel foi substituída pelo **carimbo**: "Assinado eletronicamente por Fulano (fulano) — dd/mm/aaaa HH:mm"
- [ ] Seção **não assinada não tem carimbo** nem linha para assinar à caneta
- [ ] O nome e o usuário do carimbo são os de quem de fato assinou aquela seção

### Encerramento

- [ ] Nº da RAC **em destaque** no encerramento ineficaz (§5.7)
- [ ] Justificativa **por extenso** no cancelamento (§6)
- [ ] RNC em aberto **não tem** faixa de encerramento (nem uma faixa vazia)
- [ ] RNC cancelada **não** aparece como verificação de eficácia em lugar nenhum

### Leitura e completude

- [ ] Impressão em **preto e branco** continua legível — nenhuma informação depende de cor
- [ ] Nenhum campo do papel ficou de fora
- [ ] Nenhum campo do PDF é invenção que não existe no papel
- [ ] O documento **não** traz a marca "(corrigido)": ela é da tela, e é decisão — o FOR 004 impresso é o documento, não a trilha. Quem quer o antes/depois abre o histórico no detalhe

---

## Se algo não bater

| Sintoma | Onde corrigir |
|---|---|
| Texto do campo, rótulo, ordem, travessão, frase de espera, carimbo | `apps/web/lib/for004.ts` (puro — tem teste) |
| Margem, fonte, tamanho, moldura, quebra de página, rodapé | `apps/web/app/(app)/rnc/[id]/pdf/documento.tsx` (só desenha) |
| Campo que **não existe** na consulta | `apps/web/lib/consulta-rnc.ts` (`SELECAO_DETALHE`) — o detalhe ganha junto |
| Status HTTP, nome do arquivo, cabeçalhos | `apps/web/app/(app)/rnc/[id]/pdf/route.ts` |
| Glifo acentuado faltando | registrar uma TTF (ex.: Roboto) em `documento.tsx` — muda só esse arquivo |

Frase nova de seção vazia ou de encerramento **não se escreve aqui**: ela sai de
`apps/web/lib/detalhe-rnc.ts`, que a tela também usa. Duas fontes fariam o
documento contradizer o sistema.

---

## Aceite

> O RGQ confirma que o PDF exportado **pode substituir o formulário FOR 004 em
> papel** como registro do sistema de gestão da qualidade.

| | |
|---|---|
| Responsável pela Gestão da Qualidade | Administrador da Qualidade |
| Data | 22/07/2026 |
| Observações / ressalvas | Aceito **após correção**. A conferência lado a lado apontou uma divergência: RNC de conteúdo normal — uma linha por campo — saía em duas folhas, e o FOR 004 aprovado é de uma folha só. O layout exigia de 883 a 912 pt contra os 841,89 pt do A4, em todo documento com as três seções assinadas. Corrigido e travado por `apps/web/test/for004-pdf.test.ts`. Nenhuma outra divergência de conteúdo, ordem, carimbo, acentuação ou glifo. |

Sem este aceite, a fase 5 do backlog não fecha e T9.3 permanece em aberto.

> **Reconferência.** O checklist acima não afirma que uma RNC de conteúdo normal
> cabe em uma folha — foi a lacuna que deixou a divergência acima passar. Quem
> repetir esta conferência não precisa cobrir isso a olho: `for004-pdf.test.ts`
> mede a paginação a cada `pnpm test`, inclusive a contraprova de que a descrição
> de 5000 caracteres **continua** transbordando em vez de ser cortada.
