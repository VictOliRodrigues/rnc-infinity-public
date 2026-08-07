import { describe, it, expect } from 'vitest';

import { Papel, StatusRnc } from '../../src/enums';
import { STATUS_EM_ABERTO, STATUS_ENCERRADOS } from '../../src/estado/status';
import { AcaoRnc, podeExecutar, type ContextoAcao } from '../../src/estado/acoes';
import {
  AcaoTransicao,
  ErroTransicao,
  acaoDeUi,
  destinoDe,
  transicao,
} from '../../src/estado/transicao';

/**
 * Testes TDD da máquina de estados (@rnc/core, src/estado/transicao) —
 * E7 · T7.4, casos 1 a 13 do plano.
 *
 * Até aqui o **estado resultante** de uma ação não existia como conceito no
 * domínio: estava escrito como literal dentro de cada `updateMany` de
 * `packages/db/src/rnc.ts`, e a tabela de `estado/acoes.ts` só respondia *"que
 * botão aparece"*. `transicao(acao, ctx)` é a resposta à outra metade da
 * pergunta — *"que estado resulta"* — e é a **única** fonte dela.
 *
 *   | Ação (`AcaoTransicao`) | Ação de UI  | De                     | Para                   |
 *   |------------------------|-------------|------------------------|------------------------|
 *   | `DESIGNAR`             | `DESIGNAR`  | `ABERTA`               | `EM_TRATATIVA`         |
 *   | `REDESIGNAR`           | `REDESIGNAR`| `EM_TRATATIVA`         | `EM_TRATATIVA`         |
 *   | `TRATAR`               | `TRATAR`    | `EM_TRATATIVA`         | `AGUARDANDO_VERIFICACAO` |
 *   | `VERIFICAR_EFICAZ`     | `VERIFICAR` | `AGUARDANDO_VERIFICACAO` | `ENCERRADA_EFICAZ`   |
 *   | `VERIFICAR_INEFICAZ`   | `VERIFICAR` | `AGUARDANDO_VERIFICACAO` | `ENCERRADA_INEFICAZ` |
 *   | `CANCELAR`             | `CANCELAR`  | qualquer não encerrado  | `CANCELADA`           |
 *
 * Quatro decisões do plano ficam presas aqui:
 *
 * - **A assinatura é `transicao(acao, ctx)`, não `transicao(status, acao, papel)`**
 *   (decisão 1). `TRATAR` é autorizada pela **pessoa** designada, não pelo papel
 *   (T6.4): o líder designado trata por ser a pessoa. Com `papel` sozinho o caso
 *   8 seria impossível de escrever.
 * - **A guarda não é reescrita, é delegada** (decisão 2). `transicao` consulta
 *   `podeExecutar(acaoDeUi(acao), ctx)` na **mesma** tabela de `acoes.ts`. Uma
 *   segunda tabela de papéis/estados aqui dentro seria a divergência que T7.4
 *   existe para acabar — e é o caso 12 que a impede de nascer.
 * - **`VERIFICAR_EFICAZ` e `VERIFICAR_INEFICAZ` apontam ambas para
 *   `AcaoRnc.VERIFICAR`.** É assim que "uma tabela só" continua verdadeiro com
 *   duas saídas: a ação de UI é uma, o destino é que se desdobra conforme a
 *   resposta de "solução adequada" (§5.7).
 * - **Estado terminal não tem saída, nem para o RGQ** (§3, sem reabertura). Não
 *   por uma regra nova, mas porque a tabela de `acoes.ts` já não lista ação
 *   nenhuma para os três encerrados — o caso 10 é o que garante que continue
 *   assim depois de `transicao` existir.
 *
 * Funções puras: sem mock, sem sessão, sem banco, sem relógio.
 */

/**
 * As varreduras saem dos enums de verdade, e não de listas mantidas à mão: um
 * papel ou um status novo que ninguém lembrasse de acrescentar aqui passaria
 * pelas varreduras sem nunca ter sido exercitado. O tamanho de cada lista é
 * fixado em número dentro dos casos, para que crescer o enum quebre o teste em
 * vez de mudar a cobertura em silêncio.
 */
const PAPEIS: readonly Papel[] = Object.values(Papel);
const TODOS_STATUS: readonly StatusRnc[] = Object.values(StatusRnc);
const TODAS_TRANSICOES: readonly AcaoTransicao[] = Object.values(AcaoTransicao);

function contexto(
  papel: Papel,
  status: StatusRnc,
  ehResponsavel = false,
): ContextoAcao {
  return { papel, status, ehResponsavel };
}

