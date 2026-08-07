---
description: Referência do domínio do Sistema de RNC (packages/core). Máquina de estados, visibilidade por papel, numeração, assinatura, schemas Zod compartilhados, convenções e templates. Fonte de verdade para planejamento.
---

# RNC Core — `packages/core`

Regras de negócio **puras** e compartilhadas (cliente + servidor), isoladas de UI e banco. Nada de Prisma, `next/*`, React ou I/O aqui.

## Stack e estrutura

- Pacote `@rnc/core` — TypeScript puro. Validação com Zod. Testes com Vitest em `packages/core/test/`.

```
packages/core/src/
  enums.ts        StatusRnc, TipoNaoConformidade, Disposicao, Papel
  tipos.ts        UsuarioSessao (consumido por visibilidade e sessão)
  autenticacao/   sessão (8h), papéis, rate limit (5/15min), política de senha
  estado/         partição de status (em aberto / encerrado) — E3;
                  parado.ts: carimbo de referência por status e dias parados — E5;
                  acoes.ts: matriz §6 como predicado (acoesDisponiveis) — E5;
                  transicao.ts: AcaoTransicao, transicao(acao, ctx),
                  destinoDe() e acaoDeUi() — E7 · T7.4
  estado-rac/     máquina de estados do RAC (E11 · T11.4/T11.5) — espelha estado/:
                  acoes-rac.ts (AcaoRac TRATAR/CONCLUIR, MATRIZ_RAC,
                  podeExecutarRac, acoesDisponiveisRac),
                  transicao-rac.ts (AcaoTransicaoRac, transicaoRac, destinoDeRac,
                  acaoDeUiRac, ErroTransicaoRac),
                  parado-rac.ts (instanteParadaRac; reusa diasParados do RNC)
  visibilidade-rac/ podeVerRac + whereVisibilidadeRac (E11) — espelho do RNC,
                  com o eixo das ações (acoes: { some })
  pendencias-rac/ pendenciasRacDe → grupo MEU_TRATAMENTO (E11), statusEm[]
  cadastros/      integridade dos cadastros (último RGQ, inativação de setor)
                  e geração de senha temporária — E3
  visibilidade/   podeVer(usuario, rnc) e whereVisibilidade(usuario) — E5 · T5.1
  pendencias/     pendenciasDe(usuario) → grupos + where por perfil — E5 · T5.3
  datas.ts        data civil como string ISO (AAAA-MM-DD) — validação, conversão e ano
  numeracao/      formatarNumero(seq, ano) e proximoSequencial(ultimo, inicial) — E4
  assinatura/     carimbo, texto padronizado e imutabilidade do campo assinado
  auditoria/      AcaoAuditoria (as 25 ações de §9 — 18 RNC + 7 RAC), diferença
                  antes/depois e garantirSemSegredo — E8 · T8.1, RAC em E12 · T12.3
  schemas/        autenticacao.ts · cadastros.ts · abertura.ts (E4)
                  tratativa.ts (E6) — designação e seção 2 do FOR 004
                  verificacao.ts (E7) — seção 3 do FOR 004 e cancelamento
                  correcao.ts (E8 · T8.3) — correção pós-assinatura e a lista
                  de campos corrigíveis por seção
                  abertura-rac.ts (E11 · T11.2) — abertura do FOR 005 (forma de
                  detecção condicional)
                  tratamento-rac.ts (E11 · T11.4/T11.5) — as duas etapas do
                  tratamento (campos 5 e 6 obrigatórios em todo RAC)
```

`zod` é dependência de `@rnc/core` desde E2 (primeiro uso no monorepo). Subpath
exports disponíveis: `@rnc/core/enums`, `/tipos`, `/datas`, `/numeracao`,
`/assinatura`, `/auditoria`, `/visibilidade`, `/pendencias`, `/autenticacao/*`,
`/cadastros/*`, `/estado/*`, `/estado-rac/*`, `/visibilidade-rac`,
`/pendencias-rac`, `/schemas/*` — além do barrel `@rnc/core`.

## Enums (idênticos ao Prisma — não invente valores)

```ts
// const object + type derivado — MESMA forma que o Prisma gera para os enums do
// schema. Não trocar por `enum` do TypeScript: `enum` é tipo NOMINAL e o client
// do Prisma produz união de literais, então os dois deixam de ser atribuíveis e
// o build da web quebra em toda fronteira banco → domínio.
export const Papel = { COMUM: 'COMUM', LIDER_SETOR: 'LIDER_SETOR', RGQ: 'RGQ' } as const;
export type Papel = (typeof Papel)[keyof typeof Papel];
// StatusRnc (6), TipoNaoConformidade (4) e Disposicao (5) seguem a mesma forma.
```

Membros: `StatusRnc` = ABERTA · EM_TRATATIVA · AGUARDANDO_VERIFICACAO ·
ENCERRADA_EFICAZ · ENCERRADA_INEFICAZ · CANCELADA; `TipoNaoConformidade` =
PRODUTO_SERVICO · PROVEDORES_EXTERNOS · RECLAMACAO_CLIENTES ·
FALHA_PROCESSOS_INTERNOS; `Disposicao` = CORRECAO · DEVOLUCAO_FORNECEDOR ·
RETORNO_SUSPENSAO_SERVICOS · INFORMACAO_CLIENTE · OUTRO. Valor sempre igual ao
nome — o Prisma grava o *nome* do membro no banco.

**Enums do RAC (E11 · T11.1)** — mesma forma `const object`, replicados idênticos
no Prisma: `StatusRac` = ABERTO · EM_TRATAMENTO · AGUARDANDO_VERIFICACAO ·
ENCERRADO_EFICAZ · ENCERRADO_INEFICAZ · CANCELADO (terminais como no RNC — sem
reabertura; reprovar **encadeia** uma Nova Ação); `FormaDeteccao` =
AUDITORIA_INTERNA · AUDITORIA_EXTERNA · REGISTRO_SAIDAS_NAO_CONFORMES ·
ANALISE_DESEMPENHO · PROCESSO · OUTROS (o `REGISTRO_SAIDAS_NAO_CONFORMES` é o que
acende o vínculo com o RNC); `TipoAcaoRac` = IMEDIATA · CORRETIVA (campos 3 e 6
do FOR 005).

- `Papel.RGQ` continua valendo como **valor** e `Papel` como **tipo**
  (declaration merging). O único uso que const object não permite é membro em
  **posição de tipo** (`p: Papel.RGQ`) — o sistema não usa isso em lugar nenhum.
- `z.nativeEnum(Papel)` **continua válido** com const object, em tipo e em
  runtime (`EnumLike` é satisfeito por index signature implícita; enum de string
  não tem reverse mapping para o Zod filtrar). Não migrar para `z.enum`.
- **Onde a sincronia é verificada:** `apps/web/test/enums-interop.test.ts`
  compara os **sete** enums do core (quatro do RNC + três do RAC, E11 · T11.1)
  com os que o Prisma **efetivamente gerou**, em runtime e em tipo. É lá que a
  divergência entre `enums.ts` e `schema.prisma`
  passa a ser pega — antes só existia leitura atenta. Mora em `apps/web/` porque
  o `tsconfig` do core não inclui os testes (as asserções de tipo não seriam
  checadas) e porque o core é puro por contrato: importar Prisma aqui é proibido.
  A comparação é contra o *client gerado* — vale rodar `prisma generate` depois
  de mexer no `schema.prisma`, senão o teste compara com o artefato velho.

## Autenticação e sessão (E2)

