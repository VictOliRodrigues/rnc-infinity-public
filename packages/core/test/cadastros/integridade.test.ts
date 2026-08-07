import { describe, it, expect } from 'vitest';

import { Papel } from '../../src/enums';
import {
  ErroIntegridade,
  deixaSemRgqAtivo,
  garantirRgqAtivoRemanescente,
  impedimentosInativacaoSetor,
  type SituacaoUsuario,
} from '../../src/cadastros/integridade';

/**
 * Testes TDD das regras de integridade dos cadastros (@rnc/core,
 * cadastros/integridade).
 *
 * Duas regras distintas, com dureza deliberadamente diferente:
 *
 * - **Último RGQ ativo é bloqueio duro** (escopo §2: "o sistema não permite
 *   ficar sem RGQ ativo"). Cobre os DOIS caminhos que levam ao mesmo desastre:
 *   inativar o único RGQ e rebaixar o único RGQ. Um deles sozinho não fecha a
 *   invariante — quem só bloqueasse `ativo: false` deixaria a administração do
 *   sistema morrer por uma troca de perfil.
 * - **Inativação de setor é AVISO, não bloqueio** (escopo §5.10: "não pode ser
 *   inativado *sem aviso*"). Aqui a função só relata os impedimentos; quem
 *   decide se pede confirmação é a action.
 *
 * `totalRgqAtivos` **inclui o alvo** quando ele é RGQ ativo — quem conta é a
 * action. Os casos 5 e 8 são os que fixam o efeito desse contrato: só há perda
 * quando o alvo **contribuía** para o total e deixa de contribuir.
 *
 * Funções puras: sem mock, sem banco, sem sessão.
 */

const RGQ_ATIVO: SituacaoUsuario = { papel: Papel.RGQ, ativo: true };
const RGQ_INATIVO: SituacaoUsuario = { papel: Papel.RGQ, ativo: false };
const LIDER_ATIVO: SituacaoUsuario = { papel: Papel.LIDER_SETOR, ativo: true };
const COMUM_ATIVO: SituacaoUsuario = { papel: Papel.COMUM, ativo: true };
const COMUM_INATIVO: SituacaoUsuario = { papel: Papel.COMUM, ativo: false };

describe('deixaSemRgqAtivo / garantirRgqAtivoRemanescente', () => {
  it('bloqueia inativar o último RGQ ativo', () => {
    const deixaSem = deixaSemRgqAtivo(RGQ_ATIVO, RGQ_INATIVO, 1);

    expect(deixaSem).toBe(true);
    expect(() => garantirRgqAtivoRemanescente(RGQ_ATIVO, RGQ_INATIVO, 1)).toThrow(
      ErroIntegridade,
    );
  });

  it('bloqueia rebaixar o último RGQ ativo para líder de setor', () => {
    // Segundo caminho da mesma invariante: a conta continua ativa, mas deixa de
    // ser RGQ — e o sistema fica sem quem administre cadastros.
    const deixaSem = deixaSemRgqAtivo(RGQ_ATIVO, LIDER_ATIVO, 1);

    expect(deixaSem).toBe(true);
    expect(() => garantirRgqAtivoRemanescente(RGQ_ATIVO, LIDER_ATIVO, 1)).toThrow(
      ErroIntegridade,
    );
  });

  it('bloqueia rebaixar o último RGQ ativo para comum', () => {
    const deixaSem = deixaSemRgqAtivo(RGQ_ATIVO, COMUM_ATIVO, 1);

    expect(deixaSem).toBe(true);
    expect(() => garantirRgqAtivoRemanescente(RGQ_ATIVO, COMUM_ATIVO, 1)).toThrow(
      ErroIntegridade,
    );
  });

  it('permite inativar um RGQ quando existe outro RGQ ativo', () => {
    const deixaSem = deixaSemRgqAtivo(RGQ_ATIVO, RGQ_INATIVO, 2);

    expect(deixaSem).toBe(false);
    expect(() => garantirRgqAtivoRemanescente(RGQ_ATIVO, RGQ_INATIVO, 2)).not.toThrow();
  });

  it('permite alterar o último RGQ sem mexer em papel nem em situação', () => {
    // Trocar só o nome ou o setor do único RGQ não muda a contagem em nada.
    // Uma implementação que olhasse apenas `totalRgqAtivos === 1` barraria esta
    // edição inofensiva e travaria a própria tela de cadastro.
    //
    // `desejado` é um objeto ESTRUTURALMENTE igual e distinto (não a mesma
    // referência): passar `RGQ_ATIVO` duas vezes deixaria passar uma
    // implementação com atalho de identidade (`if (atual === desejado) return
    // false`), que nunca chegaria a comparar `papel` e `ativo` — e o caso de
    // borda que este teste existe para cobrir ficaria sem cobertura real.
    const desejado: SituacaoUsuario = { ...RGQ_ATIVO };

    const deixaSem = deixaSemRgqAtivo(RGQ_ATIVO, desejado, 1);

    expect(deixaSem).toBe(false);
    expect(() => garantirRgqAtivoRemanescente(RGQ_ATIVO, desejado, 1)).not.toThrow();
  });

  it('permite inativar usuário comum', () => {
    const deixaSem = deixaSemRgqAtivo(COMUM_ATIVO, COMUM_INATIVO, 1);

    expect(deixaSem).toBe(false);
    expect(() => garantirRgqAtivoRemanescente(COMUM_ATIVO, COMUM_INATIVO, 1)).not.toThrow();
  });

  it('permite promover um comum a RGQ', () => {
    // A mudança só aumenta o total de RGQ ativos — não há o que proteger.
    const deixaSem = deixaSemRgqAtivo(COMUM_ATIVO, RGQ_ATIVO, 1);

    expect(deixaSem).toBe(false);
    expect(() => garantirRgqAtivoRemanescente(COMUM_ATIVO, RGQ_ATIVO, 1)).not.toThrow();
  });

  it('não conta como perda quem já estava inativo', () => {
    // O alvo é RGQ, mas inativo: ele não entra em `totalRgqAtivos` (que aqui é
    // 0) e portanto nada se perde ao rebaixá-lo. Barrar este caso travaria a
    // limpeza de contas antigas para sempre.
    const deixaSem = deixaSemRgqAtivo(RGQ_INATIVO, COMUM_INATIVO, 0);

    expect(deixaSem).toBe(false);
    expect(() => garantirRgqAtivoRemanescente(RGQ_INATIVO, COMUM_INATIVO, 0)).not.toThrow();
  });
});

describe('impedimentosInativacaoSetor', () => {
  it('aponta usuários ativos e RNC em aberto como impedimentos de inativar setor', () => {
    const impedimentos = impedimentosInativacaoSetor({ usuariosAtivos: 3, rncsEmAberto: 2 });

    expect(impedimentos).toEqual(['USUARIOS_ATIVOS', 'RNC_EM_ABERTO']);
  });

  it('setor sem usuários ativos e sem RNC em aberto não tem impedimento', () => {
    // Lista vazia é o sinal de "pode inativar direto, sem pedir confirmação".
    const impedimentos = impedimentosInativacaoSetor({ usuariosAtivos: 0, rncsEmAberto: 0 });

    expect(impedimentos).toEqual([]);
  });

  it('aponta só o impedimento que existe', () => {
    const impedimentos = impedimentosInativacaoSetor({ usuariosAtivos: 0, rncsEmAberto: 1 });

    expect(impedimentos).toEqual(['RNC_EM_ABERTO']);
  });
});
