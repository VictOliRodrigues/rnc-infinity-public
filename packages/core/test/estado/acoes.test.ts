import { describe, it, expect } from 'vitest';

import { Papel, StatusRnc } from '../../src/enums';
import { STATUS_ENCERRADOS, ehStatusEncerrado } from '../../src/estado/status';
import {
  AcaoRnc,
  acoesDisponiveis,
  podeExecutar,
  type ContextoAcao,
} from '../../src/estado/acoes';

/**
 * Testes TDD das ações contextuais (@rnc/core, src/estado/acoes) — E5 · T5.4.
 *
 * A matriz de permissões do escopo §6 existia só em prosa: cada action
 * verificava o papel por conta própria e nada respondia "que ações esta pessoa
 * tem nesta RNC agora". `acoesDisponiveis({ papel, status, ehResponsavel })`
 * é essa resposta, e o detalhe (§5.8) a consome para decidir quais botões
 * aparecem.
 *
 *   ABERTA                  → RGQ: DESIGNAR, CANCELAR, CORRIGIR
 *   EM_TRATATIVA            → RGQ: REDESIGNAR, CANCELAR, CORRIGIR (+ TRATAR se
 *                             for o responsável) · responsável: TRATAR
 *   AGUARDANDO_VERIFICACAO  → RGQ: VERIFICAR, CANCELAR, CORRIGIR
 *   encerrados (3)          → RGQ: CORRIGIR · mais ninguém
 *
 * Três coisas que os casos fixam e que a implementação não pode "melhorar":
 *
 * - **Líder de setor nunca ganha ação.** §6 é literal: ele "só ganha
 *   visibilidade". Quem trata é a pessoa designada — e o líder designado trata
 *   por ser a pessoa, não por ser líder (casos 44 e 45, que só fazem sentido em
 *   par).
 * - **Estado terminal não aceita ação DE FLUXO** (E8 · T8.3). Não existe
 *   reabertura (§3) e cancelar exige "não encerrado" — mas §6 é explícito em que
 *   o estado exigido para **editar após assinatura** é literalmente *qualquer*, e
 *   é justamente na RNC encerrada que a correção importa: não sobra nenhum outro
 *   caminho de escrita, e um erro de digitação seria eterno.
 * - **`podeExecutar` e `acoesDisponiveis` são a mesma tabela em duas formas**
 *   (caso 48) — a UI usa a primeira para desabilitar botão, a action usará a
 *   segunda para autorizar. Divergir seria permitir o que a tela esconde.
 *
 * Esta tabela é a semente de `transicao()` (T7.4): aqui se responde "que botão
 * aparece"; lá se responderá "que estado resulta". A ação de UI `VERIFICAR` é
 * uma só — é `transicao` que a desdobra em EFICAZ/INEFICAZ conforme a resposta
 * de "solução adequada".
 *
 * Funções puras: sem mock, sem sessão, sem banco.
 */

/**
 * As três varreduras de invariante saem dos enums de verdade, e não de listas
 * mantidas à mão: um papel novo que ninguém lembrasse de acrescentar aqui
 * passaria pelas varreduras sem nunca ter sido testado. O tamanho de cada uma
 * é fixado em número dentro dos casos, para que crescer o enum quebre o teste
 * em vez de mudar a cobertura em silêncio.
 */
const PAPEIS: readonly Papel[] = Object.values(Papel);
const TODOS_STATUS: readonly StatusRnc[] = Object.values(StatusRnc);
const TODAS_ACOES: readonly AcaoRnc[] = Object.values(AcaoRnc);

function contexto(
  papel: Papel,
  status: StatusRnc,
  ehResponsavel = false,
): ContextoAcao {
  return { papel, status, ehResponsavel };
}