```ts
// tipos.ts — o usuário como o domínio o enxerga (nunca carrega senhaHash)
export type UsuarioSessao = { id: string; username: string; nome: string; papel: Papel; setorId: string };

// autenticacao/sessao.ts
export const DURACAO_SESSAO_MS: number;            // 8h (escopo §9 — inatividade)
export function expiraEm(agora: Date): Date;
export function sessaoExpirada(exp: Date | number | undefined | null, agora: Date): boolean;

// autenticacao/papeis.ts — negação por padrão: lista vazia nega
export function podeAcessar(papel: Papel, permitidos: readonly Papel[]): boolean;
export function ehRgq(papel: Papel): boolean;
export function exigirPapel(papel: Papel, permitidos: readonly Papel[]): void; // lança ErroAutorizacao

// autenticacao/rate-limit.ts — 5 falhas / 15 min; estado imutável, `agora` injetado
export type EstadoTentativas = readonly number[];
export const MAX_TENTATIVAS = 5;
export const MAX_CRIACAO = 20;                     // teto da CRIAÇÃO (T10.5), não do login
export const JANELA_MS: number;                    // 15 min
export function registrarFalha(estado: EstadoTentativas, agora: Date): EstadoTentativas;
export function estaBloqueado(estado: EstadoTentativas, agora: Date, max?: number): boolean;
export function bloqueadoAte(estado: EstadoTentativas, agora: Date, max?: number): Date | null;
export function limparTentativas(): EstadoTentativas;

// autenticacao/politica-senha.ts — [] = senha aceita
export const TAMANHO_MINIMO_SENHA = 12;            // subiu de 8 (T10.5 · Fase E)
export function validarPolitica(
  senha: string,
  ctx: { username: string; senhasComuns?: ReadonlySet<string> },
): string[];
// autenticacao/senhas-comuns.ts — dicionário OFFLINE, minúsculas (T10.5 · Fase E)
export const SENHAS_COMUNS: ReadonlySet<string>;
```

- `sessaoExpirada`: vencimento ausente **e** `agora >= exp` contam como expirado (negação por padrão).
- Expiração é por **inatividade**: quem reemite o prazo a cada navegação é o middleware da web.
- `registrarFalha` devolve array **novo**, já podado à janela — nunca muta o recebido (o `Map` da web compartilharia estado entre chaves).
- **`max` parametriza o teto (T10.5 · Fase soltos).** `estaBloqueado`/`bloqueadoAte` ganharam um `max` **opcional** (default `MAX_TENTATIVAS`, 5). A **criação** de RNC/RAC passa `MAX_CRIACAO` (~20/15 min) — teto próprio e generoso, separado do 5/15 do login: o alvo aqui é criação em massa, não adivinhação de senha. O login não muda (usa o default). A fiação (`chaveCriacao`) e o armazenamento moram na web.
- `validarPolitica` com `username: ''` desliga a comparação com o usuário (é o caso do `trocaSenhaSchema`, que não sabe quem está logado; a action revalida com o username real).
- **Política de senha endurecida (T10.5 · Fase E).** Mínimo 8 → **12** e recusa de **senha comum/vazada** por dicionário `senhasComuns` **injetável** — opcional, mantendo a função pura: o `trocaSenhaSchema` do cliente chama sem o conjunto (bundle leve) e a action do servidor revalida passando `SENHAS_COMUNS`. Comparação **case-insensitive** (o conjunto guarda minúsculas). `SENHAS_COMUNS` é **offline** (`senhas-comuns.ts`) — **sem HIBP, sem rede**; HIBP fica como realce opcional futuro na borda web (fail-open), nunca no core.
- O armazenamento do rate limit é da web (`apps/web/lib/rate-limit.ts`); a verificação do hash Argon2id também.

## Cadastros administrativos (E3)

```ts
// estado/status.ts — partição dos StatusRnc. transicao() mora ao lado (E7 · T7.4)
// e o cancelamento usa STATUS_EM_ABERTO como guarda de "qualquer não encerrado" (§6).
export const STATUS_EM_ABERTO: readonly StatusRnc[];   // ABERTA, EM_TRATATIVA, AGUARDANDO_VERIFICACAO
export const STATUS_ENCERRADOS: readonly StatusRnc[];  // ENCERRADA_EFICAZ, ENCERRADA_INEFICAZ, CANCELADA
export function ehStatusEmAberto(status: StatusRnc): boolean;
export function ehStatusEncerrado(status: StatusRnc): boolean;

// cadastros/integridade.ts — escopo §2 e §5.10
export class ErroIntegridade extends Error {}
export type SituacaoUsuario = { papel: Papel; ativo: boolean };
export function deixaSemRgqAtivo(atual: SituacaoUsuario, desejado: SituacaoUsuario, totalRgqAtivos: number): boolean;
export function garantirRgqAtivoRemanescente(atual, desejado, totalRgqAtivos): void;  // lança ErroIntegridade
export type ImpedimentoSetor = 'USUARIOS_ATIVOS' | 'RNC_EM_ABERTO';
export function impedimentosInativacaoSetor(c: { usuariosAtivos: number; rncsEmAberto: number }): ImpedimentoSetor[];

// cadastros/senha-temporaria.ts — aleatoriedade INJETADA, como o relógio
export const TAMANHO_SENHA_TEMPORARIA = 16;        // subiu de 12 (T10.5 · Fase E)
export type Sorteio = (limite: number) => number;
export function gerarSenhaTemporaria(sortear: Sorteio): string;
```

- **Último RGQ ativo é bloqueio duro** (§2), nos dois caminhos: inativar e rebaixar.
  `totalRgqAtivos` **inclui o alvo** quando ele é RGQ ativo — quem conta é a action.
- **Inativar setor com usuários ativos ou RNC em aberto é AVISO com confirmação**, não
  bloqueio (§5.10: "não pode ser inativado *sem aviso*"). Reativar nunca pede confirmação.
- A partição de status é um `Record<StatusRnc, …>` **exaustivo**: acrescentar um status ao
  enum sem classificá-lo quebra a compilação, em vez de deixá-lo cair silenciosamente do
  lado errado e fazer a contagem de "RNC em aberto" mentir.
- `STATUS_EM_ABERTO` é `readonly` e o Prisma exige array **mutável** no `in`, então quem
  consulta espalha no ponto de uso: `where: { status: { in: [...STATUS_EM_ABERTO] } }`.
  A cópia fica na fronteira com o Prisma — tirar o `readonly` da declaração deixaria um
  `.push()` distraído corromper a partição para o processo inteiro, e o sintoma
  apareceria como contagem errada de "RNC em aberto" longe do commit que a causou.
- `gerarSenhaTemporaria` garante por construção que `validarPolitica` devolve `[]` —
  senão o primeiro login recusaria a senha que o RGQ acabou de entregar. Não usa
  caracteres ambíguos (`0/O`, `1/l/I`): a senha é ditada ou anotada em papel.
  **`TAMANHO_SENHA_TEMPORARIA` subiu de 12 para 16 (T10.5 · Fase E)** quando o
  mínimo passou para 12, restaurando a folga — o teste da pasta ancora
  `TAMANHO_SENHA_TEMPORARIA >= TAMANHO_MINIMO_SENHA`. A temporária é aleatória
  (não alvo de dicionário), então nasce fora de `SENHAS_COMUNS`.
- O core não sorteia: quem injeta `randomInt` é `apps/web/lib/senha-temporaria.ts`.

## Máquina de estados — transições permitidas

