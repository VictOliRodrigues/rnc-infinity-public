'use server';

/**
 * Server action de abertura do RAC (§7.1 do módulo) — E11 · T11.2 e T11.3.
 *
 * Espinha: `exigirSessao()` → `exigirPapelNaSessao([RGQ])` → Zod compartilhado →
 * `criarRac` → `revalidatePath`. Três decisões que valem registrar:
 *
 * 1. **Só o RGQ abre** (§11, premissa 1) — ao contrário de `abrirRnc`, que é a
 *    única action sem guarda de papel. Papel errado LANÇA `ErroAutorizacao`.
 * 2. **A abertura NÃO assina.** §4 do módulo mostra duas assinaturas — a do
 *    responsável pelo processo (fim do tratamento) e a do RGQ (verificação, E12).
 *    Abrir o RAC é ato administrativo, como a designação do RNC: nenhum
 *    `ModalAssinatura`, nenhuma senha.
 * 3. **Aceita `rncOrigemId`** quando a abertura vem de um RNC reprovado (§5.1/§8):
 *    o vínculo real passa a `Rac.rncOrigemId`, e a forma já vem travada como
 *    "Registro de Saídas Não Conformes" com a descrição pré-preenchida (a tela
 *    monta isso; a action repassa). **Fase D:** o vínculo é lido de `analise.data`
 *    (validado pelo Zod, não mais cru), e o RNC de origem é **conferido** — precisa
 *    existir, ser visível e estar `ENCERRADA_INEFICAZ` (§8); senão `{ ok:false }`.
 * 4. **Aceita `novaAcaoDeId`** quando a abertura é uma **Nova Ação** encadeada de
 *    um RAC reprovado (§7.3/§4). A action escolhe a ação de auditoria por ela:
 *    `RAC_NOVA_ACAO` quando presente, `RAC_ABERTO` caso contrário — o `numero` é
 *    fundido dentro de `criarRac` (E12).
 * 5. **Teto de escrita `criacao:` (T10.5 · Fase soltos).** Cota por usuário
 *    (`MAX_CRIACAO` / 15 min) contra abertura em rajada: CHECK após a guarda de
 *    papel e antes do Zod/consulta ao RNC de origem; INCREMENTO após `criarRac`
 *    com sucesso, SEM `limpar` (o sucesso não zera a chave).
 *
 * A carga para `@rnc/db` é montada campo a campo, nunca por espalhamento da
 * entrada — é o que impede um `status` ou vínculo forjado de chegar à camada de
 * dados. **A trilha nasce na E12** (`LogAuditoria.racId`).
 */

import { revalidatePath } from 'next/cache';

import {
  AcaoAuditoria,
  MAX_CRIACAO,
  Papel,
  StatusRnc,
  criarAberturaRacSchema,
  dataIsoParaData,
  type FormaDeteccao,
} from '@rnc/core';
import { criarRac } from '@rnc/db';

import { carimboAuditoria } from '@/lib/auditoria';
import { obterRnc } from '@/lib/consulta-rnc';
import { dataIsoEmSaoPaulo } from '@/lib/format';
import {
  ErroBloqueio,
  chaveCriacao,
  garantirNaoBloqueado,
  registrarFalha,
} from '@/lib/rate-limit';
import { exigirPapelNaSessao, exigirSessao } from '@/lib/sessao';

export type ResultadoAbrirRac =
  { ok: true; id: string; numero: string } | { ok: false; mensagem: string };

/** Rota da lista de RAC — revalidada quando um RAC nasce. */
const ROTA_LISTA_RAC = '/rac';

export type EntradaAbrirRac = {
  /** Dia inteiro em ISO `AAAA-MM-DD` — ver `@rnc/core/datas`. */
  dataDeteccao: string;
  responsavelProcessoId: string;
  responsavelProcessoSetorId: string;
  formaDeteccao: FormaDeteccao;
  formaDeteccaoRef?: string;
  descricaoNc: string;
  abrangencia: string;
  /** Presente só quando a abertura vem de um RNC reprovado (§5.1/§8). */
  rncOrigemId?: string;
  /** Presente só quando é uma Nova Ação encadeada de um RAC reprovado (§7.3/§4). */
  novaAcaoDeId?: string;
};

/**
 * Abre um RAC e devolve o número gerado.
 *
 * @throws `ErroNaoAutenticado` sem sessão · `ErroAutorizacao` quando quem chama
 *   não é o RGQ (§11, premissa 1).
 */
