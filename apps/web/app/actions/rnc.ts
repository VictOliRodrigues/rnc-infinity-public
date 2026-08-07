'use server';

/**
 * Server action de abertura de RNC (escopo §5.4) — E4 · T4.2 e T4.3.
 *
 * Espinha: `exigirSessao()` → Zod compartilhado → `confirmarAssinatura` →
 * `criarRnc` → `revalidatePath`. Quatro decisões que valem registrar, porque
 * cada uma parece um descuido quando lida isolada:
 *
 * 1. **Não há guarda de papel, e isso é deliberado.** A matriz §6 diz "Abrir RNC
 *    — qualquer usuário ativo — sem estado exigido": é a ÚNICA ação do sistema
 *    sem `exigirPapelNaSessao`. O chão de fábrica abre RNC; fechar essa porta
 *    fecharia a entrada do processo inteiro. Não "conserte" a ausência.
 * 2. **Emitente e setor vêm da sessão, nunca do cliente.** A RNC é assinada
 *    eletronicamente (§4); aceitar o emitente de fora deixaria qualquer um
 *    assinar em nome de outra pessoa.
 * 3. **Valida ANTES de assinar.** Argon2id é caro por projeto e consome uma
 *    tentativa do rate limit (5/15min). Recusar por descrição vazia depois de
 *    gastar uma tentativa aproximaria a pessoa de um bloqueio de 15 minutos por
 *    causa de um erro de formulário.
 * 4. **Erro de assinatura volta como `{ ok: false, mensagem }`.** O contrato do
 *    `ModalAssinatura` é `onConfirmar` **lançar** para a mensagem aparecer
 *    dentro do modal — mas o Next **redige mensagens de erro lançadas por server
 *    action em produção**, e a pessoa veria um texto genérico no lugar de "Senha
 *    incorreta" ou da hora de liberação do bloqueio. Então a mensagem viaja como
 *    dado e quem lança é o formulário. `ErroNaoAutenticado` continua **lançando**
 *    (como nas actions de E3): para sessão morta, a resposta certa é a navegação
 *    seguinte levar ao login.
 * 5. **Teto de escrita `criacao:` (T10.5 · Fase soltos).** Uma cota por usuário
 *    (`MAX_CRIACAO` na janela de 15 min) barra criação em rajada: CHECK logo após
 *    a sessão (antes do Zod e do Argon2id) e INCREMENTO após `criarRnc` com
 *    sucesso, SEM `limpar` — o sucesso não zera a chave. Teto próprio, separado
 *    do 5/15 do login.
 *
 * **Log de auditoria (E8 · T8.1):** §9 lista "criação" e "cada assinatura" — a
 * abertura é as duas ao mesmo tempo. O carimbo é montado **aqui** (só a action
 * conhece a sessão e o IP) e gravado dentro da transação de `criarRnc`, que já
 * existia por causa da numeração. O `numero` gerado é fundido ao detalhe lá
 * dentro: é a única informação do log que só nasce depois do `create`.
 */

import { revalidatePath } from 'next/cache';

import {
  AcaoAuditoria,
  MAX_CRIACAO,
  criarAberturaSchema,
  dataIsoParaData,
  type TipoNaoConformidade,
} from '@rnc/core';
import { criarRnc } from '@rnc/db';

import { ErroAssinaturaRecusada, confirmarAssinatura } from '@/lib/assinatura';
import { carimboAuditoria } from '@/lib/auditoria';
import { dataIsoEmSaoPaulo } from '@/lib/format';
import {
  ErroBloqueio,
  chaveCriacao,
  garantirNaoBloqueado,
  registrarFalha,
} from '@/lib/rate-limit';
import { exigirSessao } from '@/lib/sessao';

export type ResultadoAbertura =
  | { ok: true; id: string; numero: string }
  | { ok: false; mensagem: string };

/** Rota da lista de RNC (E5 · T5.2) — revalidada quando uma RNC nasce. */
const ROTA_LISTA_RNC = '/rnc';