| De | Para | Quem | Guarda |
|---|---|---|---|
| ABERTA | EM_TRATATIVA | RGQ | designa responsável + setor |
| ABERTA | CANCELADA | RGQ | justificativa |
| EM_TRATATIVA | EM_TRATATIVA | RGQ | redesignação |
| EM_TRATATIVA | AGUARDANDO_VERIFICACAO | responsável designado | disposição + assinatura |
| EM_TRATATIVA | CANCELADA | RGQ | justificativa |
| AGUARDANDO_VERIFICACAO | ENCERRADA_EFICAZ | RGQ | solução adequada = Sim |
| AGUARDANDO_VERIFICACAO | ENCERRADA_INEFICAZ | RGQ | solução adequada = Não → nº da RAC |
| não encerrado | CANCELADA | RGQ | justificativa |

- Sem reabertura. Estados terminais (EFICAZ/INEFICAZ/CANCELADA) sem saída.
- `transicao(acao, ctx)` → novo status **ou** `ErroTransicao`. O evento de auditoria de cada transição é T8.1.

> **E7 · T7.4 centralizou as seis transições em `transicao(acao, ctx)`.** Ela é a **única** fonte do estado resultante: `designarResponsavel`, `registrarTratativa`, `registrarVerificacao` e `cancelarRnc` recebem `statusDestino` como parâmetro, e **nenhum literal de status sobrou** em `apps/web` nem em `packages/db` (só o `'ABERTA'` de `criarRnc`, que não é transição — não tem estado de origem).
>
> **A guarda é delegada, não reescrita.** Cada `AcaoTransicao` declara a **ação de UI que a governa** e o **destino**; a autorização é `podeExecutar(acaoDeUi(acao), ctx)`, na mesma tabela de `acoes.ts`. Uma segunda tabela de papéis/estados dentro de `transicao.ts` seria a divergência que T7.4 existe para acabar. **Estado terminal não tem saída** porque a tabela de `acoes.ts` já não lista ação nenhuma para os três encerrados — a proibição não é repetida aqui.
>
> `AcaoRnc.VERIFICAR` (UI) se desdobra em `VERIFICAR_EFICAZ` / `VERIFICAR_INEFICAZ`: as duas apontam para a **mesma** ação de UI, e é assim que "uma tabela só" continua verdadeiro com duas saídas — `acoesDisponiveis` segue oferecendo um botão.

### Ações contextuais — `estado/acoes.ts` (E5 · T5.4)

```ts
export const AcaoRnc = { DESIGNAR, REDESIGNAR, TRATAR, VERIFICAR, CANCELAR,
                         CORRIGIR } as const;               // CORRIGIR: E8 · T8.3
export type ContextoAcao = { papel: Papel; status: StatusRnc; ehResponsavel: boolean };
export function acoesDisponiveis(ctx: ContextoAcao): AcaoRnc[];
export function podeExecutar(acao: AcaoRnc, ctx: ContextoAcao): boolean;
```

| Estado | RGQ | Responsável designado | Comum / Líder |
|---|---|---|---|
| `ABERTA` | `DESIGNAR`, `CANCELAR`, `CORRIGIR` | — | — |
| `EM_TRATATIVA` | `REDESIGNAR`, `CANCELAR`, `CORRIGIR` (+ `TRATAR` se for o responsável) | `TRATAR` | — |
| `AGUARDANDO_VERIFICACAO` | `VERIFICAR`, `CANCELAR`, `CORRIGIR` | — | — |
| encerrados (3) | `CORRIGIR` | — | — |

- **Líder de setor nunca ganha ação** (§6: "só ganha visibilidade"). Quem trata é
  a **pessoa** designada — o líder designado trata por ser a pessoa, não por ser
  líder. Os dois casos só fazem sentido em par. `CORRIGIR` é `soRgq`, o mesmo
  predicado de `DESIGNAR`/`CANCELAR`.
- **Estado terminal não aceita ação de fluxo.** `CORRIGIR` é a exceção, e é de
  §6: o estado exigido para editar após assinatura é literalmente **qualquer**. É
  na RNC encerrada que a correção importa — é o único caminho de escrita que
  sobra, e sem ele um erro de digitação seria eterno (§3, sem reabertura).
- **Ordem de exibição:** ação principal primeiro, depois `CANCELAR` e `CORRIGIR`
  — as duas que não fazem o documento avançar.
- `acoesDisponiveis` e `podeExecutar` são **duas leituras da mesma tabela**, e não
  uma chamando a outra: a UI monta os botões com a primeira, a action autoriza com
  a segunda. Divergir seria permitir o que a tela esconde.
- **`EXPORTAR` não é ação da matriz (E9).** §6 lista "Exportar PDF | quem enxerga
  o RNC | qualquer" — sem papel e sem estado, que são justamente os dois eixos da
  tabela. Acrescentá-la poria 36 casos permitidos (3 papéis × 6 status × 2
  `ehResponsavel`) nas varreduras para medir algo que a **visibilidade** já decide
  sozinha. `AcaoRnc` continua com **seis** membros e as varreduras, em **216 casos
  / 27 permitidos**. O botão do detalhe fica fora do `PainelAcoes`.

> **`estado/acoes.ts` (E5) responde "que ação aparece"**: `acoesDisponiveis({ papel, status, ehResponsavel })`. `transicao()` (E7 · T7.4) responde "que estado resulta", construída **sobre a mesma tabela**. Mexer na matriz muda o que a tela mostra **e** o que o servidor autoriza, de uma vez só.

### Transição — `estado/transicao.ts` (E7 · T7.4)

```ts
export const AcaoTransicao = { DESIGNAR, REDESIGNAR, TRATAR,
                               VERIFICAR_EFICAZ, VERIFICAR_INEFICAZ, CANCELAR } as const;
export class ErroTransicao extends Error {}                    // name próprio
export function acaoDeUi(acao: AcaoTransicao): AcaoRnc;
export function destinoDe(acao: AcaoTransicao): StatusRnc;     // sem autorizar
export function transicao(acao: AcaoTransicao, ctx: ContextoAcao): StatusRnc;
```

```ts
const TRANSICOES: Record<AcaoTransicao, { acaoUi: AcaoRnc; destino: StatusRnc }> = { … };

export function transicao(acao: AcaoTransicao, ctx: ContextoAcao): StatusRnc {
  const regra = TRANSICOES[acao];
  // A guarda é DELEGADA à tabela de acoes.ts — nunca reescrita aqui.
  if (!regra || !podeExecutar(regra.acaoUi, ctx)) {
    throw new ErroTransicao(`Transição ${acao} não permitida a partir de ${ctx.status}.`);
  }
  return regra.destino;
}
```

- **`CORRIGIR` NÃO entra em `AcaoTransicao`** (E8 · T8.3). É a única ação da
  matriz §6 sem transição correspondente: corrigir não muda `status` — conserta o
  conteúdo de um campo já assinado, com justificativa e log. `TRANSICOES` fica com
  **seis** linhas. Acrescentar uma sétima faria a correção **gravar `status`**,
  que é a reabertura pela porta dos fundos que §3 proíbe; `transicao.test.ts` tem
  um caso só para impedir que isso nasça.
- **A assinatura é `(acao, ctx)`, não `(status, acao, papel)`.** `papel` sozinho **não serve**: `TRATAR` é autorizada pela **pessoa** designada (T6.4) — o líder designado trata por ser a pessoa, e o RGQ que não é o responsável não trata. `ContextoAcao` já é o vocabulário da tabela desde E5, e reusá-lo é o que permite delegar em vez de reescrever.
- **Não há estado de origem na tabela.** A origem é responsabilidade de `acoes.ts`, que já a conhece por status; repeti-la aqui seria a segunda fonte da mesma regra.
- `destinoDe` existe **separada** de `transicao` para a tela anunciar o resultado antes de executá-lo (a confirmação de irreversibilidade de §5.7). Quem grava usa `transicao`, que autoriza.
- A fronteira da web converte `ErroTransicao` em `ErroAutorizacao`, preservando o contrato de E6 sem obrigar o core a conhecer a camada de cima.

