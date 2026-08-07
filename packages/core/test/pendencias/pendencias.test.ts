import { describe, it, expect } from 'vitest';

import { Papel, StatusRnc } from '../../src/enums';
import type { UsuarioSessao } from '../../src/tipos';
import { STATUS_EM_ABERTO } from '../../src/estado/status';
import { GrupoPendencia, pendenciasDe } from '../../src/pendencias';

/**
 * Testes TDD dos grupos de pendência (@rnc/core, src/pendencias) — E5 · T5.3.
 *
 * Escopo §5.3: o modal é **"o que eu preciso responder"**, e não "o que eu
 * enxergo" (isso é a lista, e é a regra de visibilidade). A frase mais
 * explícita da seção é sobre o líder: *"ser líder não faz o modal mostrar
 * pendência dos outros"* — daí o caso 17 comparar o líder com o comum em vez de
 * reescrever a expectativa à mão.
 *
 * **O RGQ também recebe o grupo pessoal, e ele vem primeiro** (decisão 1 do
 * plano). §5.3 lista dois grupos para o RGQ, mas o sistema permite designá-lo
 * como responsável — §11 (premissa 3) parte disso ao dizer que o RGQ pode
 * verificar RNC que ele mesmo tratou. Com apenas dois grupos, essa RNC não
 * pertence a painel nenhum: não é "sem responsável" nem "aguardando
 * verificação", e a pendência existiria sem aparecer para ninguém — exatamente
 * a falha que o modal existe para evitar.
 *
 * Dois invariantes estruturais que os casos 22 e 23 protegem:
 *
 * - **Nenhum grupo aponta para status encerrado** — pendência de RNC encerrada
 *   é trabalho fantasma, e o contador do ícone mostraria número que nunca zera.
 * - **Os grupos de um perfil não se sobrepõem** — é o que permite ao contador
 *   somar tudo com um `OR` só, numa ida ao banco, sem contagem dupla.
 *
 * Funções puras: sem mock, sem banco.
 */

const COMUM: UsuarioSessao = {
  id: 'u1',
  username: 'ana',
  nome: 'Ana Lima',
  papel: Papel.COMUM,
  setorId: 's1',
};
const LIDER: UsuarioSessao = { ...COMUM, papel: Papel.LIDER_SETOR };
const RGQ: UsuarioSessao = { ...COMUM, papel: Papel.RGQ };
const DESCONHECIDO: UsuarioSessao = { ...COMUM, papel: 'DIRETORIA' as Papel };

describe('pendenciasDe — perfis pessoais', () => {
  it('COMUM tem um único grupo: a tratativa que ele precisa responder', () => {
    const grupos = pendenciasDe(COMUM);

    expect(grupos).toHaveLength(1);
    expect(grupos[0].grupo).toBe(GrupoPendencia.MINHA_TRATATIVA);
    expect(grupos[0].where).toEqual({
      status: StatusRnc.EM_TRATATIVA,
      responsavelId: 'u1',
    });
  });

  it('LIDER recebe exatamente o mesmo grupo do comum', () => {
    // A visibilidade ampliada do líder NÃO entra no modal (§5.3). A comparação
    // é contra o resultado do comum, e não contra um literal reescrito: se um
    // dia o grupo pessoal mudar, os dois perfis mudam juntos ou este caso cai.
    const doLider = pendenciasDe(LIDER);

    expect(doLider).toEqual(pendenciasDe(COMUM));
    expect(doLider).toHaveLength(1);

    // E nenhuma condição de setor se infiltrou no `where`.
    const campos = Object.keys(doLider[0].where).sort();
    expect(campos).toEqual(['responsavelId', 'status']);
  });

  it('papel desconhecido recebe só o grupo mais restritivo', () => {
    // Negação por padrão, como em `whereVisibilidade` e em `podeAcessar`: quem
    // o `switch` não conhece cai no ramo de COMUM, nunca no do RGQ — senão um
    // dado de cadastro estranho entregaria a fila inteira da qualidade.
    const grupos = pendenciasDe(DESCONHECIDO);

    expect(grupos).toHaveLength(1);
    expect(grupos[0].grupo).toBe(GrupoPendencia.MINHA_TRATATIVA);
    expect(grupos).toEqual(pendenciasDe(COMUM));
  });
});

