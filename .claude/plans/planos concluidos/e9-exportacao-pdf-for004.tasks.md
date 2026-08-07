# Tracking de execução — e9-exportacao-pdf-for004

Tempo gasto em cada etapa. Linguagem meio termo: dá pra alguém de fora acompanhar, mas mantém os termos do trabalho.

**Início:** 2026-07-22 13:12:56 · **Fim (blocos 1–5):** 2026-07-22 13:27:26 · **Duração:** 14min 30s
**Fim (bloco 6, no commit):** 2026-07-22 13:40:27 · **Duração total:** 27min 31s

| # | Etapa | O que está sendo feito | Início | Fim | Duração |
|---|-------|------------------------|--------|-----|---------|
| 1 | Testes primeiro: montagem do documento e espinha da exportação | Antes de qualquer código, os casos que definem o comportamento: o documento tem três seções na ordem do formulário, as caixas de marcação aparecem mesmo em branco, a seção assinada traz o carimbo e a não assinada traz a frase de espera, o encerramento destaca o número da RAC. Do lado da exportação: quem não enxerga a RNC recebe "não encontrado" e o documento nem chega a ser gerado, sem sessão nada é consultado, e uma RNC pela metade também exporta. | — | — | — |
| 2 | Base: dependência de geração de documento e configuração do build | Entra a biblioteca que gera o arquivo no servidor — sem navegador embutido, para não inchar a imagem de produção — e o ajuste de build que a mantém fora do empacotamento, porque ela carrega recursos em tempo de execução. | — | — | — |
| 3 | Montagem do documento: as três seções, as caixas e os carimbos | A parte que decide **o que** o documento diz, isolada da parte que desenha — é ela que os testes cobrem. Reaproveita as regras que a tela de detalhe já usa: a frase de seção ainda não preenchida, a faixa de encerramento com o número da RAC ou a justificativa, o texto padronizado da assinatura e a formatação de data. As caixas de marcação saem da lista completa de opções, não do que foi marcado, para o documento reproduzir o formulário mesmo em branco. Inclui o nome do arquivo baixado, que precisa sobreviver ao número no formato `0001/2026`. | — | — | — |
| 4 | Exportação: o formulário desenhado, a rota que entrega o arquivo e o botão na tela | O formulário em si — folha A4, cabeçalho, caixas com moldura, carimbos no lugar das linhas de assinatura e rodapé de identificação repetido em todas as páginas. A rota autentica de novo (a proteção da área logada não alcança este tipo de endereço), aplica a regra de visibilidade pela mesma consulta do detalhe e devolve o arquivo para download. Por fim, o botão "Exportar PDF" do detalhe deixa de ficar desabilitado — é o último do sistema. | — | — | — |
| 5 | Atualizar os reference docs e escrever o roteiro de conferência | Refletir nos reference docs (.claude/commands/rnc-*.md) a nova exportação, por que ela é a única rota de arquivo do sistema, por que não pede senha nem entra no log e por que não vira ação da matriz de permissões. Junto, o roteiro de conferência: as RNC de amostra a exportar (uma em cada estado) e o checklist de comparação lado a lado com o formulário em papel, para o aceite da Gestão da Qualidade. | — | — | — |
| 6 | Instalar a dependência e validar tudo manualmente | Rodar a instalação de dependências, a bateria de testes e o build. Depois, abrir os PDF de verdade: uma RNC recém-aberta, uma encerrada como ineficaz (número da RAC em destaque), uma cancelada e uma com descrição longa que vira a página — conferindo acentuação, rodapé em todas as folhas e legibilidade em preto e branco. | — | 2026-07-22 13:40:27 | — |

> **Sobre os tempos por bloco:** os blocos 1 a 5 correram numa passada contínua,
> e só o início e o fim da janela foram cronometrados. Os campos por bloco ficam
> em branco de propósito — preenchê-los com estimativa seria inventar medição.

---

## Resumo

**Concluído (blocos 1 a 5) — 14min 30s.** Os testes vieram antes do código (TDD):
`apps/web/test/for004.test.ts` (17 casos — os 14 do plano mais 3 de borda) e
`apps/web/test/pdf-route.test.ts` (7 casos). Depois entraram a dependência de
geração de documento e o ajuste de build, a montagem pura do formulário
(`lib/for004.ts`), o formulário desenhado mais a rota que entrega o arquivo, o
botão do detalhe — o último desabilitado do sistema — e, por fim, os reference
docs e o roteiro de conferência (`docs/conferencia-for-004.md`).

Como o plano previa, **nada mudou em `packages/core` nem em `packages/db`**:
nenhuma regra nova, nenhuma coluna, nenhuma migração. A exportação é leitura
pura, pela mesma consulta que o detalhe já usava.