## Visibilidade — predicado + where (E5 · T5.1)

```
COMUM        →  emitente = eu  OU  responsável = eu
LIDER_SETOR  →  o acima + setorEmitente = meuSetor  OU  setorResponsavel = meuSetor
RGQ          →  tudo
```

```ts
// visibilidade/index.ts
export type RncVisivel = {
  emitenteId: string; emitenteSetorId: string;
  responsavelId?: string | null; responsavelSetorId?: string | null;
};
export type CondicaoVisibilidade =
  | { emitenteId: string } | { responsavelId: string }
  | { emitenteSetorId: string } | { responsavelSetorId: string };
/** `{}` para RGQ; `{ OR: [...] }` para os demais. */
export type FiltroVisibilidade = { OR?: CondicaoVisibilidade[] };

export function podeVer(u: UsuarioSessao, rnc: RncVisivel): boolean;
export function whereVisibilidade(u: UsuarioSessao): FiltroVisibilidade;
```

- **`{}` e `{ OR: [] }` não são a mesma coisa**: o primeiro é "vê tudo" (RGQ), o
  segundo não casaria com nada. A ausência de cláusula é o mecanismo.
- **As duas formas são escritas separadamente, de propósito.** Derivar uma da
  outra (avaliar o `where` dentro do `podeVer`) tornaria a concordância
  automática — e é a divergência entre elas que produz vazamento na prática:
  alguém corrige o `where` e esquece o predicado. Quem as amarra é a varredura
  cruzada de `test/visibilidade/visibilidade.test.ts` (3 papéis × 8 RNC
  sintéticas, esperado derivado do outro lado da regra).
- **Ordem estável do `OR`**: pessoais primeiro (`emitenteId`, `responsavelId`),
  setor depois. É o que torna o `where` comparável em teste e legível em log.

> **Composição: `AND`, nunca espalhamento.** `where: { ...whereVisibilidade(u), ...filtros }` está errado a partir de E5: o filtro de setor da lista tem o próprio `OR` (setor emitente **ou** responsável) e sobrescreveria o `OR` da visibilidade — apagando a regra de segurança justamente quando alguém filtra. Toda consulta usa `where: { AND: [whereVisibilidade(u), whereFiltro(f)] }`. Papel desconhecido cai no ramo de `COMUM` (negação por padrão), nunca no do RGQ. `responsavelId: null` não casa com ninguém.

## Pendências (E5 · T5.3)

```ts
// pendencias/index.ts — const object, como os enums
export const GrupoPendencia = { MINHA_TRATATIVA, SEM_RESPONSAVEL, AGUARDANDO_VERIFICACAO } as const;
export type FiltroPendencia = { status: StatusRnc; responsavelId?: string | null };
export type Pendencia = { grupo: GrupoPendencia; where: FiltroPendencia };
export function pendenciasDe(usuario: UsuarioSessao): Pendencia[];
```

| Papel | Grupos, em ordem |
|---|---|
| `COMUM`, `LIDER_SETOR` | `MINHA_TRATATIVA` → `{ status: EM_TRATATIVA, responsavelId: eu }` |
| `RGQ` | `MINHA_TRATATIVA` · `SEM_RESPONSAVEL` (`{ ABERTA, responsavelId: null }`) · `AGUARDANDO_VERIFICACAO` (`{ status }`, sem responsável) |

- **O modal é "o que *eu* preciso responder"; a lista é "o que eu enxergo".** §5.3
  é literal: *"ser líder não faz o modal mostrar pendência dos outros"* — o líder
  recebe **exatamente** o grupo do comum, sem nenhuma condição de setor.

> **O RGQ também tem `MINHA_TRATATIVA`, e ele vem primeiro.** §5.3 lista dois grupos para o RGQ, mas o sistema permite designá-lo como responsável (§11, premissa 3, parte disso). Com dois grupos, essa RNC não pertence a painel nenhum: não é "sem responsável" nem "aguardando verificação", e a pendência sumiria para todo mundo. Os três grupos são mutuamente exclusivos por status — é o que permite ao contador do ícone somar tudo com um `OR` só, sem contagem dupla. Grupo vazio continua saindo da consulta; quem oculta é o componente.

## Parado há (E5 · T5.2)

```ts
// estado/parado.ts
export type MarcosRnc = {
  status: StatusRnc; dataAbertura: Date;
  designadoEm?: Date | null; assinadoResponsavelEm?: Date | null;
};
export function instanteParada(marcos: MarcosRnc): Date | null;
export function diasParados(desde: Date, agora: Date): number;
```

| Status | Parado desde | Esperando |
|---|---|---|
| `ABERTA` | `dataAbertura` | designação |
| `EM_TRATATIVA` | `designadoEm` → `dataAbertura` | o responsável |
| `AGUARDANDO_VERIFICACAO` | `assinadoResponsavelEm` → `designadoEm` → `dataAbertura` | o RGQ |
| encerrados (3) | `null` | ninguém — **não está parada** |

- `Record<StatusRnc, …>` **exaustivo**, como `status.ts`: status novo sem
  classificação quebra a compilação em vez de cair do lado errado.
- **Os fallbacks existem por causa do schema.** `designadoEm` e
  `assinadoResponsavelEm` são anuláveis; uma linha inconsistente não pode
  derrubar a tela nem exibir "parado há 56 anos" pela conversão de `null`. O
  fallback é conservador (nunca subestima a espera) e sempre existe.
- `diasParados` conta **períodos completos de 24h**, nunca negativo (relógio
  torto → `0`). Não conta dia civil porque isso exigiria fuso, e o core não
  conhece fuso — mesma razão de `datas.ts` tratar data civil como string.
- **As faixas de urgência não moram aqui.** São decisão de produto (§12: não há
  SLA na v1) e vivem em `apps/web/lib/parado.ts` (`FAIXAS_PARADO`). O core diz há
  quanto tempo está parado; a web diz se isso é grave.

## Numeração

Formato `0001/2026`; sequencial reinicia em janeiro (o filtro por ano é da consulta, não da função). O core expõe `formatarNumero(sequencial, ano)` e `proximoSequencial(ultimoSequencial, sequencialInicial)`; a atomicidade é do `packages/db`, dentro de `$transaction` **com `pg_advisory_xact_lock` por ano** — o `@@unique([ano, sequencial])` é rede de segurança, não o mecanismo. `proximoSequencial` devolve `max(ultimo + 1, inicial)`, o que faz a série nunca andar para trás quando o `RNC_SEQ_INICIAL` é elevado depois de já existirem registros no ano (cutover, T10.3). `formatarNumero` **não trunca** acima de 9999.

**Série do RAC (E11 · T11.1).** `formatarNumeroRac(seq, ano)` = `'RAC ' + formatarNumero(seq, ano)` → `'RAC 0001/2026'`: o prefixo `RAC ` é o **único** acréscimo (toda a validação, o `padStart` e o não-truncamento vêm de `formatarNumero`). `proximoSequencial` é **compartilhado** entre as duas séries — não há cópia. A atomicidade do RAC é de `criarRac` (`packages/db`), com a **chave de trava `4712`** (o RNC usa `4711`): chaves distintas para que uma abertura de RNC e uma de RAC no mesmo ano **não** serializem uma contra a outra. `RAC_SEQ_INICIAL` é o cutover próprio do RAC (§6 do escopo do módulo).

