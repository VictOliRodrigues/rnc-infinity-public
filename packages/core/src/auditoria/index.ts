/**
 * Vocabulário e regras puras do log de auditoria (E8 · T8.1).
 *
 * Escopo §9 lista, nominalmente, as ações auditáveis: *"Log de auditoria
 * imutável: login, criação, designação, redesignação, cada assinatura, edição
 * pós-assinatura, cancelamento, alteração de usuário e de setor."* Todas são de
 * **escrita** — leitura não é evento, e é por isso que E5 (a épica de listagem e
 * visibilidade) não escreveu uma linha sequer.
 *
 * §7 já definia o modelo: `LogAuditoria · id · rncId? · usuarioId · acao ·
 * detalhe (jsonb) · ip · criadoEm`. O que faltava era o vocabulário — e é ele
 * que mora aqui, junto das duas regras puras que a escrita precisa:
 *
 * - **`alteracoes(antes, depois)`** — a diferença campo a campo que vai para o
 *   `detalhe`. Três normalizações não negociáveis: marcação múltipla comparada
 *   como **conjunto** (as caixas do FOR 004 não têm ordem), `Date` comparado
 *   pelo **instante** e gravado em **ISO** (jsonb não guarda `Date`), e
 *   ausência normalizada para `null` (`undefined` simplesmente some do JSON).
 * - **`garantirSemSegredo(detalhe)`** — a guarda que **lança** ao encontrar
 *   chave de senha ou hash, inclusive aninhada. Vazamento silencioso num jsonb
 *   append-only é irreversível por construção: o trigger de
 *   `log_auditoria_append_only` recusa `UPDATE` e `DELETE`, então não existe
 *   conserto. Um erro em teste é barato.
 *
 * Valores puros: sem relógio, sem I/O, sem Prisma. Quem grava é
 * `@rnc/db/auditoria`; quem monta o carimbo com o IP é `apps/web/lib/auditoria`.
 */

/**
 * As **vinte e cinco** ações auditáveis (18 do RNC + 7 do RAC). Const object +
 * type derivado — mesma forma dos enums do core.
 *
 * A coluna `acao` é `String` no Prisma (e não um enum do banco) de propósito:
 * uma ação nova não deve exigir migration, e uma linha gravada por uma versão
 * futura do sistema não pode quebrar a leitura de uma versão antiga. Quem dá
 * significado ao valor é este mapa; quem o traduz para a tela é
 * `apps/web/lib/historico-rnc.ts`, com fallback neutro.
 *
 * | §9 diz                | `AcaoAuditoria`                                       |
 * |-----------------------|-------------------------------------------------------|
 * | login                 | `LOGIN`                                               |
 * | criação               | `RNC_ABERTA`                                          |
 * | designação            | `RNC_DESIGNADA` · `RNC_REDESIGNADA`                   |
 * | cada assinatura       | `RNC_ABERTA` · `TRATATIVA_REGISTRADA` · `VERIFICACAO_REGISTRADA` |
 * | edição pós-assinatura | `RNC_CORRIGIDA`                                       |
 * | cancelamento          | `RNC_CANCELADA`                                       |
 * | alteração de usuário  | `USUARIO_*` · `SENHA_RESETADA` · `SENHA_ALTERADA`     |
 * | alteração de setor    | `SETOR_*`                                             |
 *
 * As três assinaturas de §4 **não** ganham ação própria: elas acontecem *dentro*
 * da abertura, da tratativa e da verificação, e uma linha a mais só para dizer
 * "assinou" duplicaria a mesma escrita na trilha.
 *
 * **Vocabulário do RAC (E12 · T12.3)** — a trilha do RAC nasce agora, e cobre
 * §9 do módulo. A **designação** do responsável pelo processo não tem ação
 * própria: ela acontece *dentro* da abertura (§7.1), como as assinaturas do RNC.
 *
 * | §9 do módulo                       | `AcaoAuditoria` (RAC)          | Onde grava              |
 * |------------------------------------|--------------------------------|-------------------------|
 * | abertura (direta / a partir de RNC)| `RAC_ABERTO`                   | `criarRac`              |
 * | assinatura — etapa 1               | `RAC_ACAO_IMEDIATA_REGISTRADA` | `registrarAcaoImediataRac` |
 * | assinatura — etapa 2               | `RAC_TRATAMENTO_CONCLUIDO`     | `registrarConclusaoTratamentoRac` |
 * | conclusão de ação do plano         | `RAC_ACAO_CONCLUIDA`           | `concluirAcaoRac`       |
 * | verificação / assinatura do RGQ    | `RAC_VERIFICADO`               | `verificarRac`          |
 * | nova ação (encadeada)              | `RAC_NOVA_ACAO`                | `criarRac` (novaAcaoDeId)|
 * | cancelamento                       | `RAC_CANCELADO`                | `cancelarRac`           |
 */
