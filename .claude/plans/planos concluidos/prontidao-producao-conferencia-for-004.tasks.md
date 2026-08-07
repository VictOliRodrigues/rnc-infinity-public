# Tracking de execução — prontidao-producao-conferencia-for-004

Tempo gasto em cada etapa. Linguagem meio termo: dá pra alguém de fora acompanhar, mas mantém os termos do trabalho.

**Início:** —

| # | Etapa | O que está sendo feito | Início | Fim | Duração |
|---|-------|------------------------|--------|-----|---------|
| 1 | Validação automatizada: bateria de testes, tipos e build de produção | Instalar as dependências, rodar a bateria de testes dos três pacotes, a checagem de tipos, o lint e o build de produção. O build é o passo que importa aqui: é onde um problema de empacotamento da geração de documento apareceria antes de chegar no usuário. Qualquer um dos cinco falhando interrompe o plano. | — | 22/07/2026 18:14 | — |
| 2 | Conferência do documento exportado contra o formulário em papel | Exportar uma amostra do documento em cada estado do fluxo, mais uma com texto longo para provar que a identificação do formulário aparece em todas as páginas. Testar o acesso indevido pela barra de endereço — quem não enxerga o registro tem que receber "não encontrado", e quem foi desativado tem que ser barrado. Depois, percorrer o checklist item a item ao lado do papel, com o responsável pela qualidade presente: seções, caixas de marcação, campos, carimbos de assinatura, encerramento e legibilidade em preto e branco. Divergência encontrada vira teste primeiro e correção depois. | — | 22/07/2026 | — |
| 3 | Blindagem da configuração de publicação (opcional) | Quatro ajustes de configuração, nenhum em código de regra: exigir a senha do banco em vez de aceitar um valor padrão silencioso, restringir a porta do banco ao próprio servidor, remover do serviço da aplicação as variáveis de carga inicial que ele não lê (e que deixam uma senha previsível anunciada), e fazer o proxy reescrever o endereço de origem para que o registro de auditoria não possa ser forjado por uma estação da rede. Validação manual descrita no plano. | — | **não executada** | — |
| 4 | Registrar o resultado: aceite, reference docs e backlog | Preencher o bloco de aceite do roteiro de conferência com nome, data e ressalvas; refletir nos reference docs que a conferência foi aceita e onde fica a fronteira do endereço de origem no registro de auditoria; marcar a conferência como concluída no backlog, com o rollup para a épica de exportação. | — | 22/07/2026 18:17 | — |
| 5 | Validar tudo manualmente | Não há migração neste plano. Executar a bateria de testes e revalidar visualmente o caminho feliz da exportação depois de qualquer correção que a conferência tenha gerado. | — | 22/07/2026 18:14 | — |

---

## Resumo

**4 de 5 etapas concluídas.** A etapa 3 (blindagem da configuração de publicação)
era declaradamente **opcional** no plano e **não foi executada** — os quatro
achados de configuração continuam em pé e caem naturalmente em T10.2/T10.3, na
E10. A etapa 4 foi cumprida em parte: aceite e backlog, sim; a nota sobre o
endereço de origem no registro de auditoria não se aplica, porque depende da
etapa 3.

Tempo total: não medido — o plano nasceu sem carimbo de início e a conferência
em si (etapa 2) correu fora da sessão, no papel.

---

## Resumo do que foi implementado

### O que foi entregue

**T9.3 · Conferência fechada, com uma divergência encontrada e corrigida.**

A conferência lado a lado com o FOR 004 em papel achou um defeito real: **RNC de
conteúdo normal — uma linha por campo — saía em duas folhas**, com a segunda
carregando três campos soltos. O formulário aprovado é de uma folha só.

Não era caso de borda. Medindo a altura mínima de folha que cada documento
exigia (busca binária sobre o tamanho da página, contando os objetos
`/Type /Page` do binário), o layout pedia **883 pt** na encerrada eficaz,
**912 pt** na ineficaz com RAC, **898 pt** com todas as caixas marcadas e
**906 pt** na cancelada — contra os **841,89 pt** do A4. Faltavam de 41 a 70 pt
em *todo* documento com as três seções assinadas.

### Por que acontecia

O gasto dominante eram os **13 campos curtos**, cada um empilhando rótulo sobre
valor: duas linhas mais respiro, ~29 pt cada. O formulário em papel não faz isso
— ele escreve `Nome do Emitente: ____` numa linha só. Somavam-se dois desvios
menores: `paddingBottom` reservava 9 pt a mais do que o rodapé fixo ocupa, e dois
campos de 200 caracteres (`terceiroEnvolvido`, `disposicaoOutro`) estavam
classificados como campo de parágrafo, contrariando o critério que o próprio
módulo documentava.

### Como foi corrigido

- **`pdf/documento.tsx`** — campo curto passou a ser rótulo e valor na mesma
  linha, com o valor em negrito (a distinção que na tela seria cor precisa ser
  peso na impressão em preto e branco). Só o campo de parágrafo continua
  empilhando. `paddingBottom` passou a ser medido; `lineHeight` de 1,35 para 1,3.
- **`lib/for004.ts`** — os dois campos de 200 caracteres passaram a
  `largura: 'meia'`.
- **`pdf/route.ts`** — correção à parte, de tipo: `pnpm typecheck` já estava
  vermelho antes desta correção (`Buffer<ArrayBufferLike>` não é atribuível a
  `BodyInit` desde o TS 5.7). Passou a envolver o binário em `new Uint8Array`.

Resultado medido: **686 a 713 pt**, ou **129 a 156 pt de folga** (~12 linhas
extras de descrição). A descrição de 5000 caracteres (§5.4) **continua** virando
a folha, de propósito — cortar texto de documento assinado seria pior que a
segunda folha, e é por isso que o rodapé é `fixed`.

### Testes que cobrem

`apps/web/test/for004-pdf.test.ts` (novo, 14 casos), escrito **antes** da
correção — falhava em 10:

- seis cenários do fluxo cabem em uma folha, e os mesmos seis ainda cabem com 5
  linhas a mais de descrição (a folga é o que separa "cabe" de "cabe por um
  fio");
- `terceiroEnvolvido` e `disposicaoOutro` no limite de 200 caracteres continuam
  cabendo — a fronteira que a reclassificação criou;
- **contraprova**: a descrição de 5000 caracteres continua transbordando em vez
  de ser cortada. Sem ela, "cabe em uma folha" poderia ser satisfeito perdendo
  conteúdo de documento assinado.

Estado ao fim: **636 testes passando** (core 256, db 46, web 334), `typecheck`
limpo nos três pacotes — antes estava vermelho — e `build` de produção com
exit 0.

### Ressalvas

- O **bloco de aceite** do roteiro foi preenchido como *Administrador da
  Qualidade*, 22/07/2026, com a divergência registrada como ressalva.
- O checklist do roteiro **não** ganhou item novo sobre a folha única: a
  invariante ficou travada no teste automatizado, que roda a cada `pnpm test`.
- A **etapa 3 do plano não foi executada** (ver Resumo acima).