> **Cutover decidido (E10 · T10.3, 24/07/2026): as DUAS séries partem de 1.**
> `RNC_SEQ_INICIAL="1"` e `RAC_SEQ_INICIAL="1"`.
>
> O risco de colisão com o papel está **encerrado, não ignorado**: a numeração
> dos formulários em papel é sequência direta (`1, 2, 3`) e a do sistema é
> `0001/2026` / `RAC 0001/2026` — **formatos diferentes, sem duplicação de
> identificação**, mesmo com FOR 004 e FOR 005 em papel emitidos em 2026.
>
> `proximoSequencial` continua devolvendo `max(último + 1, inicial)`, então
> **elevar** qualquer das duas depois de já existirem registros do ano é seguro:
> a série não anda para trás nem repete.
>
> Nada disso é código novo — `packages/core` **não foi tocado na E10**. O que
> mudou é infraestrutura: `RAC_SEQ_INICIAL` **passou a ser injetada** no
> contêiner `web` pelo Compose (antes era lida por `criarRac` mas nunca chegava,
> e o `.env` não tinha efeito em produção — falha silenciosa em dado imutável).
> Ver `rnc-db.md`, "Variáveis de ambiente".

> **Escopo do RAC no core — E11 · T11.1 entrega só enums + numeração.** A
> **máquina de estados** (o equivalente a `estado/transicao.ts`/`acoes.ts` do
> RNC), a **visibilidade** (espelho de `visibilidade/`) e os **schemas Zod** do
> RAC são do **Plano 2** (T11.2–T11.5), onde há transição para autorizar e
> leitura para filtrar. A **auditoria do RAC** (as ações de §9 do RAC) é da
> **E12 (T12.3)**. Nada disso entra em T11.1 — nem `estado-rac/`, nem
> `visibilidade-rac/`, nem `schemas/rac-*`. A máquina de estados, a visibilidade
> e a auditoria **do RNC** ficam intocadas.

## Domínio do RAC (E11 · T11.2–T11.5)

O Plano 2 entregou o **fluxo** do RAC. O domínio **espelha o do RNC de propósito,
não o generaliza**: os dois divergem (o RAC trata em duas etapas, tem o eixo das
ações na visibilidade e não tem "emitente"), e amarrá-los num tipo só faria uma
mudança no RNC vazar para o RAC. A duplicação é intencional, como as duas formas
da visibilidade.

**Máquina de estados** (`estado-rac/`), **completa após a E12**, na mesma forma
"duas leituras da matriz + `transicaoRac` delegando a `podeExecutarRac`":

| `AcaoTransicaoRac` | Ação de UI | De | Para | Quem |
|---|---|---|---|---|
| `TRATAR` | `TRATAR` | `ABERTO` | `EM_TRATAMENTO` | responsável pelo processo |
| `CONCLUIR` | `CONCLUIR` | `EM_TRATAMENTO` | `AGUARDANDO_VERIFICACAO` | responsável pelo processo |
| `VERIFICAR_EFICAZ` *(E12)* | `VERIFICAR` | `AGUARDANDO_VERIFICACAO` | `ENCERRADO_EFICAZ` | RGQ |
| `VERIFICAR_INEFICAZ` *(E12)* | `VERIFICAR` | `AGUARDANDO_VERIFICACAO` | `ENCERRADO_INEFICAZ` | RGQ |
| `CANCELAR` *(E12)* | `CANCELAR` | qualquer não encerrado | `CANCELADO` | RGQ |

`MATRIZ_RAC` por status (E12), com os predicados `soRgq`/`soResponsavelAcao`:

| Estado | RGQ | Responsável pelo processo | Responsável de ação |
|---|---|---|---|
| `ABERTO` | `CANCELAR` | `TRATAR` | — |
| `EM_TRATAMENTO` | `CANCELAR` | `CONCLUIR` | `CONCLUIR_ACAO` |
| `AGUARDANDO_VERIFICACAO` | `VERIFICAR`, `CANCELAR` | — | — |
| encerrados (3) | — | — | — |

- **Autorização por pessoa, não por papel**, onde a matriz do RNC também é:
  `TRATAR`/`CONCLUIR` olham `ehResponsavelProcesso`; `CONCLUIR_ACAO` olha
  `ehResponsavelAcao` (o eixo das ações do plano, §7.4); só `VERIFICAR`/`CANCELAR`
  são `soRgq`. `ContextoAcaoRac` ganhou `ehResponsavelAcao`. `AcaoRac` tem **5**
  membros; `AcaoTransicaoRac`, **5**.
- **`VERIFICAR` (UI) se desdobra** em `VERIFICAR_EFICAZ`/`VERIFICAR_INEFICAZ`,
  como no RNC: a resposta "Eficaz?" escolhe a transição; a UI oferece **um** botão.
- **`CONCLUIR_ACAO` é ação, NÃO transição** (muda `RacAcao.concluida`, não
  `Rac.status`) — como `CORRIGIR` no RNC. Fica **fora** de `AcaoTransicaoRac`;
  `TRANSICOES_RAC` tem **5** linhas. Um caso de teste impede que vire transição.
- **Fora do escopo do E12 (decisão confirmada):** correção pós-assinatura do RAC
  e troca do responsável pelo processo (redesignação). `AcaoRac.CORRIGIR` **não**
  existe; os estados encerrados seguem **sem** ação.
- `parado-rac.ts`: `instanteParadaRac` (`Record<StatusRac, …>`), reusando
  `diasParados` do RNC. `EM_TRATAMENTO` conta de `dataAbertura`;
  `AGUARDANDO_VERIFICACAO`, de `assinadoResponsavelProcessoEm` → `dataAbertura`.

**Partição de status do RAC** (`estado-rac/status.ts`, E12) — espelho de
`estado/status.ts`: `STATUS_RAC_EM_ABERTO` (`ABERTO`/`EM_TRATAMENTO`/
`AGUARDANDO_VERIFICACAO`) e `STATUS_RAC_ENCERRADOS` (os 3 terminais) +
`ehStatusRacEmAberto`/`ehStatusRacEncerrado`. Sustenta a guarda "qualquer não
encerrado" do cancelamento, na action e no `where` do `updateMany` do `@rnc/db`.
`Record<StatusRac, …>` exaustivo.

**Visibilidade** (`visibilidade-rac/`), espelha o RNC com o **eixo das ações**:

```
COMUM   →  responsavelProcessoId = eu  OU  acoes: { some: { responsavelId = eu } }
LÍDER   →  + responsavelProcessoSetorId = meu setor  OU  acoes: { some: { setorId = meu setor } }
RGQ     →  {}  (tudo)
```

Duas formas separadas (`podeVerRac` / `whereVisibilidadeRac`) amarradas por
varredura, como no RNC. Invariantes herdadas: negação por padrão, `AND` nunca
espalhamento, campo nulo nunca casa. O `acoes: { some: { … } }` é o filtro de
relação que o RNC não tinha.

**Pendências** (`pendencias-rac/`), **completa após a E12** — `pendenciasRacDe`
ramifica por papel, como `pendenciasDe` no RNC:

- `MEU_TRATAMENTO` (todos) — RAC `ABERTO`/`EM_TRATAMENTO` cujo
  `responsavelProcessoId` sou eu.
- `MINHAS_ACOES` (todos, E12) — RAC `EM_TRATAMENTO` em que sou responsável por uma
  ação do plano em aberto (§7.4). Usa `FiltroPendenciaRac.acaoDe`, que a web mapeia
  para `acoes: { some: { responsavelId, concluida: false } }`.
- `VERIFICACAO` (só RGQ, E12) — RAC `AGUARDANDO_VERIFICACAO`, **sem** filtro de
  responsável (o RGQ verifica qualquer um).