export const AcaoAuditoria = {
  // ── Acesso ────────────────────────────────────────────
  LOGIN: 'LOGIN',
  SENHA_ALTERADA: 'SENHA_ALTERADA',

  // ── Ciclo de vida da RNC (§3) ─────────────────────────
  RNC_ABERTA: 'RNC_ABERTA',
  RNC_DESIGNADA: 'RNC_DESIGNADA',
  RNC_REDESIGNADA: 'RNC_REDESIGNADA',
  TRATATIVA_REGISTRADA: 'TRATATIVA_REGISTRADA',
  VERIFICACAO_REGISTRADA: 'VERIFICACAO_REGISTRADA',
  RNC_CANCELADA: 'RNC_CANCELADA',
  /** Edição pós-assinatura (§3 e §6) — E8 · T8.3. */
  RNC_CORRIGIDA: 'RNC_CORRIGIDA',

  // ── Cadastro de usuários (§5.9) ───────────────────────
  USUARIO_CRIADO: 'USUARIO_CRIADO',
  USUARIO_ALTERADO: 'USUARIO_ALTERADO',
  USUARIO_INATIVADO: 'USUARIO_INATIVADO',
  USUARIO_REATIVADO: 'USUARIO_REATIVADO',
  SENHA_RESETADA: 'SENHA_RESETADA',

  // ── Cadastro de setores (§5.10) ───────────────────────
  SETOR_CRIADO: 'SETOR_CRIADO',
  SETOR_RENOMEADO: 'SETOR_RENOMEADO',
  SETOR_INATIVADO: 'SETOR_INATIVADO',
  SETOR_REATIVADO: 'SETOR_REATIVADO',

  // ── Ciclo de vida do RAC (§9 do módulo) — E12 · T12.3 ──
  /** Abertura do RAC (direta ou a partir de RNC reprovado); número fundido no detalhe. */
  RAC_ABERTO: 'RAC_ABERTO',
  /** Etapa 1 do tratamento — ação imediata e análise. */
  RAC_ACAO_IMEDIATA_REGISTRADA: 'RAC_ACAO_IMEDIATA_REGISTRADA',
  /** Etapa 2 — conclusão do tratamento, assinada pelo responsável pelo processo. */
  RAC_TRATAMENTO_CONCLUIDO: 'RAC_TRATAMENTO_CONCLUIDO',
  /** Conclusão de uma linha do plano de ação pelo responsável dela (§7.4). */
  RAC_ACAO_CONCLUIDA: 'RAC_ACAO_CONCLUIDA',
  /** Verificação e encerramento pelo RGQ (§7.3, campo 10). */
  RAC_VERIFICADO: 'RAC_VERIFICADO',
  /** Abertura de uma Nova Ação encadeada (novo RAC com `novaAcaoDeId`). */
  RAC_NOVA_ACAO: 'RAC_NOVA_ACAO',
  /** Cancelamento do RAC pelo RGQ, com justificativa (§9). */
  RAC_CANCELADO: 'RAC_CANCELADO',
} as const;
export type AcaoAuditoria = (typeof AcaoAuditoria)[keyof typeof AcaoAuditoria];

/** Detalhe do que aconteceu, gravado em jsonb. Forma livre por design. */
export type DetalheAuditoria = Record<string, unknown>;

/**
 * Um valor como o jsonb consegue guardá-lo.
 *
 * `Date` não está na lista de propósito: ele é convertido para ISO antes de
 * entrar. Um `Date` cru seria serializado pelo driver de um jeito e comparado de
 * outro, e a comparação por referência acusaria alteração a cada releitura.
 */
export type ValorAuditavel = string | number | boolean | null | readonly string[];

/** Uma diferença entre o estado anterior e o novo. */
export type Alteracao = {
  campo: string;
  antes: ValorAuditavel;
  depois: ValorAuditavel;
};

/** Segredo encontrado no `detalhe` do log. */
export class ErroAuditoria extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    // `name` próprio, como `ErroTransicao` e `ErroIntegridade`: é por ele que o
    // erro se distingue de um `Error` genérico depois de atravessar a fronteira
    // da server action.
    this.name = 'ErroAuditoria';
  }
}

/**
 * Chaves que nunca podem aparecer no `detalhe`.
 *
 * A lista é de **substrings**, não de nomes exatos: `senhaHash`,
 * `senhaTemporaria`, `novaSenha` e `senhaAtual` são todos casos reais no
 * sistema, e um conjunto de nomes exatos deixaria o próximo passar.
 */
const PADRAO_SEGREDO = /senha|password|hash|secret|token|credencial/i;

/**
 * `true` quando o nome (de chave ou de campo auditado) designa um segredo.
 */
function ehSegredo(nome: string): boolean {
  return PADRAO_SEGREDO.test(nome);
}