/**
 * O `ErroTransicao` que a chamada lançou, com mensagem útil quando ela **não**
 * lançou (ou lançou outra coisa).
 *
 * Ancorar o tipo é obrigatório: um `toThrow()` solto seria satisfeito por um
 * `TypeError` de implementação incompleta, e a recusa nunca seria provada.
 */
function erroDe(executar: () => unknown): ErroTransicao {
  let devolvido: unknown;

  try {
    devolvido = executar();
  } catch (erro) {
    if (erro instanceof ErroTransicao) return erro;
    throw new Error(`esperava ErroTransicao, e veio outro erro: ${String(erro)}`);
  }

  throw new Error(
    `esperava ErroTransicao, mas a transição foi permitida e devolveu: ${String(devolvido)}`,
  );
}

describe('transicao — as seis transições permitidas', () => {
  it('designa uma RNC aberta e leva para tratativa', () => {
    const destino = transicao(
      AcaoTransicao.DESIGNAR,
      contexto(Papel.RGQ, StatusRnc.ABERTA),
    );

    // §5.5: designar é o que tira a RNC da fila do RGQ e a põe na de alguém.
    expect(destino).toBe(StatusRnc.EM_TRATATIVA);
  });

  it('redesigna sem tirar a RNC da tratativa', () => {
    const destino = transicao(
      AcaoTransicao.REDESIGNAR,
      contexto(Papel.RGQ, StatusRnc.EM_TRATATIVA),
    );

    // `EM_TRATATIVA → EM_TRATATIVA` (§5.5): a origem muda entre designar e
    // redesignar, o destino não. Um destino derivado da ORIGEM faria a
    // designação a partir de `ABERTA` gravar `ABERTA` de volta.
    expect(destino).toBe(StatusRnc.EM_TRATATIVA);

    // A mesma origem, outra ação, outro destino: é o que prova que quem decide o
    // resultado é a AÇÃO, e não o estado de onde se parte.
    expect(destino).not.toBe(
      transicao(AcaoTransicao.TRATAR, contexto(Papel.COMUM, StatusRnc.EM_TRATATIVA, true)),
    );
  });

  it('a tratativa assinada segue para a verificação', () => {
    const destino = transicao(
      AcaoTransicao.TRATAR,
      contexto(Papel.COMUM, StatusRnc.EM_TRATATIVA, true),
    );

    // Papel `COMUM` de propósito: quem autoriza `TRATAR` é ser a **pessoa**
    // designada (`ehResponsavel: true`), não o papel (T6.4). É esta assimetria
    // que obriga `transicao` a receber o contexto inteiro, e não só o papel.
    expect(destino).toBe(StatusRnc.AGUARDANDO_VERIFICACAO);
  });

  it('solução adequada encerra como eficaz', () => {
    const destino = transicao(
      AcaoTransicao.VERIFICAR_EFICAZ,
      contexto(Papel.RGQ, StatusRnc.AGUARDANDO_VERIFICACAO),
    );

    expect(destino).toBe(StatusRnc.ENCERRADA_EFICAZ);
  });

  it('solução inadequada encerra como ineficaz', () => {
    const destino = transicao(
      AcaoTransicao.VERIFICAR_INEFICAZ,
      contexto(Papel.RGQ, StatusRnc.AGUARDANDO_VERIFICACAO),
    );

    // O par com o caso anterior é o ponto: a ação de UI é UMA (`VERIFICAR`), e
    // são estas duas entradas que a desdobram (§5.7 — "Sim" encerra eficaz,
    // "Não" encerra ineficaz com o nº da RAC). Uma implementação que devolvesse
    // o mesmo destino para as duas passaria em um dos casos e falharia no outro.
    expect(destino).toBe(StatusRnc.ENCERRADA_INEFICAZ);
    expect(destino).not.toBe(
      transicao(
        AcaoTransicao.VERIFICAR_EFICAZ,
        contexto(Papel.RGQ, StatusRnc.AGUARDANDO_VERIFICACAO),
      ),
    );
  });

  it('o RGQ cancela a partir de qualquer estado em aberto', () => {
    const destinos: StatusRnc[] = [];

    // "Qualquer não encerrado" (§6) é literalmente a partição de
    // `estado/status.ts` — reescrever os três status à mão aqui criaria a
    // quarta cópia dela.
    for (const status of STATUS_EM_ABERTO) {
      destinos.push(transicao(AcaoTransicao.CANCELAR, contexto(Papel.RGQ, status)));
    }

    // Número fixado, e não derivado do tamanho da própria lista iterada: uma
    // partição vazia zeraria o laço e o caso ficaria verde sem ter chamado
    // `transicao` uma única vez.
    expect(STATUS_EM_ABERTO).toHaveLength(3);
    expect(destinos).toHaveLength(3);
    expect(destinos).toEqual([
      StatusRnc.CANCELADA,
      StatusRnc.CANCELADA,
      StatusRnc.CANCELADA,
    ]);
  });
});