export type EntradaAbrirRnc = {
  /** Dia inteiro em ISO `AAAA-MM-DD` — ver `@rnc/core/datas`. */
  dataOcorrido: string;
  tipos: TipoNaoConformidade[];
  terceiroEnvolvido?: string;
  descricao: string;
  /** Reconfirmação de senha do modal de assinatura (§4). */
  senha: string;
};

/**
 * Abre uma RNC assinada pelo emitente e devolve o número gerado.
 *
 * @throws `ErroNaoAutenticado` quando não há sessão.
 */
export async function abrirRnc(entrada: EntradaAbrirRnc): Promise<ResultadoAbertura> {
  // 1. Autenticar. Sem guarda de papel — ver nota 1 do módulo.
  const sessao = await exigirSessao();

  // 1b. Teto de escrita (T10.5 · chave `criacao:`). Barra criação em rajada logo
  //     após a sessão, ANTES do Zod e do Argon2id — assinar é caro e uma cota já
  //     estourada não pode gastar CPU. O teto é `MAX_CRIACAO` (generoso, separado
  //     do 5/15 do login). Bloqueio volta como `{ ok:false }`, nunca lançado.
  try {
    garantirNaoBloqueado(chaveCriacao(sessao.id), new Date(), MAX_CRIACAO);
  } catch (erro) {
    if (erro instanceof ErroBloqueio) return { ok: false, mensagem: erro.message };
    throw erro;
  }

  // 2. Validar. O "hoje" de referência é o do SERVIDOR: o cliente calcula o
  //    dele só para o `max` do campo, e um envio programático ignora o `max`.
  const schema = criarAberturaSchema(dataIsoEmSaoPaulo(new Date()));
  const analise = schema.safeParse(entrada);

  if (!analise.success) {
    return {
      ok: false,
      mensagem:
        analise.error.issues[0]?.message ?? 'Verifique os campos do formulário.',
    };
  }

  const { dataOcorrido, tipos, terceiroEnvolvido, descricao } = analise.data;

  // 3. Assinar (§4). Só agora a senha é verificada.
  let carimbo;
  try {
    carimbo = await confirmarAssinatura(entrada.senha);
  } catch (erro) {
    // Recusa e bloqueio são resposta de formulário, não falha de sistema.
    if (erro instanceof ErroAssinaturaRecusada || erro instanceof ErroBloqueio) {
      return { ok: false, mensagem: erro.message };
    }
    throw erro;
  }

  // 4. Gravar. Campo a campo, nunca `...entrada`: é o que impede a senha em
  //    claro e um `emitenteId` forjado de escorregarem para a camada de dados.
  //    `dataAbertura` e `assinadoEmitenteEm` recebem o MESMO objeto — uma
  //    diferença de segundos apareceria como inconsistência no FOR 004 (E9).
  const rnc = await criarRnc({
    emitenteId: sessao.id,
    emitenteSetorId: sessao.setorId,
    dataAbertura: carimbo.assinadoEm,
    dataOcorrido: dataIsoParaData(dataOcorrido),
    tipos: [...tipos],
    terceiroEnvolvido,
    descricao,
    assinadoEmitenteEm: carimbo.assinadoEm,
    // 5. Auditar (§9). O carimbo é montado campo a campo, como a carga: a senha
    //    em claro não pode chegar a um jsonb append-only, de onde não sairia
    //    nunca mais. O **nome** acompanha o id porque a linha do tempo precisa
    //    continuar legível anos depois, sem depender de um cadastro que pode ter
    //    sido inativado (§2 — usuário nunca é excluído).
    auditoria: await carimboAuditoria(sessao.id, AcaoAuditoria.RNC_ABERTA, {
      emitente: sessao.nome,
      emitenteUsername: sessao.username,
      emitenteSetorId: sessao.setorId,
      tipos: [...tipos],
      dataOcorrido,
    }),
  });

  // Conta esta abertura na cota `criacao:` — SEM `limpar`. O sucesso NÃO zera a
  // chave (ao contrário do login): é o incremento tardio que faz N aberturas
  // seguidas somarem até o teto de `MAX_CRIACAO`.
  registrarFalha(chaveCriacao(sessao.id));

  revalidatePath(ROTA_LISTA_RNC);
  return { ok: true, id: rnc.id, numero: rnc.numero };
}