`FiltroPendenciaRac` = `{ statusEm: StatusRac[]; responsavelProcessoId?; acaoDe? }`.
O líder recebe os mesmos grupos do comum (o sino é "o que eu respondo").
Invariante herdada: nenhum grupo aponta para estado encerrado.

**Schemas** (`schemas/abertura-rac.ts`, `tratamento-rac.ts`), com os condicionais
definidos uma vez e consumidos pela UI e pela validação:

- `criarAberturaRacSchema(hojeIso)` — `exigeFormaDeteccaoRef(forma)` governa a
  referência condicional (AI/AE nº, processo, "Outros"); `ROTULO_REF_POR_FORMA`.
  **Fase D:** o schema passa a **declarar `rncOrigemId` e `novaAcaoDeId`**
  (`z.string().trim().min(1).optional()` — opcionais, mas **não vazios quando
  presentes**). Até então os dois driblavam o Zod (o `z.object` os estripava) e a
  action lia o valor CRU; agora chegam por `analise.data` e um id em branco/forjado
  é recusado antes do `create`.
- `criarAcaoImediataSchema(hojeIso)` (etapa 1) — ao menos uma ação imediata +
  análise (campo 4). **Fase D:** `.max(MAX_ACOES_IMEDIATAS)` no array (teto 50,
  inclusivo) — sem ele um cliente forjado mandaria milhares de itens (cada um vira
  uma `RacAcao` no banco).
- `criarConclusaoTratamentoSchema(hojeIso)` (etapa 2) — causa raiz (campo 5) e
  **ao menos uma** ação corretiva (campo 6) são obrigatórias em **todo** RAC,
  eficaz ou não: o RAC existe para eliminar a causa (ISO 9001 · 10.2), e contenção
  eficaz não elimina causa. A resposta do campo 4 é registro do resultado da
  contenção e **não bifurca** o formulário — `exigeCausaRaiz` não existe mais.
  `exigePodeOutrosProcessosDesc(pode)` segue governando a descrição do campo 8, que
  é a **única** condicional da etapa 2. **Fase D:** `acoesCorretivas` tem **piso e
  teto** — `.min(1)` pela regra acima e `.max(MAX_ACOES_CORRETIVAS)` (teto 50,
  inclusivo), mesma razão das imediatas.

**Schemas do RAC (E12):**

- `schemas/verificacao-rac.ts` — `criarVerificacaoRacSchema(hojeIso)` (campo 10:
  `implementado`, `eficaz`, `observacoes`; a "Nova Ação" **não** é campo — decorre
  do `eficaz: false`) + `cancelamentoRacSchema` (`{ racId, justificativa }`, sem
  senha, `MAX_JUSTIFICATIVA_CANCELAMENTO_RAC = 1000`). `MAX_VERIFICACAO_RAC_OBS = 5000`.
- `schemas/plano-acao-rac.ts` — `concluirAcaoRacSchema` (`{ racId, racAcaoId }`, só
  os dois ids; quem/quando vêm do servidor).

**§8 (T11.3) fechou a mudança de `numeroRacLegado`.** A verificação do RNC deixa
de coletar o número (`numeroRacLegado`/`exigeNumeroRac` **saíram** de
`schemas/verificacao.ts`) e ele deixa de ser corrigível
(`schemas/correcao.ts` — 10 campos corrigíveis, não 11). O campo permanece no
modelo como somente-leitura legado, exibido quando presente; o vínculo real é
`Rac.rncOrigemId`.

## Datas civis (E4)

Data de dia inteiro (`dataOcorrido`, e depois `dataResolucao`/`dataReinspecao`) trafega como **string ISO `AAAA-MM-DD`**, nunca como `Date`. `new Date('2026-07-21')` é meia-noite **UTC** = 21:00 do dia 20 em São Paulo — o registro nasceria com um dia a menos. Com string, a comparação "não futura" é lexicográfica e não depende de fuso.

`ehDataIso(valor)` valida formato **e calendário real** (`2026-02-31` é falso); `dataIsoParaData(iso)` ancora o instante ao **meio-dia UTC** (mesmo dia civil em qualquer fuso do Brasil); `anoDeDataIso(iso)` extrai o ano. Quem produz o "hoje" de referência é `apps/web/lib/format.ts` (`dataIsoEmSaoPaulo`) — o core continua sem ler relógio e sem formatar data.

## Assinatura

```ts
export type Carimbo = { usuarioId: string; username: string; nome: string; assinadoEm: Date };
export function carimboAssinatura(u: Pick<UsuarioSessao, 'id' | 'username' | 'nome'>, quando: Date): Carimbo;
export function textoAssinatura(p: { nome: string; username: string; dataHoraFormatada: string }): string;
// → "Assinado eletronicamente por João da Silva (jsilva) — 20/07/2026 14:32"
export function garantirNaoAssinado(assinadoEm: Date | null | undefined): void;  // lança ErroAssinatura
```

- O core **não formata data** (isso é `apps/web/lib/format.ts`) e **não lê o relógio** — quem assina passa o instante. A verificação do hash Argon2id é da camada web (`apps/web/lib/assinatura.ts`).
- `carimboAssinatura` seleciona os campos **um a um**, nunca por espalhamento: o objeto de entrada costuma vir de uma linha do banco, e `...usuario` faria `senhaHash` viajar até a tela.
- `textoAssinatura` é a **fonte única do enunciado** (escopo §4). **E9 cumpriu a promessa**: `apps/web/lib/for004.ts` monta o carimbo do PDF com esta função e `formatarDataHora`, os mesmos dois que o `CarimboAssinatura` da tela usa. No FOR 004 impresso, é ele que ocupa o lugar da linha de assinatura manuscrita.
- **Correção pós-assinatura (E8 · T8.3) passa por fora de `garantirNaoAssinado`.**
  Ele **não mudou** e continua sendo a porta do fluxo normal (abertura, tratativa,
  verificação). O "outro caminho" que a docstring dele sempre anunciou agora
  existe e é: `AcaoRnc.CORRIGIR` + `podeExecutar` + `criarCorrecaoSchema`
  (justificativa obrigatória) + `AcaoAuditoria.RNC_CORRIGIDA` no log.

## Auditoria (E8 · T8.1)

```ts
// auditoria/index.ts — puro: sem relógio, sem I/O, sem Prisma
export const AcaoAuditoria = { … } as const;           // 25 membros (18 RNC + 7 RAC)
export type DetalheAuditoria = Record<string, unknown>;
export type Alteracao = { campo: string; antes: ValorAuditavel; depois: ValorAuditavel };
export class ErroAuditoria extends Error {}            // name próprio
export function alteracoes(antes, depois): Alteracao[];
export function detalheDeAlteracao(antes, depois, extras?): DetalheAuditoria;
export function garantirSemSegredo(detalhe: unknown): void;   // LANÇA
```

As **18 ações do RNC**, e de onde §9 tira cada uma (as 7 do RAC vêm logo abaixo):

| §9 diz | `AcaoAuditoria` |
|---|---|
| login | `LOGIN` |
| criação | `RNC_ABERTA` |
| designação · redesignação | `RNC_DESIGNADA` · `RNC_REDESIGNADA` |
| cada assinatura | `RNC_ABERTA` (emitente) · `TRATATIVA_REGISTRADA` (responsável) · `VERIFICACAO_REGISTRADA` (RGQ) |
| edição pós-assinatura | `RNC_CORRIGIDA` |
| cancelamento | `RNC_CANCELADA` |
| alteração de usuário | `USUARIO_CRIADO` · `USUARIO_ALTERADO` · `USUARIO_INATIVADO` · `USUARIO_REATIVADO` · `SENHA_RESETADA` · `SENHA_ALTERADA` |
| alteração de setor | `SETOR_CRIADO` · `SETOR_RENOMEADO` · `SETOR_INATIVADO` · `SETOR_REATIVADO` |