export async function abrirRac(entrada: EntradaAbrirRac): Promise<ResultadoAbrirRac> {
  // 1. Autenticar e autorizar. Só o RGQ abre RAC.
  const sessao = await exigirSessao();
  exigirPapelNaSessao(sessao, [Papel.RGQ]);

  // 1b. Teto de escrita (T10.5 · chave `criacao:`). DEPOIS da guarda de papel e
  //     ANTES do Zod e da consulta ao RNC de origem: uma cota já estourada não
  //     pode gastar consulta nem escrita. Teto `MAX_CRIACAO`, separado do login.
  //     Bloqueio volta como `{ ok:false }`, nunca lançado.
  try {
    garantirNaoBloqueado(chaveCriacao(sessao.id), new Date(), MAX_CRIACAO);
  } catch (erro) {
    if (erro instanceof ErroBloqueio) return { ok: false, mensagem: erro.message };
    throw erro;
  }

  // 2. Validar. O "hoje" de referência é o do SERVIDOR.
  const schema = criarAberturaRacSchema(dataIsoEmSaoPaulo(new Date()));
  const analise = schema.safeParse(entrada);
  if (!analise.success) {
    return {
      ok: false,
      mensagem: analise.error.issues[0]?.message ?? 'Verifique os campos do formulário.',
    };
  }
  // Os vínculos vêm de `analise.data`, NUNCA da `entrada` crua: até a Fase D eles
  // driblavam o Zod (não declarados no schema) e um id forjado/em branco descia
  // direto para o `create`. Agora são validados (opcionais, não vazios) e lidos
  // daqui.
  const {
    dataDeteccao,
    responsavelProcessoId,
    responsavelProcessoSetorId,
    formaDeteccao,
    formaDeteccaoRef,
    descricaoNc,
    abrangencia,
    rncOrigemId,
    novaAcaoDeId,
  } = analise.data;

  // 3. Validar o RNC de origem quando a abertura vem de um RNC reprovado (§8): ele
  //    precisa existir, ser visível e estar ENCERRADA_INEFICAZ. `obterRnc` aplica a
  //    visibilidade no `where` e devolve `null` para inexistente/fora da
  //    visibilidade. Sem esta checagem, um estado errado só quebraria como um 500
  //    de FK lá no banco; aqui vira `{ ok:false }` legível.
  if (rncOrigemId) {
    const origem = await obterRnc(sessao, rncOrigemId);
    if (!origem || origem.status !== StatusRnc.ENCERRADA_INEFICAZ) {
      return {
        ok: false,
        mensagem:
          'O RNC de origem informado não existe ou não está encerrado como ineficaz.',
      };
    }
  }

  // 4. Escolher a ação de auditoria: Nova Ação encadeada × abertura simples. O
  //    `numero` é fundido dentro de `criarRac` (só existe depois do `create`).
  const acaoAuditoria = novaAcaoDeId ? AcaoAuditoria.RAC_NOVA_ACAO : AcaoAuditoria.RAC_ABERTO;

  // 5. Gravar, campo a campo. `status` é fixado no servidor por `criarRac`; os
  //    vínculos (RNC de origem, RAC pai) são opcionais.
  const rac = await criarRac({
    dataDeteccao: dataIsoParaData(dataDeteccao),
    dataAbertura: new Date(),
    responsavelProcessoId,
    responsavelProcessoSetorId,
    formaDeteccao,
    formaDeteccaoRef,
    rncOrigemId,
    novaAcaoDeId,
    descricaoNc,
    abrangencia,
    auditoria: await carimboAuditoria(sessao.id, acaoAuditoria, {
      responsavelProcesso: responsavelProcessoId,
      formaDeteccao,
      ...(rncOrigemId ? { rncOrigemId } : {}),
      ...(novaAcaoDeId ? { novaAcaoDeId } : {}),
    }),
  });

  // 6b. Conta esta abertura na cota `criacao:` — SEM `limpar`. O sucesso NÃO zera
  //     a chave (como em `abrirRnc`): N aberturas seguidas somam até `MAX_CRIACAO`.
  registrarFalha(chaveCriacao(sessao.id));

  // 6. Revalidar: a lista de RAC ganha o novo registro.
  revalidatePath(ROTA_LISTA_RAC);
  return { ok: true, id: rac.id, numero: rac.numero };
}