Um ajuste não previsto no plano foi necessário: `apps/web/vitest.config.ts`
ganhou `esbuild: { jsx: 'automatic' }`. O `tsconfig` declara `jsx: "preserve"`
porque quem transforma JSX no Next é o SWC — e o Vitest não passa por ele, então
o teste da rota receberia JSX cru ao carregar o formulário desenhado.

**Concluído (bloco 6) — 2026-07-22 13:40:27.** Dependência instalada, testes e
build rodados e aprovados fora do agente; o commit foi pedido depois disso.
**Duração total da execução: 27min 31s.**

**Continua aberto, fora do plano: o aceite do RGQ (T9.3).** A conferência
lado a lado com o formulário em papel e a validação com a Gestão da Qualidade
seguem `docs/conferencia-for-004.md` e acontecem fora do agente. Por isso
**T9.1 e T9.2 foram marcados ✅ no backlog e T9.3 permanece 🔄** — e, com ele, a
épica E9 e a fase 5 da ordem sugerida.

---

## Resumo do que foi implementado

**O quê.** O sistema passa a emitir o FOR 004 em PDF a partir do detalhe da
RNC, em `GET /rnc/[id]/pdf`. Três arquivos novos em `apps/web`:

- **`lib/for004.ts`** — decide *o que* o documento diz. Puro: sem React, sem
  Prisma. Expõe `documentoFor004(rnc)`, `nomeArquivoFor004(numero)`,
  `RODAPE_FOR004` e `TITULO_FOR004`.
- **`app/(app)/rnc/[id]/pdf/documento.tsx`** — o formulário desenhado em
  componentes `@react-pdf`: folha A4, cabeçalho, caixas com moldura, carimbos
  de assinatura no lugar das linhas manuscritas e rodapé `fixed`.
- **`app/(app)/rnc/[id]/pdf/route.ts`** — a espinha: autentica, aplica a
  visibilidade, monta, renderiza e devolve o binário.

Mais o botão "Exportar PDF" do detalhe, que deixou de ficar desabilitado — era
o último do sistema. **Zero arquivos em `packages/core` e `packages/db`**:
nenhuma regra nova, nenhuma coluna, nenhuma migração.

**Por quê.** §1 do escopo: o sistema *substitui o papel*. O PDF é o registro no
formato aprovado e o artefato que o auditor externo pede (§10, fase 5). §5.8 já
previa o botão no detalhe; §8 já mandava gerar **no servidor**.

**Como.** Três decisões carregam o resto:

1. **Decisão separada do desenho.** Toda a lógica mora em `lib/for004.ts`,
   espelhando a divisão `detalhe-rnc.ts` × `secoes.tsx` — o ambiente de teste é
   `node`, sem DOM, então componente React não se testa aqui. E a montagem
   **reusa** `estadoTratativa`, `estadoEficacia`, `encerramentoDo`,
   `textoAssinatura` e `formatarDataHora` de `detalhe-rnc.ts`: tela e PDF têm de
   dizer a mesma coisa sobre a mesma RNC, ou o documento contradiz o sistema.
2. **As caixas saem do enum, não do que foi marcado.** O papel mostra as quatro
   opções de tipo e as cinco de disposição mesmo com a RNC em branco. Valor
   gravado fora do enum não é descartado: entra depois das canônicas, com rótulo
   neutro, para o impresso não omitir o que a RNC registrou.
3. **Route handler é exceção justificada.** Download binário não é expressável
   como server action (o protocolo RSC devolve valor serializável; não define
   `Content-Type` nem `Content-Disposition`). A proibição de "API REST paralela"
   segue valendo para JSON de domínio. Como route handler **não executa o layout
   de `(app)`**, a rota reautentica com `lerSessao()` — senão um cookie assinado
   de usuário *inativo*, que o middleware aprova, baixaria o documento. Sem
   guarda de papel e sem guarda de estado, por §6: quem separa é a
   visibilidade, e `obterRnc()` nulo vira **404**, nunca `/acesso-negado`.

Exportar **não audita** (§9 lista ações de escrita; isto é leitura) e **não
assina** (§4 lista três assinaturas e exportar não é nenhuma delas). `EXPORTAR`
não entrou em `AcaoRnc`, então as varreduras de 216 casos do core não mudaram.

**Testes.** `test/for004.test.ts` (17 casos — os 14 do plano mais 3 de borda) e
`test/pdf-route.test.ts` (7 casos, com `renderToBuffer` mockado).

**Duas armadilhas de empacotamento** que o commit de base resolveu:
`@react-pdf/renderer` entrou em `serverExternalPackages` porque carrega o Yoga
em **WASM** e resolve fontes por `require` dinâmico — empacotado, ele compila
sem erro e quebra na *primeira renderização*, em produção. E o
`vitest.config.ts` ganhou `esbuild: { jsx: 'automatic' }`, ajuste não previsto
no plano: o `tsconfig` declara `jsx: "preserve"` porque quem transforma JSX no
Next é o SWC, e o Vitest não passa por ele.