/**
 * Varre o detalhe em busca de segredo e **lança** ao encontrar um.
 *
 * A varredura é recursiva e olha duas coisas:
 *
 * 1. **As chaves** de todo objeto aninhado — é por onde um `{ senha }` ou um
 *    `{ senhaHash }` entraria numa carga montada por espalhamento.
 * 2. **O valor da chave `campo`** — porque `campo` é o nome bem conhecido de uma
 *    `Alteracao`, e ele nomeia uma **coluna**. Auditar a troca de senha campo a
 *    campo produziria `{ campo: 'senhaHash', antes: '…', depois: '…' }`: chaves
 *    inocentes, dois hashes dentro.
 *
 * **Lança, não filtra.** Remover o segredo em silêncio deixaria o chamador
 * achando que auditou o que queria; e um `detalhe` com senha é sempre um bug de
 * montagem da carga, não um dado legítimo que precise ser tolerado.
 *
 * @throws `ErroAuditoria` ao encontrar chave (ou campo auditado) de segredo.
 */
export function garantirSemSegredo(detalhe: unknown): void {
  visitar(detalhe, new Set<unknown>());
}

function visitar(valor: unknown, vistos: Set<unknown>): void {
  if (valor === null || typeof valor !== 'object') return;

  // Ciclo em objeto de detalhe é patológico, mas travar o processo por causa do
  // log seria pior que o log incompleto.
  if (vistos.has(valor)) return;
  vistos.add(valor);

  if (Array.isArray(valor)) {
    for (const item of valor) visitar(item, vistos);
    return;
  }

  if (valor instanceof Date) return;

  for (const [chave, conteudo] of Object.entries(valor as Record<string, unknown>)) {
    if (ehSegredo(chave)) {
      throw new ErroAuditoria(`O detalhe do log de auditoria não pode conter "${chave}".`);
    }

    if (chave === 'campo' && typeof conteudo === 'string' && ehSegredo(conteudo)) {
      throw new ErroAuditoria(
        `O log de auditoria não pode registrar alterações do campo "${conteudo}".`,
      );
    }

    visitar(conteudo, vistos);
  }
}

/**
 * Põe um valor na forma que o jsonb guarda e que a comparação entende.
 *
 * - `undefined` e `null` viram `null` — `undefined` não existe em JSON e a chave
 *   simplesmente sumiria da coluna.
 * - `Date` vira ISO. Data inválida vira `null` em vez de `"Invalid Date"`.
 * - Array vira **conjunto ordenado**: as caixas do FOR 004 não têm ordem, e a
 *   tela devolve na ordem em que a pessoa clicou.
 * - Qualquer outro objeto vira texto, para nunca gravar `[object Object]` sem
 *   que alguém perceba na revisão.
 */
function normalizar(valor: unknown): ValorAuditavel {
  if (valor === undefined || valor === null) return null;

  if (valor instanceof Date) {
    return Number.isNaN(valor.getTime()) ? null : valor.toISOString();
  }

  if (Array.isArray(valor)) {
    return [...valor].map((item) => String(item)).sort();
  }

  if (typeof valor === 'string' || typeof valor === 'number' || typeof valor === 'boolean') {
    return valor;
  }

  return String(valor);
}

/** `true` quando os dois valores já normalizados são o mesmo. */
function iguais(a: ValorAuditavel, b: ValorAuditavel): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, indice) => item === b[indice]);
  }
  return a === b;
}

/**
 * As diferenças entre o estado anterior e o novo, campo a campo.
 *
 * **Itera as chaves de `depois`, não as de `antes`.** O formulário de correção
 * só manda os campos da seção que está sendo corrigida (T8.3); tratar a ausência
 * como "apagado" gravaria "nº da RAC: de RAC-1 para nada" — e faria a action
 * mandar apagar o número no banco.
 *
 * Lista vazia é resposta legítima e importante: é ela que faz a action recusar
 * "correção sem alteração nenhuma". Um log com `alteracoes: []` seria uma linha
 * dizendo que algo aconteceu sem dizer o quê, numa tabela que não pode ser limpa
 * depois.
 */
export function alteracoes(
  antes: Readonly<Record<string, unknown>>,
  depois: Readonly<Record<string, unknown>>,
): Alteracao[] {
  const encontradas: Alteracao[] = [];

  for (const campo of Object.keys(depois)) {
    const valorAntes = normalizar(antes[campo]);
    const valorDepois = normalizar(depois[campo]);

    if (!iguais(valorAntes, valorDepois)) {
      encontradas.push({ campo, antes: valorAntes, depois: valorDepois });
    }
  }

  return encontradas;
}

/**
 * O `detalhe` de uma ação que alterou campos: os extras da ação mais as
 * alterações.
 *
 * `alteracoes` entra **por último** de propósito: ela é o conteúdo do log, não
 * um extra. Perdê-la para uma chave homônima do chamador deixaria a linha
 * registrada sem dizer o que mudou — e não há como reconstituir depois.
 */
export function detalheDeAlteracao(
  antes: Readonly<Record<string, unknown>>,
  depois: Readonly<Record<string, unknown>>,
  extras: DetalheAuditoria = {},
): DetalheAuditoria {
  return { ...extras, alteracoes: alteracoes(antes, depois) };
}