describe('acoesDisponiveis — RGQ', () => {
  it('RGQ em RNC aberta pode designar, cancelar e corrigir', () => {
    const acoes = acoesDisponiveis(contexto(Papel.RGQ, StatusRnc.ABERTA));

    // A ordem é a de exibição: ação principal primeiro, `CANCELAR` e `CORRIGIR`
    // por último — as duas que não fazem o documento avançar.
    expect(acoes).toEqual([AcaoRnc.DESIGNAR, AcaoRnc.CANCELAR, AcaoRnc.CORRIGIR]);
  });

  it('RGQ em tratativa pode redesignar, cancelar e corrigir', () => {
    const acoes = acoesDisponiveis(contexto(Papel.RGQ, StatusRnc.EM_TRATATIVA));

    expect(acoes).toContain(AcaoRnc.REDESIGNAR);
    expect(acoes).toContain(AcaoRnc.CANCELAR);
    expect(acoes).toContain(AcaoRnc.CORRIGIR);
    // O RGQ redesigna, mas não preenche a tratativa alheia: quem assina a
    // seção 2 é o responsável designado (§4 — a assinatura é pessoal).
    expect(acoes).not.toContain(AcaoRnc.TRATAR);
  });

  it('RGQ designado como responsável também pode tratar', () => {
    const acoes = acoesDisponiveis(contexto(Papel.RGQ, StatusRnc.EM_TRATATIVA, true));

    expect(acoes).toContain(AcaoRnc.TRATAR);
    expect(acoes).toContain(AcaoRnc.REDESIGNAR);
    expect(acoes).toContain(AcaoRnc.CANCELAR);
    expect(acoes).toContain(AcaoRnc.CORRIGIR);
  });

  it('RGQ aguardando verificação pode verificar, cancelar e corrigir', () => {
    const acoes = acoesDisponiveis(contexto(Papel.RGQ, StatusRnc.AGUARDANDO_VERIFICACAO));

    expect(acoes).toEqual([AcaoRnc.VERIFICAR, AcaoRnc.CANCELAR, AcaoRnc.CORRIGIR]);

    // Ter sido o responsável que tratou não acrescenta nada nesta altura: a
    // tratativa já está assinada e o que falta é a reinspeção (§11, premissa 3).
    const comoResponsavel = acoesDisponiveis(
      contexto(Papel.RGQ, StatusRnc.AGUARDANDO_VERIFICACAO, true),
    );
    expect(comoResponsavel).toEqual([
      AcaoRnc.VERIFICAR,
      AcaoRnc.CANCELAR,
      AcaoRnc.CORRIGIR,
    ]);
  });
});

/**
 * Correção pós-assinatura (E8 · T8.3) — a sexta ação da matriz.
 *
 * §6 dá a linha inteira: *"Editar após assinatura | RGQ (com justificativa, gera
 * log) | qualquer"*. É a única da matriz cujo estado exigido é literalmente
 * **qualquer** — e a única que **não é transição**: corrigir não muda `status`,
 * então `AcaoTransicao` continua com seis membros (ver `transicao.test.ts`).
 */
describe('CORRIGIR — a ação de §6 sem estado exigido', () => {
  it('RGQ pode corrigir RNC aberta', () => {
    expect(
      podeExecutar(AcaoRnc.CORRIGIR, contexto(Papel.RGQ, StatusRnc.ABERTA, false)),
    ).toBe(true);
  });

  it('RGQ pode corrigir RNC encerrada como eficaz', () => {
    // É o caso que §6 existe para permitir: sem ele, um erro de digitação numa
    // RNC encerrada seria eterno — não há reabertura (§3) nem outra escrita.
    expect(
      podeExecutar(
        AcaoRnc.CORRIGIR,
        contexto(Papel.RGQ, StatusRnc.ENCERRADA_EFICAZ, false),
      ),
    ).toBe(true);
  });

  it('RGQ pode corrigir RNC cancelada', () => {
    expect(
      podeExecutar(AcaoRnc.CORRIGIR, contexto(Papel.RGQ, StatusRnc.CANCELADA, false)),
    ).toBe(true);
  });

  it('comum não corrige nem a RNC que ele emitiu', () => {
    // Ele ENXERGA o documento (é o emitente) e mesmo assim não o corrige:
    // enxergar e poder editar campo assinado são regras diferentes (§3).
    expect(
      podeExecutar(AcaoRnc.CORRIGIR, contexto(Papel.COMUM, StatusRnc.ABERTA, false)),
    ).toBe(false);
  });

  it('líder de setor não corrige', () => {
    // §6: o líder "só ganha visibilidade". `CORRIGIR` é `soRgq`, o mesmo
    // predicado de `DESIGNAR` e `CANCELAR`.
    expect(
      podeExecutar(
        AcaoRnc.CORRIGIR,
        contexto(Papel.LIDER_SETOR, StatusRnc.EM_TRATATIVA, false),
      ),
    ).toBe(false);
  });

  it('responsável designado não corrige a própria tratativa', () => {
    // Pessoa certa para TRATAR, papel errado para CORRIGIR — o par que separa as
    // duas guardas. Corrigir a própria seção depois de assiná-la seria burlar a
    // regra transversal de §3 sem passar pelo RGQ.
    const ctx = contexto(Papel.COMUM, StatusRnc.EM_TRATATIVA, true);

    expect(podeExecutar(AcaoRnc.CORRIGIR, ctx)).toBe(false);
    // Não vacuidade: o mesmo contexto autoriza a ação que de fato é dele.
    expect(podeExecutar(AcaoRnc.TRATAR, ctx)).toBe(true);
  });

  it('RNC encerrada oferece corrigir e nada mais ao RGQ', () => {
    const acoes = acoesDisponiveis(
      contexto(Papel.RGQ, StatusRnc.ENCERRADA_INEFICAZ, false),
    );

    // Nenhuma ação de fluxo ressuscita: não há designação, tratativa,
    // verificação nem cancelamento depois do fim (§3, sem reabertura).
    expect(acoes).toEqual([AcaoRnc.CORRIGIR]);
  });
});