describe('transicao — transições proibidas', () => {
  it('o líder de setor não designa nem verifica', () => {
    // §6 é literal: o líder "só ganha visibilidade". Ele ENXERGA a RNC do setor
    // dele — e é justamente por enxergar que precisa ser barrado aqui.
    const negadas = [
      () =>
        transicao(AcaoTransicao.DESIGNAR, contexto(Papel.LIDER_SETOR, StatusRnc.ABERTA)),
      () =>
        transicao(
          AcaoTransicao.VERIFICAR_EFICAZ,
          contexto(Papel.LIDER_SETOR, StatusRnc.AGUARDANDO_VERIFICACAO),
        ),
      () =>
        transicao(
          AcaoTransicao.VERIFICAR_INEFICAZ,
          contexto(Papel.LIDER_SETOR, StatusRnc.AGUARDANDO_VERIFICACAO),
        ),
    ];

    for (const chamada of negadas) {
      expect(erroDe(chamada)).toBeInstanceOf(ErroTransicao);
    }

    // Contraste obrigatório: o ESTADO das três chamadas acima é o certo. O que
    // as barra é o papel. Sem este par, uma implementação que negasse tudo
    // passaria neste caso — e a recusa não estaria provada.
    expect(transicao(AcaoTransicao.DESIGNAR, contexto(Papel.RGQ, StatusRnc.ABERTA))).toBe(
      StatusRnc.EM_TRATATIVA,
    );
    expect(
      transicao(
        AcaoTransicao.VERIFICAR_EFICAZ,
        contexto(Papel.RGQ, StatusRnc.AGUARDANDO_VERIFICACAO),
      ),
    ).toBe(StatusRnc.ENCERRADA_EFICAZ);
  });

  it('quem não é o designado não envia a tratativa', () => {
    // O RGQ é o perfil mais poderoso do sistema e mesmo assim não trata RNC
    // alheia: assinar a seção 2 de outra pessoa é falsificação de assinatura
    // eletrônica (§4). `ehResponsavel: false` é a única diferença para o caso 3.
    const erro = erroDe(() =>
      transicao(AcaoTransicao.TRATAR, contexto(Papel.RGQ, StatusRnc.EM_TRATATIVA, false)),
    );

    expect(erro).toBeInstanceOf(ErroTransicao);

    // Par obrigatório: o MESMO papel, o MESMO estado, com `ehResponsavel: true`,
    // passa. É o que prova que a guarda olha a pessoa, e não o papel (§11,
    // premissa 3 — o RGQ pode ser designado responsável).
    expect(
      transicao(AcaoTransicao.TRATAR, contexto(Papel.RGQ, StatusRnc.EM_TRATATIVA, true)),
    ).toBe(StatusRnc.AGUARDANDO_VERIFICACAO);
  });

  it('não se verifica uma RNC que ainda está em tratativa', () => {
    // Papel certo, estado errado — o que isola a guarda de ESTADO da de papel.
    // Verificar aqui encerraria o documento pulando a tratativa assinada, que é
    // a seção 2 inteira do FOR 004.
    const erro = erroDe(() =>
      transicao(AcaoTransicao.VERIFICAR_EFICAZ, contexto(Papel.RGQ, StatusRnc.EM_TRATATIVA)),
    );

    expect(erro).toBeInstanceOf(ErroTransicao);

    // E o mesmo RGQ, no estado certo, verifica.
    expect(
      transicao(
        AcaoTransicao.VERIFICAR_EFICAZ,
        contexto(Papel.RGQ, StatusRnc.AGUARDANDO_VERIFICACAO),
      ),
    ).toBe(StatusRnc.ENCERRADA_EFICAZ);
  });

  it('nenhuma ação sai de um estado encerrado, nem para o RGQ', () => {
    let combinacoes = 0;

    // Papel RGQ e `ehResponsavel: true`: o contexto MAIS permissivo que existe.
    // Se alguma ação escapasse de um estado terminal, seria aqui.
    for (const status of STATUS_ENCERRADOS) {
      for (const acao of TODAS_TRANSICOES) {
        expect(erroDe(() => transicao(acao, contexto(Papel.RGQ, status, true)))).toBeInstanceOf(
          ErroTransicao,
        );
        combinacoes += 1;
      }
    }

    // Números fixados, e não derivados do tamanho das próprias listas: uma
    // partição vazia (ou um `AcaoTransicao` sem membros) zeraria o laço e os
    // dois lados da igualdade ao mesmo tempo.
    expect(STATUS_ENCERRADOS).toHaveLength(3);
    expect(TODAS_TRANSICOES).toHaveLength(6);
    expect(combinacoes).toBe(18);
  });

  it('o erro de transição diz o estado e a ação', () => {
    const erro = erroDe(() =>
      transicao(AcaoTransicao.VERIFICAR_EFICAZ, contexto(Papel.RGQ, StatusRnc.ABERTA)),
    );

    // A mensagem é o que aparece no log e no diagnóstico de produção. "Transição
    // inválida" sem dizer QUAL deixa quem investiga sem nada: as seis transições
    // falham com o mesmo texto.
    expect(erro.message).toContain(StatusRnc.ABERTA);
    expect(erro.message).toContain(AcaoTransicao.VERIFICAR_EFICAZ);

    // `name` próprio, como `ErroAutorizacao`: é por ele que o erro se distingue
    // de um `Error` genérico depois de serializado.
    expect(erro.name).toBe('ErroTransicao');
  });
});