describe('pendenciasDe — RGQ', () => {
  it('RGQ recebe três grupos, com a tratativa dele em primeiro lugar', () => {
    const grupos = pendenciasDe(RGQ);

    expect(grupos.map((pendencia) => pendencia.grupo)).toEqual([
      GrupoPendencia.MINHA_TRATATIVA,
      GrupoPendencia.SEM_RESPONSAVEL,
      GrupoPendencia.AGUARDANDO_VERIFICACAO,
    ]);
  });

  it('o grupo pessoal do RGQ filtra pelo id dele, como o de qualquer um', () => {
    const grupos = pendenciasDe(RGQ);
    const pessoal = grupos[0];

    expect(pessoal.grupo).toBe(GrupoPendencia.MINHA_TRATATIVA);
    expect(pessoal.where).toEqual({
      status: StatusRnc.EM_TRATATIVA,
      responsavelId: 'u1',
    });
    // Mesmíssimo `where` do comum — o grupo é o mesmo, não uma variação para o
    // RGQ que acabaria mostrando a tratativa dos outros.
    expect(pessoal.where).toEqual(pendenciasDe(COMUM)[0].where);
  });

  it('o grupo sem responsável exige ABERTA e responsável nulo', () => {
    const grupos = pendenciasDe(RGQ);
    const semResponsavel = grupos.find(
      (pendencia) => pendencia.grupo === GrupoPendencia.SEM_RESPONSAVEL,
    );

    expect(semResponsavel).toBeDefined();
    expect(semResponsavel?.where).toEqual({
      status: StatusRnc.ABERTA,
      responsavelId: null,
    });
  });

  it('o grupo de verificação não filtra por responsável', () => {
    // Quem verifica a eficácia é a Gestão da Qualidade, seja quem for o
    // responsável que tratou — inclusive quando foi o próprio RGQ.
    const grupos = pendenciasDe(RGQ);
    const verificacao = grupos.find(
      (pendencia) => pendencia.grupo === GrupoPendencia.AGUARDANDO_VERIFICACAO,
    );

    expect(verificacao).toBeDefined();
    expect(verificacao?.where).toEqual({ status: StatusRnc.AGUARDANDO_VERIFICACAO });
    expect(Object.keys(verificacao?.where ?? {})).toEqual(['status']);
  });
});

describe('invariantes dos grupos', () => {
  it('nenhum grupo aponta para status encerrado', () => {
    const usuarios: readonly UsuarioSessao[] = [COMUM, LIDER, RGQ];
    const status: StatusRnc[] = [];

    for (const usuario of usuarios) {
      for (const pendencia of pendenciasDe(usuario)) {
        status.push(pendencia.where.status);
      }
    }

    // A partição vem de `estado/status.ts`, não de uma lista reescrita: um
    // status novo classificado como encerrado passa a valer aqui de graça.
    for (const atual of status) {
      expect(STATUS_EM_ABERTO).toContain(atual);
    }
    // A varredura precisa ter olhado o número esperado de grupos: 1 do comum +
    // 1 do líder + 3 do RGQ. Um `length > 0` deixaria passar um perfil que
    // parasse de devolver grupos, e o laço acima ficaria verde sem asserir nada
    // sobre ele.
    expect(usuarios).toHaveLength(3);
    expect(status).toHaveLength(5);
  });

  it('os grupos de um mesmo perfil não se sobrepõem', () => {
    const grupos = pendenciasDe(RGQ);
    const status = grupos.map((pendencia) => pendencia.where.status);

    // Sem esta linha as duas comparações abaixo são vacuosas: com `grupos`
    // vazio, `new Set([]).size === 0 === grupos.length` passa provando o oposto
    // do que o nome do caso promete.
    expect(grupos).toHaveLength(3);

    // Mutuamente exclusivos por status: é o que permite ao contador do ícone
    // usar um `OR` só. Se dois grupos compartilhassem status, o número do sino
    // ficaria maior que a soma real das linhas do modal.
    expect(new Set(status).size).toBe(grupos.length);

    // E os nomes de grupo também são distintos entre si.
    const nomes = grupos.map((pendencia) => pendencia.grupo);
    expect(new Set(nomes).size).toBe(grupos.length);
  });
});