describe('acoesDisponiveis — responsável designado e demais perfis', () => {
  it('responsável designado pode tratar', () => {
    const acoes = acoesDisponiveis(contexto(Papel.COMUM, StatusRnc.EM_TRATATIVA, true));

    expect(acoes).toEqual([AcaoRnc.TRATAR]);
  });

  it('comum que não é o responsável não tem ação', () => {
    // Ele pode até ENXERGAR a RNC (é o emitente, por exemplo) — enxergar e
    // poder agir são regras diferentes.
    const acoes = acoesDisponiveis(contexto(Papel.COMUM, StatusRnc.EM_TRATATIVA, false));

    expect(acoes).toEqual([]);
  });

  it('comum não trata RNC que ainda não foi designada', () => {
    // Sem designação não há responsável, e tratar antes disso pularia a etapa
    // que o RGQ controla.
    const acoes = acoesDisponiveis(contexto(Papel.COMUM, StatusRnc.ABERTA, false));

    expect(acoes).toEqual([]);
  });

  it('líder de setor não tem ação em nenhum estado', () => {
    // §6: o líder "só ganha visibilidade". Varredura sobre o enum inteiro para
    // que um status novo não abra uma brecha por omissão.
    for (const status of TODOS_STATUS) {
      const acoes = acoesDisponiveis(contexto(Papel.LIDER_SETOR, status, false));

      expect(acoes).toEqual([]);
    }
    expect(TODOS_STATUS.length).toBe(6);
  });

  it('líder designado como responsável trata, como qualquer um', () => {
    // O par com o caso anterior é o ponto: o que dá a ação é ser a PESSOA
    // designada, não o papel. Uma implementação que barrasse o líder por papel
    // passaria no caso 44 e travaria a tratativa dele aqui.
    const acoes = acoesDisponiveis(contexto(Papel.LIDER_SETOR, StatusRnc.EM_TRATATIVA, true));

    expect(acoes).toEqual([AcaoRnc.TRATAR]);
    expect(acoes).toEqual(
      acoesDisponiveis(contexto(Papel.COMUM, StatusRnc.EM_TRATATIVA, true)),
    );
  });
});