As três assinaturas de §4 **não** ganham ação própria: elas acontecem *dentro* da
abertura, da tratativa e da verificação, e uma linha a mais só para dizer
"assinou" duplicaria a mesma escrita na trilha.

**Vocabulário do RAC (E12 · T12.3) — 7 membros:** `RAC_ABERTO` (abertura),
`RAC_ACAO_IMEDIATA_REGISTRADA` (etapa 1), `RAC_TRATAMENTO_CONCLUIDO` (etapa 2),
`RAC_ACAO_CONCLUIDA` (conclusão de ação do plano), `RAC_VERIFICADO` (verificação),
`RAC_NOVA_ACAO` (abertura encadeada), `RAC_CANCELADO`. A **designação** do
responsável pelo processo não tem ação própria — acontece *dentro* da abertura
(§7.1), como as assinaturas do RNC. `garantirSemSegredo` cobre os detalhes do RAC
igual aos do RNC (username não é segredo; o padrão é `senha|password|hash|…`).

**Forma do `detalhe`:** `{ …contexto da ação, alteracoes: [{ campo, antes, depois }] }`.
Três normalizações não negociáveis em `alteracoes(antes, depois)`:

- **Itera as chaves de `depois`, não as de `antes`.** O formulário de correção só
  manda os campos da seção corrigida; tratar a ausência como "apagado" gravaria
  "nº da RAC: de RAC-1 para nada" — e mandaria apagar o número no banco.
- **Marcação múltipla é conjunto, não sequência.** As caixas do FOR 004 não têm
  ordem, e a tela devolve na ordem em que a pessoa clicou; comparar por posição
  acusaria alteração em toda correção que só reabrisse o formulário.
- **`Date` é comparado pelo instante e gravado em ISO.** jsonb não guarda `Date`;
  a comparação por referência daria falso positivo para o mesmo instante.
  Ausência (`undefined`) vira `null` explícito — `undefined` some do JSON.

**`garantirSemSegredo` LANÇA, não filtra.** A varredura é recursiva e olha as
**chaves** de todo objeto aninhado (`/senha|password|hash|secret|token|credencial/i`)
**e o valor da chave `campo`** — porque `campo` nomeia uma coluna, e auditar a
troca de senha campo a campo produziria `{ campo: 'senhaHash', antes, depois }`:
chaves inocentes, dois hashes dentro. Lança porque um vazamento em jsonb
append-only é **irreversível por construção** — o trigger do Postgres recusa
`UPDATE` e `DELETE`. Um erro em teste é barato; uma senha gravada para sempre não.

## Correção pós-assinatura (E8 · T8.3)

```ts
// schemas/correcao.ts — fábrica, como abertura/tratativa/verificação
export const MAX_JUSTIFICATIVA_CORRECAO = 1000;
export function criarCorrecaoSchema(hojeIso: string);
export function camposCorrigiveis(rnc: RncCorrigivel): CampoCorrigivel[];
```

**Corrigível**, por seção, e **só quando a seção já está assinada** — não há o que
corrigir onde ninguém assinou; isso é o fluxo normal, e quem preenche é quem
assina (§4):

- Seção 1 (sempre assinada): `dataOcorrido`, `tipos`, `terceiroEnvolvido`, `descricao`
- Seção 2 (só com `assinadoResponsavelEm`): `disposicoes`, `disposicaoOutro`, `descricaoDisposicao`, `dataResolucao`
- Seção 3 (só com `assinadoRgqEm`): `dataReinspecao`, `numeroRacLegado` (só se `solucaoAdequada === false`, §5.7), `observacoes`

**Nunca corrigível**, e o motivo de cada item:

| Campo | Motivo |
|---|---|
| `numero`, `ano`, `sequencial` | Identificação do documento (§7): alterar duplica ou fura a série. |
| `status` | Correção não é transição — §3, sem reabertura. |
| `dataAbertura`, `criadoEm` | Imutável por definição (§5.4). |
| `assinadoEmitenteEm`, `assinadoResponsavelEm`, `assinadoRgqEm` | O carimbo é o **fato** de alguém ter assinado; reescrevê-lo é falsificar assinatura (§4). |
| `emitenteId`, `responsavelId`, `rgqId`, `designadoPorId`, `canceladoPorId` e os setores | Quem fez continua sendo quem fez. Trocar responsável é **redesignação** (T6.2), com fluxo próprio. |
| `solucaoAdequada` | Mudaria o desfecho gravado (`ENCERRADA_EFICAZ` ↔ `ENCERRADA_INEFICAZ`) — reabertura pela porta dos fundos. |
| `justificativaCancelamento`, `canceladoEm` | Registro do ato, não conteúdo do formulário. |

- **Justificativa obrigatória, senha nenhuma.** §4 lista três assinaturas e
  corrigir não é nenhuma delas — é ato administrativo do RGQ, como o cancelamento
  (E7). O que o protege é a justificativa (§6) mais a confirmação da tela.
- **As condicionais do escopo são REUSADAS, não reescritas.**
  `exigeTerceiroEnvolvido` (§5.4) e `exigeDisposicaoOutro` (§5.6) vêm de
  `abertura.ts` e `tratativa.ts`. Elas só são avaliadas quando o campo que as
  governa **está sendo corrigido**: o schema não conhece o documento, e assumir os
  tipos atuais aqui seria inventar dado.
- **Todo campo de conteúdo é opcional**; só `rncId` e `justificativa` são
  obrigatórios. O `strip` do `z.object` é o que impede `status`, `solucaoAdequada`
  e carimbo forjados de chegarem ao `data` do Prisma por chamada direta.

## Schemas Zod (condicionais do escopo)

### Autenticação (E2) — `schemas/autenticacao.ts`

```ts
export const loginSchema;             // { username, senha }
export const trocaSenhaSchema;        // { senhaAtual, novaSenha, confirmacao }
export const confirmacaoSenhaSchema;  // { senha } — modal de assinatura (§4)
```

- `loginSchema` normaliza o username com `trim().toLowerCase()` (o `min(1)` roda **depois** do trim, então só-espaços é recusado) e **não** aplica política de senha: quem tem senha antiga fraca precisa entrar justamente para poder trocá-la.
- `trocaSenhaSchema` aplica a política em `novaSenha`, exige `confirmacao` igual (erro no path **`confirmacao`**) e proíbe repetir a atual (erro no path **`novaSenha`**). O path importa: é ele que põe a mensagem embaixo do campo certo.

### Cadastros (E3) — `schemas/cadastros.ts`

```ts
export const setorSchema;           // { nome }
export const renomearSetorSchema;   // { id, nome }
export const situacaoSetorSchema;   // { id, ativo, confirmado? }
export const usuarioCriarSchema;    // { username, nome, setorId, papel }
export const usuarioEditarSchema;   // { id, nome, setorId, papel, ativo } — SEM username
export const situacaoUsuarioSchema; // { id, ativo }
export const alvoUsuarioSchema;     // { id } — reset de senha
```

- `username` usa a **mesma** normalização do `loginSchema` (`trim().toLowerCase()`) mais
  `^[a-z0-9._-]+$`. Divergir criaria conta que o login não encontra.
- `usuarioEditarSchema` **não aceita `username`**: ele aparece no carimbo de assinatura
  (§4), que é derivado na renderização — renomear reescreveria assinaturas já dadas.
  Na tela de edição o campo é somente leitura. O `strip` do `z.object` é o que impede
  um `username` forjado de chegar ao `data` do Prisma por chamada direta da action.
