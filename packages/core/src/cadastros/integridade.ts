/**
 * Regras de integridade dos cadastros administrativos (E3 · T3.1 e T3.3).
 *
 * Duas regras com dureza deliberadamente diferente — a diferença vem das
 * fontes, não de preferência:
 *
 * - **Último RGQ ativo é bloqueio duro.** Escopo §2 é explícito: "o sistema não
 *   permite ficar sem RGQ ativo. Inativar ou rebaixar o último é bloqueado com
 *   mensagem explícita". Não há confirmação que valha derrubar o acesso
 *   administrativo do sistema inteiro — sem RGQ ninguém cria conta, reseta senha
 *   nem designa responsável, e não existe autocadastro para sair do buraco.
 * - **Inativação de setor é AVISO, não bloqueio.** Escopo §5.10: setor com
 *   usuários ativos ou RNC em aberto "não pode ser inativado *sem aviso*".
 *   Aqui a função apenas **relata** os impedimentos; quem decide pedir
 *   confirmação (e quem reconta no servidor) é a server action.
 *
 * Funções puras: sem banco, sem sessão. Quem conta é a camada web.
 */

import { Papel } from '../enums';

/** Uma mudança de cadastro violaria uma invariante do sistema. */
export class ErroIntegridade extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = 'ErroIntegridade';
  }
}

/**
 * O par (perfil, situação) de um usuário — o suficiente para decidir se ele
 * conta como "RGQ ativo". Deliberadamente menor que o `Usuario` do Prisma:
 * nome, setor e `senhaHash` não influenciam esta regra.
 */
export type SituacaoUsuario = {
  papel: Papel;
  ativo: boolean;
};

/** `true` quando este par conta para o total de RGQ ativos. */
function contaComoRgqAtivo(situacao: SituacaoUsuario): boolean {
  return situacao.papel === Papel.RGQ && situacao.ativo;
}

/**
 * `true` se aplicar `desejado` sobre `atual` deixaria o sistema sem nenhum RGQ
 * ativo.
 *
 * Cobre os **dois** caminhos que levam ao mesmo desastre: inativar o único RGQ
 * (`ativo: false`) e rebaixá-lo (`papel ≠ RGQ`). Bloquear só o primeiro deixaria
 * a administração do sistema morrer por uma troca de perfil.
 *
 * @param atual Perfil e situação como estão gravados hoje.
 * @param desejado Perfil e situação depois da alteração.
 * @param totalRgqAtivos Quantos RGQ ativos existem **agora**, incluindo o
 *   próprio alvo quando ele é RGQ ativo. Quem conta é a action
 *   (`usuario.count({ where: { papel: RGQ, ativo: true } })`) — o contrato
 *   precisa estar dito aqui, senão o off-by-one só aparece em produção.
 */
export function deixaSemRgqAtivo(
  atual: SituacaoUsuario,
  desejado: SituacaoUsuario,
  totalRgqAtivos: number,
): boolean {
  // Quem já não contribuía para o total não pode fazer o total cair. Barrar
  // aqui travaria para sempre a limpeza de contas antigas (um RGQ já inativo
  // sendo rebaixado, por exemplo).
  if (!contaComoRgqAtivo(atual)) return false;

  // Continua sendo RGQ ativo: o total não muda. É o caso de trocar só o nome ou
  // o setor do único RGQ — inofensivo, e barrá-lo travaria a própria tela.
  if (contaComoRgqAtivo(desejado)) return false;

  // O alvo contribuía e deixa de contribuir: só sobra problema se ele era o
  // último. `<=` e não `===` porque um total já zerado (dado inconsistente)
  // também não pode liberar a mudança — negação por padrão.
  return totalRgqAtivos <= 1;
}

/**
 * Versão imperativa de `deixaSemRgqAtivo` para a espinha da server action:
 * segue em frente ou interrompe.
 *
 * @throws `ErroIntegridade` com a mensagem que a tela mostra ao RGQ.
 */
export function garantirRgqAtivoRemanescente(
  atual: SituacaoUsuario,
  desejado: SituacaoUsuario,
  totalRgqAtivos: number,
): void {
  if (deixaSemRgqAtivo(atual, desejado, totalRgqAtivos)) {
    throw new ErroIntegridade(
      'Este é o último usuário da Gestão da Qualidade ativo. ' +
        'Promova outra pessoa antes de inativar ou alterar o perfil deste usuário.',
    );
  }
}

/** O que segura a inativação de um setor (escopo §5.10). */
export type ImpedimentoSetor = 'USUARIOS_ATIVOS' | 'RNC_EM_ABERTO';

/**
 * Impedimentos para inativar um setor. **Lista vazia = pode inativar direto**,
 * sem pedir confirmação.
 *
 * Isto NÃO bloqueia: o escopo §5.10 pede aviso, não impedimento. A action usa a
 * lista para montar o aviso e só grava quando a confirmação chega.
 *
 * A ordem é estável (usuários antes de RNC) para o aviso na tela não mudar de
 * ordem entre uma abertura e outra do diálogo.
 */
export function impedimentosInativacaoSetor(contagens: {
  usuariosAtivos: number;
  rncsEmAberto: number;
}): ImpedimentoSetor[] {
  const impedimentos: ImpedimentoSetor[] = [];

  if (contagens.usuariosAtivos > 0) impedimentos.push('USUARIOS_ATIVOS');
  if (contagens.rncsEmAberto > 0) impedimentos.push('RNC_EM_ABERTO');

  return impedimentos;
}