describe('invariantes da matriz', () => {
  it('RNC encerrada não aceita ação de fluxo, nem do RGQ', () => {
    // Os terminais vêm da partição de `estado/status.ts`, não de uma lista
    // reescrita aqui. Sem reabertura (§3), a única ação que sobra é a correção
    // de §6 — e só para o RGQ (E8 · T8.3).
    let combinacoes = 0;

    for (const papel of PAPEIS) {
      for (const status of STATUS_ENCERRADOS) {
        for (const ehResponsavel of [false, true]) {
          const acoes = acoesDisponiveis(contexto(papel, status, ehResponsavel));

          // Esperado derivado da regra ("é RGQ?"), não escrito combinação por
          // combinação.
          expect(acoes).toEqual(papel === Papel.RGQ ? [AcaoRnc.CORRIGIR] : []);

          // E nenhuma ação de fluxo escapa, para papel nenhum: designar, tratar,
          // verificar ou cancelar depois do fim seria reabertura disfarçada.
          for (const deFluxo of [
            AcaoRnc.DESIGNAR,
            AcaoRnc.REDESIGNAR,
            AcaoRnc.TRATAR,
            AcaoRnc.VERIFICAR,
            AcaoRnc.CANCELAR,
          ]) {
            expect(acoes).not.toContain(deFluxo);
          }

          combinacoes += 1;
        }
      }
    }

    // Número fixado, e não derivado do tamanho das próprias listas: uma
    // partição vazia zeraria o laço e os dois lados da igualdade ao mesmo
    // tempo, e o caso ficaria verde sem ter chamado `acoesDisponiveis` uma vez.
    expect(PAPEIS).toHaveLength(3);
    expect(STATUS_ENCERRADOS).toHaveLength(3);
    expect(combinacoes).toBe(18);
  });

  it('cancelar só aparece em RNC não encerrada, e só para o RGQ', () => {
    const esperados: boolean[] = [];

    for (const papel of PAPEIS) {
      for (const status of TODOS_STATUS) {
        for (const ehResponsavel of [false, true]) {
          const acoes = acoesDisponiveis(contexto(papel, status, ehResponsavel));

          // Esperado derivado da regra ("RGQ" + "não encerrado"), não escrito
          // combinação por combinação.
          const esperado = papel === Papel.RGQ && !ehStatusEncerrado(status);

          expect(acoes.includes(AcaoRnc.CANCELAR)).toBe(esperado);
          esperados.push(esperado);
        }
      }
    }

    // A varredura precisa ter exercitado os DOIS lados da regra, em número
    // fixado: 3 papéis × 6 status × 2 valores de `ehResponsavel` = 36, dos quais
    // exatamente 6 (o RGQ nos 3 status em aberto) mostram CANCELAR. Sem isto o
    // caso ficaria verde com qualquer uma das listas vazia — e "só para o RGQ"
    // estaria provado por nenhuma combinação.
    expect(esperados).toHaveLength(36);
    expect(esperados.filter(Boolean)).toHaveLength(6);
  });

  it('podeExecutar concorda com acoesDisponiveis em toda combinação', () => {
    const observados: boolean[] = [];
    const tamanhos: number[] = [];

    for (const papel of PAPEIS) {
      for (const status of TODOS_STATUS) {
        for (const ehResponsavel of [false, true]) {
          const ctx = contexto(papel, status, ehResponsavel);
          const acoes = acoesDisponiveis(ctx);
          tamanhos.push(acoes.length);

          for (const acao of TODAS_ACOES) {
            const permitido = podeExecutar(acao, ctx);

            // Nenhum esperado literal: um lado da regra confere o outro.
            expect(permitido).toBe(acoes.includes(acao));
            observados.push(permitido);
          }
        }
      }
    }

    // 3 papéis × 6 status × 2 valores de `ehResponsavel` × 6 ações = 216, em
    // número fixado e não derivado do tamanho das próprias listas. Eram 180 até
    // E7; `CORRIGIR` (E8 · T8.3) é a sexta ação da matriz.
    expect(PAPEIS).toHaveLength(3);
    expect(TODOS_STATUS).toHaveLength(6);
    expect(TODAS_ACOES).toHaveLength(6);
    expect(tamanhos).toHaveLength(36);
    expect(observados).toHaveLength(216);

    // A varredura exercitou os dois resultados **em número literal** — duas
    // funções que negassem tudo também "concordariam" uma com a outra, e um
    // `toContain(true)` genérico não pegaria uma linha a menos na matriz.
    //
    // Os 27 permitidos, conferíveis à mão:
    //   ABERTA                  → RGQ × 2 `ehResponsavel` × 3 ações  =  6
    //   EM_TRATATIVA            → RGQ f: 3 · RGQ t: 4 · COMUM t: 1 · LÍDER t: 1 = 9
    //   AGUARDANDO_VERIFICACAO  → RGQ × 2 × 3 ações                  =  6
    //   3 encerrados            → RGQ × 2 × CORRIGIR                 =  6
    // Eram 15 até E7; `CORRIGIR` acrescenta exatamente 12 (RGQ × 6 status × 2).
    expect(observados.filter(Boolean)).toHaveLength(27);
    expect(observados.filter((permitido) => !permitido)).toHaveLength(189);

    // Nenhum contexto perdeu ação e nenhum ganhou o documento inteiro.
    expect(Math.max(...tamanhos)).toBe(4);
    expect(Math.min(...tamanhos)).toBe(0);
  });
});