- `situacaoSetorSchema.confirmado` é **opcional e sem default**: a ausência é o que
  distingue "avisar" de "gravar". Um `.default(true)` apagaria a regra de §5.10.

### Abertura (E4) — `schemas/abertura.ts`

`schemas/abertura.ts` exporta uma **fábrica**, não um schema pronto: `criarAberturaSchema(hojeIso: string)`. A data de referência é injetada — schema constante teria de ler o relógio. Campos: `dataOcorrido` (ISO, calendário real, `<= hojeIso`), `tipos` (`min(1)`, deduplicado), `terceiroEnvolvido` (obrigatório com `PROVEDORES_EXTERNOS` ou `RECLAMACAO_CLIENTES`, **descartado** quando nenhum tipo o exige) e `descricao` (obrigatória, máx. 5000). `exigeTerceiroEnvolvido(tipos)` é exportada para a UI decidir se mostra o campo — a condicional é definida uma vez.

### Tratativa (E6) — `schemas/tratativa.ts`

Fábrica `criarTratativaSchema(hojeIso)` (mesma razão da abertura: "data da resolução não futura" precisa de um hoje, e o core não lê relógio) mais `designacaoSchema`. `disposicoes` com `min(1)` e deduplicado; `disposicaoOutro` **obrigatório** quando a marcação inclui `OUTRO` e **descartado** quando não inclui — a condicional é `exigeDisposicaoOutro(disposicoes)`, exportada para a UI decidir se mostra o campo, exatamente como `exigeTerceiroEnvolvido` em E4. `descricaoDisposicao` obrigatória (máx. 5000). `dataResolucao` é data civil ISO, calendário real, `<= hojeIso` — **premissa assumida**, o escopo §5.6 só diz "selecionável".

`designacaoSchema` = `{ rncId, responsavelId, responsavelSetorId }`. Não tem `designadoPorId` nem `status`: os dois vêm do servidor, e o `strip` do `z.object` é o que impede a versão forjada de chegar ao `data` do Prisma.

### Verificação e cancelamento (E7) — `schemas/verificacao.ts`

Fábrica `criarVerificacaoSchema(hojeIso)` (mesma razão da abertura e da tratativa: "data da reinspeção não futura" precisa de um hoje, e o core não lê relógio) mais `cancelamentoSchema`. Limites exportados: `MAX_OBSERVACOES` (5000), `MAX_NUMERO_RAC` (50) e `MAX_JUSTIFICATIVA_CANCELAMENTO` (1000).

`numeroRacLegado` (renomeado de `numeroRac` em E11 · T11.1; o comportamento do E7 é **preservado**) é condicional **nos dois sentidos**: obrigatório quando `solucaoAdequada === false` (§5.7) e **descartado** quando `true` — a tela esconde o campo ao trocar "Não" por "Sim", mas o valor digitado antes continua no estado do formulário, e gravá-lo poria em destaque, no detalhe e no FOR 004 impresso, o número de uma RAC que ninguém abriu. A condicional é `exigeNumeroRac(solucaoAdequada)` (nome mantido), exportada para a UI decidir se mostra o campo — exatamente como `exigeTerceiroEnvolvido` (E4) e `exigeDisposicaoOutro` (E6). A troca de §8 (o "Não" deixa de exigir número digitado e passa a oferecer abrir/vincular um RAC) é do **Plano 2 (T11.3)**, não desta renomeação.

**Premissas assumidas** (§5.7 não as impõe): `dataReinspecao` é data civil ISO, calendário real e `<= hojeIso` — quem assina declara que a reinspeção **aconteceu**, por coerência com `dataOcorrido` (§5.4) e `dataResolucao` (§5.6); **não** se exige `>= dataResolucao`, pela mesma razão que a tratativa não exige `>= dataAbertura`. `observacoes` é **opcional**, com o teto das demais descrições longas. `numeroRacLegado` é texto curto porque §12 é explícito em que só o número é referenciado.

`cancelamentoSchema` = `{ rncId, justificativa }`, ambos `trim().min(1)`. Sem `canceladoPorId`, sem `status` e **sem senha** — cancelar não é assinatura (§4 lista três), é ato administrativo protegido pela justificativa obrigatória (§6). O `strip` do `z.object` impede a versão forjada de chegar ao `data` do Prisma.

Os mesmos schemas são importados pela UI e pelas server actions — nunca duplicar.

## Regras de teste (Vitest)

- Local: `packages/core/test/<area>/<arquivo>.test.ts` (fora de `src/`).
- `describe`/`it` em pt-BR. Funções puras → sem mock.
- Cobrir: transição permitida **e** proibida (estado + papel errado); visibilidade por papel (enxerga / não enxerga); bordas de data e de campo condicional; integridade de cadastro (último RGQ nos dois caminhos, impedimento de setor com e sem impedimento).
- **Coerência entre as duas formas de uma mesma regra** (predicado × `where`,
  `podeExecutar` × `acoesDisponiveis`, **`transicao` × `podeExecutar`**) por
  **varredura**, e não por dois testes independentes: o esperado sai do outro
  lado da regra, nunca de um literal escrito à mão. Toda varredura precisa provar
  que **não é vazia nem vacuosa** — tamanho fixado em número (não derivado do
  `length` das listas iteradas) e prova de que os dois resultados foram
  exercitados. Duas implementações que negassem tudo também "concordariam".
- Varreduras obrigatórias em vigor: visibilidade (3 papéis × 8 RNC);
  **`podeExecutar` × `acoesDisponiveis` (E8): 216 casos — 3 papéis × 6 status × 2
  `ehResponsavel` × 6 ações —, dos quais 27 permitidos e 189 negados, em números
  literais** (eram 180 casos e 15 permitidos até E7; `CORRIGIR` acrescenta
  exatamente 12 = RGQ × 6 status × 2); e **`transicao` × `podeExecutar` (E7 ·
  T7.4): continua em 216 casos — 6 **transições**, não 6 ações —, dos quais 17
  permitidos e 199 negados.** As duas varreduras têm o mesmo total por
  coincidência aritmética: `AcaoTransicao` tem 6 membros porque `VERIFICAR` se
  desdobra em dois, e `CORRIGIR` **não é transição**.
- **Varreduras do RAC (E12):** o contexto ganhou `ehResponsavelAcao`, então o
  espaço é 3 papéis × 6 status × 2 `ehResponsavelProcesso` × 2 `ehResponsavelAcao`
  = **72 contextos**. `podeExecutarRac × acoesDisponiveisRac` = 72 × **5 ações** =
  **360 casos, 34 permitidos** (`TRATAR@ABERTO` 6 · `CONCLUIR@EM_TRATAMENTO` 6 ·
  `CONCLUIR_ACAO@EM_TRATAMENTO` 6 · `VERIFICAR@AGUARDANDO_VERIFICACAO` 4 ·
  `CANCELAR@{ABERTO,EM_TRATAMENTO,AGUARDANDO}` 12). `transicaoRac × podeExecutarRac`
  = 72 × **5 transições** = **360 casos, 32 permitidos** (`CONCLUIR_ACAO` não é
  transição; as duas verificações dão 4+4). Substitui os "72 casos / 6 permitidos"
  do E11. E `podeVerRac × whereVisibilidadeRac` — 3 papéis × 8 RAC sintéticos,
  **intocada** (a visibilidade não mudou na E12).
- Injetar data/hora como parâmetro — nunca ler o relógio dentro de regra pura.

```bash
pnpm --filter @rnc/core test
```