describe('coerência com a tabela de acoes.ts', () => {
  it('transicao e podeExecutar concordam em toda combinação', () => {
    let percorridos = 0;
    const permitidos: string[] = [];
    const negados: string[] = [];

    for (const papel of PAPEIS) {
      for (const status of TODOS_STATUS) {
        for (const ehResponsavel of [false, true]) {
          const ctx = contexto(papel, status, ehResponsavel);

          for (const acao of TODAS_TRANSICOES) {
            percorridos += 1;

            // Nenhum esperado literal: ele sai do OUTRO lado da regra — a mesma
            // tabela que a UI lê para montar os botões. Divergir seria permitir
            // no servidor o que a tela esconde, ou o contrário.
            const permitido = podeExecutar(acaoDeUi(acao), ctx);
            const rotulo = `${acao} · ${papel} · ${status} · ${ehResponsavel}`;

            if (permitido) {
              expect(transicao(acao, ctx)).toBe(destinoDe(acao));
              permitidos.push(rotulo);
            } else {
              expect(erroDe(() => transicao(acao, ctx))).toBeInstanceOf(ErroTransicao);
              negados.push(rotulo);
            }
          }
        }
      }
    }

    // Cardinalidade fixada em número: 3 papéis × 6 status × 2 valores de
    // `ehResponsavel` × 6 transições = 216.
    expect(PAPEIS).toHaveLength(3);
    expect(TODOS_STATUS).toHaveLength(6);
    expect(TODAS_TRANSICOES).toHaveLength(6);
    expect(percorridos).toBe(216);

    // E a varredura exercitou os DOIS resultados, em número literal — duas
    // implementações que negassem tudo também "concordariam" uma com a outra, e
    // um `toContain(true)` genérico não pegaria uma tabela com uma linha a
    // menos. Os 17 permitidos são: DESIGNAR e CANCELAR em `ABERTA` (2 + 2, o
    // RGQ com os dois valores de `ehResponsavel`), TRATAR em `EM_TRATATIVA` (3,
    // um por papel, com `ehResponsavel: true`), REDESIGNAR e CANCELAR em
    // `EM_TRATATIVA` (2 + 2), e VERIFICAR_EFICAZ, VERIFICAR_INEFICAZ e CANCELAR
    // em `AGUARDANDO_VERIFICACAO` (2 + 2 + 2).
    expect(permitidos).toHaveLength(17);
    expect(negados).toHaveLength(199);

    // A ligação que sustenta a varredura inteira: cada transição declara a ação
    // de UI que a governa, e `VERIFICAR_EFICAZ`/`VERIFICAR_INEFICAZ` declaram a
    // MESMA (decisão 2). É assim que "uma tabela só" continua verdadeiro com
    // duas saídas — e é por isso que os 17 permitidos incluem `VERIFICAR` duas
    // vezes. Uma transição apontando para ação fora da matriz §6 nunca seria
    // permitida, e a varredura ficaria verde com ela negada em 216 combinações.
    expect(acaoDeUi(AcaoTransicao.DESIGNAR)).toBe(AcaoRnc.DESIGNAR);
    expect(acaoDeUi(AcaoTransicao.REDESIGNAR)).toBe(AcaoRnc.REDESIGNAR);
    expect(acaoDeUi(AcaoTransicao.TRATAR)).toBe(AcaoRnc.TRATAR);
    expect(acaoDeUi(AcaoTransicao.VERIFICAR_EFICAZ)).toBe(AcaoRnc.VERIFICAR);
    expect(acaoDeUi(AcaoTransicao.VERIFICAR_INEFICAZ)).toBe(AcaoRnc.VERIFICAR);
    expect(acaoDeUi(AcaoTransicao.CANCELAR)).toBe(AcaoRnc.CANCELAR);
  });

  it('destinoDe cobre as seis ações e nunca devolve estado em aberto indevido', () => {
    const destinos = TODAS_TRANSICOES.map((acao) => destinoDe(acao));

    // Âncora literal: `toHaveLength(TODAS_TRANSICOES.length)` seria verde com o
    // const object vazio, e é esse o buraco que este caso existe para tapar.
    expect(destinos).toHaveLength(6);
    for (const destino of destinos) {
      expect(TODOS_STATUS).toContain(destino);
    }

    // Cada entrada do mapa, uma a uma. É o que recusa o destino ERRADO — uma
    // varredura que só cobrasse "está no enum" aceitaria `CANCELAR → ABERTA`.
    expect(destinoDe(AcaoTransicao.DESIGNAR)).toBe(StatusRnc.EM_TRATATIVA);
    expect(destinoDe(AcaoTransicao.REDESIGNAR)).toBe(StatusRnc.EM_TRATATIVA);
    expect(destinoDe(AcaoTransicao.TRATAR)).toBe(StatusRnc.AGUARDANDO_VERIFICACAO);
    expect(destinoDe(AcaoTransicao.VERIFICAR_EFICAZ)).toBe(StatusRnc.ENCERRADA_EFICAZ);
    expect(destinoDe(AcaoTransicao.VERIFICAR_INEFICAZ)).toBe(StatusRnc.ENCERRADA_INEFICAZ);
    expect(destinoDe(AcaoTransicao.CANCELAR)).toBe(StatusRnc.CANCELADA);

    // As três saídas do ciclo terminam em estado encerrado, e as três de
    // andamento não. Um `CANCELAR` que devolvesse estado em aberto deixaria a
    // RNC cancelada continuar aparecendo como pendência de alguém (§3).
    for (const acao of [
      AcaoTransicao.VERIFICAR_EFICAZ,
      AcaoTransicao.VERIFICAR_INEFICAZ,
      AcaoTransicao.CANCELAR,
    ]) {
      expect(STATUS_ENCERRADOS).toContain(destinoDe(acao));
    }
    for (const acao of [
      AcaoTransicao.DESIGNAR,
      AcaoTransicao.REDESIGNAR,
      AcaoTransicao.TRATAR,
    ]) {
      expect(STATUS_EM_ABERTO).toContain(destinoDe(acao));
    }

    // E nenhuma transição aponta para ação de UI inventada fora da matriz §6 —
    // `rotuloAcao`/`rotaAcao` da web desenhariam um botão sem texto e sem
    // destino para ela.
    for (const acao of TODAS_TRANSICOES) {
      expect(Object.values(AcaoRnc)).toContain(acaoDeUi(acao));
    }
  });

  it('CORRIGIR não é transição — a matriz cresceu, a máquina de estados não', () => {
    // E8 · T8.3 acrescentou `AcaoRnc.CORRIGIR` à matriz §6, liberada ao RGQ nos
    // **seis** status. Ela é a única ação da matriz **sem transição
    // correspondente**: corrigir não muda `status` — conserta o conteúdo de um
    // campo já assinado, com justificativa e log (§3 e §6).
    //
    // Sem este caso, o caminho "natural" de uma revisão futura seria acrescentar
    // um `AcaoTransicao.CORRIGIR` com `destino` igual à origem — e aí a correção
    // passaria a **gravar `status`**, que é exatamente a reabertura pela porta
    // dos fundos que §3 proíbe.
    expect(TODAS_TRANSICOES).toHaveLength(6);
    expect(Object.values(AcaoRnc)).toHaveLength(6);

    for (const acao of TODAS_TRANSICOES) {
      expect(acaoDeUi(acao)).not.toBe(AcaoRnc.CORRIGIR);
    }

    // Não vacuidade: as outras cinco ações da matriz TÊM transição. Uma tabela
    // vazia satisfaria a varredura acima.
    const acoesUi = TODAS_TRANSICOES.map((acao) => acaoDeUi(acao));
    for (const comTransicao of [
      AcaoRnc.DESIGNAR,
      AcaoRnc.REDESIGNAR,
      AcaoRnc.TRATAR,
      AcaoRnc.VERIFICAR,
      AcaoRnc.CANCELAR,
    ]) {
      expect(acoesUi).toContain(comTransicao);
    }
    expect(new Set(acoesUi).size).toBe(5);
  });
});
