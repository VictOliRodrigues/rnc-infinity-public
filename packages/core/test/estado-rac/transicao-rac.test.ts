import { describe, it, expect } from 'vitest';

import { Papel, StatusRac } from '../../src/enums';
import { AcaoRac, podeExecutarRac, type ContextoAcaoRac } from '../../src/estado-rac/acoes-rac';
import {
  AcaoTransicaoRac,
  ErroTransicaoRac,
  acaoDeUiRac,
  destinoDeRac,
  transicaoRac,
} from '../../src/estado-rac/transicao-rac';

/**
 * Testes TDD da máquina de estados do RAC (@rnc/core,
 * src/estado-rac/transicao-rac) — E11 (tratamento) + **E12** (verificação e
 * cancelamento).
 *
 * **Espelha `estado/transicao.ts` do RNC**: duas leituras da mesma matriz +
 * `transicaoRac` delegando a `podeExecutarRac`. A guarda NÃO é reescrita aqui —
 * cada `AcaoTransicaoRac` declara a ação de UI que a governa e o destino, e a
 * autorização volta para a tabela de `acoes-rac.ts`.
 *
 *   | AcaoTransicaoRac    | Ação de UI | De                     | Para                 | Quem |
 *   |---------------------|------------|------------------------|----------------------|------|
 *   | TRATAR              | TRATAR     | ABERTO                 | EM_TRATAMENTO        | resp. processo |
 *   | CONCLUIR            | CONCLUIR   | EM_TRATAMENTO          | AGUARDANDO_VERIF.    | resp. processo |
 *   | VERIFICAR_EFICAZ    | VERIFICAR  | AGUARDANDO_VERIFICACAO | ENCERRADO_EFICAZ     | RGQ |
 *   | VERIFICAR_INEFICAZ  | VERIFICAR  | AGUARDANDO_VERIFICACAO | ENCERRADO_INEFICAZ   | RGQ |
 *   | CANCELAR            | CANCELAR   | não encerrado          | CANCELADO            | RGQ |
 *
 * Como no RNC, `VERIFICAR` (UI) se desdobra em `VERIFICAR_EFICAZ`/
 * `VERIFICAR_INEFICAZ`: a resposta "Eficaz?" escolhe a transição; a UI oferece um
 * botão só. E **`CONCLUIR_ACAO` NÃO é transição** — marca `RacAcao.concluida`, não
 * `Rac.status` —, como `CORRIGIR` no RNC: fica fora de `AcaoTransicaoRac`.
 *
 * Funções puras: sem mock, sem sessão, sem banco.
 */

const PAPEIS: readonly Papel[] = Object.values(Papel);
const TODOS_STATUS: readonly StatusRac[] = Object.values(StatusRac);
const TODAS_TRANSICOES: readonly AcaoTransicaoRac[] = Object.values(AcaoTransicaoRac);

function contexto(
  papel: Papel,
  status: StatusRac,
  ehResponsavelProcesso = false,
  ehResponsavelAcao = false,
): ContextoAcaoRac {
  return { papel, status, ehResponsavelProcesso, ehResponsavelAcao };
}

describe('transicaoRac — caminho feliz', () => {
  it('TRATAR leva de ABERTO a EM_TRATAMENTO', () => {
    const destino = transicaoRac(
      AcaoTransicaoRac.TRATAR,
      contexto(Papel.COMUM, StatusRac.ABERTO, true),
    );

    expect(destino).toBe(StatusRac.EM_TRATAMENTO);
  });

  it('CONCLUIR leva de EM_TRATAMENTO a AGUARDANDO_VERIFICACAO', () => {
    const destino = transicaoRac(
      AcaoTransicaoRac.CONCLUIR,
      contexto(Papel.COMUM, StatusRac.EM_TRATAMENTO, true),
    );

    expect(destino).toBe(StatusRac.AGUARDANDO_VERIFICACAO);
  });

  it('VERIFICAR_EFICAZ encerra eficaz a partir de AGUARDANDO_VERIFICACAO (RGQ)', () => {
    const destino = transicaoRac(
      AcaoTransicaoRac.VERIFICAR_EFICAZ,
      contexto(Papel.RGQ, StatusRac.AGUARDANDO_VERIFICACAO),
    );

    expect(destino).toBe(StatusRac.ENCERRADO_EFICAZ);
  });

  it('VERIFICAR_INEFICAZ encerra ineficaz (o outro ramo do desdobramento)', () => {
    const destino = transicaoRac(
      AcaoTransicaoRac.VERIFICAR_INEFICAZ,
      contexto(Papel.RGQ, StatusRac.AGUARDANDO_VERIFICACAO),
    );

    expect(destino).toBe(StatusRac.ENCERRADO_INEFICAZ);
  });

  it('CANCELAR leva a CANCELADO em EM_TRATAMENTO (RGQ)', () => {
    const destino = transicaoRac(
      AcaoTransicaoRac.CANCELAR,
      contexto(Papel.RGQ, StatusRac.EM_TRATAMENTO),
    );

    expect(destino).toBe(StatusRac.CANCELADO);
  });
});

describe('transicaoRac — recusas', () => {
  it('transição de tratamento por pessoa errada lança ErroTransicaoRac', () => {
    // Estado certo, pessoa errada — inclusive o RGQ, que não é o responsável pelo
    // processo. Ancorado por TIPO: um `toThrow()` solto seria satisfeito por
    // qualquer erro.
    for (const papel of PAPEIS) {
      expect(() =>
        transicaoRac(AcaoTransicaoRac.TRATAR, contexto(papel, StatusRac.ABERTO, false)),
      ).toThrow(ErroTransicaoRac);
    }
  });

  it('verificação por não-RGQ é proibida', () => {
    // Estado certo (AGUARDANDO_VERIFICACAO), papel errado: só o RGQ verifica.
    expect(() =>
      transicaoRac(
        AcaoTransicaoRac.VERIFICAR_INEFICAZ,
        contexto(Papel.COMUM, StatusRac.AGUARDANDO_VERIFICACAO, true, true),
      ),
    ).toThrow(ErroTransicaoRac);
  });

  it('cancelar um RAC já encerrado é proibido', () => {
    // Estado terminal sem saída (§4). Nem o RGQ cancela o que já encerrou.
    expect(() =>
      transicaoRac(AcaoTransicaoRac.CANCELAR, contexto(Papel.RGQ, StatusRac.ENCERRADO_EFICAZ)),
    ).toThrow(ErroTransicaoRac);
  });

  it('verificar num estado que não é o de verificação é proibido', () => {
    expect(() =>
      transicaoRac(AcaoTransicaoRac.VERIFICAR_EFICAZ, contexto(Papel.RGQ, StatusRac.EM_TRATAMENTO)),
    ).toThrow(ErroTransicaoRac);
  });
});

describe('CONCLUIR_ACAO não é transição', () => {
  it('não aparece entre as transições, e TRANSICOES_RAC tem 5 linhas', () => {
    // Marcar uma ação concluída muda `RacAcao.concluida`, não `Rac.status` — como
    // `CORRIGIR` no RNC. Deixá-la virar transição gravaria `status` na conclusão
    // de uma linha do plano: reabertura pela porta dos fundos que §4 proíbe.
    const chaves = Object.keys(AcaoTransicaoRac);

    expect(chaves).not.toContain('CONCLUIR_ACAO');
    expect(TODAS_TRANSICOES).toHaveLength(5);

    // A ação existe na matriz de ações (é lá que ela mora), só não é transição.
    expect(Object.values(AcaoRac)).toContain(AcaoRac.CONCLUIR_ACAO);
    // ... e não há transição cuja ação de UI seja CONCLUIR_ACAO.
    const acoesDeUi = TODAS_TRANSICOES.map((t) => acaoDeUiRac(t));
    expect(acoesDeUi).not.toContain(AcaoRac.CONCLUIR_ACAO);
  });
});

describe('destinoDeRac e acaoDeUiRac — anunciar sem autorizar', () => {
  it('destinoDeRac anuncia o destino sem lançar', () => {
    // Existe separada de `transicaoRac` para a tela anunciar o resultado antes de
    // executá-lo (confirmação de irreversibilidade do encerramento). Não autoriza.
    expect(destinoDeRac(AcaoTransicaoRac.CONCLUIR)).toBe(StatusRac.AGUARDANDO_VERIFICACAO);
    expect(destinoDeRac(AcaoTransicaoRac.TRATAR)).toBe(StatusRac.EM_TRATAMENTO);
    expect(destinoDeRac(AcaoTransicaoRac.VERIFICAR_EFICAZ)).toBe(StatusRac.ENCERRADO_EFICAZ);
    expect(destinoDeRac(AcaoTransicaoRac.VERIFICAR_INEFICAZ)).toBe(StatusRac.ENCERRADO_INEFICAZ);
    expect(destinoDeRac(AcaoTransicaoRac.CANCELAR)).toBe(StatusRac.CANCELADO);
  });

  it('acaoDeUiRac liga cada transição à ação da matriz que a governa', () => {
    // É o que permite `transicaoRac` DELEGAR a guarda a `podeExecutarRac` em vez
    // de reescrevê-la. As duas verificações apontam para a MESMA ação de UI.
    expect(acaoDeUiRac(AcaoTransicaoRac.TRATAR)).toBe(AcaoRac.TRATAR);
    expect(acaoDeUiRac(AcaoTransicaoRac.CONCLUIR)).toBe(AcaoRac.CONCLUIR);
    expect(acaoDeUiRac(AcaoTransicaoRac.VERIFICAR_EFICAZ)).toBe(AcaoRac.VERIFICAR);
    expect(acaoDeUiRac(AcaoTransicaoRac.VERIFICAR_INEFICAZ)).toBe(AcaoRac.VERIFICAR);
    expect(acaoDeUiRac(AcaoTransicaoRac.CANCELAR)).toBe(AcaoRac.CANCELAR);
  });
});

describe('coerência entre transicaoRac e podeExecutarRac', () => {
  it('transicaoRac concorda com podeExecutarRac em toda combinação', () => {
    // A varredura: 3 papéis × 6 status × 2 `ehResponsavelProcesso` × 2
    // `ehResponsavelAcao` × 5 transições = 360 casos. Para cada combinação,
    // `transicaoRac` autoriza exatamente quando `podeExecutarRac(acaoDeUiRac(t),
    // ctx)` autoriza — o esperado sai do outro lado da regra, não de um literal.
    const permitidosTransicao: boolean[] = [];
    const permitidosPodeExecutar: boolean[] = [];

    for (const papel of PAPEIS) {
      for (const status of TODOS_STATUS) {
        for (const ehProc of [false, true]) {
          for (const ehAcao of [false, true]) {
            const ctx = contexto(papel, status, ehProc, ehAcao);

            for (const transicaoAcao of TODAS_TRANSICOES) {
              const autorizadoPeloPredicado = podeExecutarRac(acaoDeUiRac(transicaoAcao), ctx);

              let transicionou = false;
              let destino: StatusRac | null = null;
              try {
                destino = transicaoRac(transicaoAcao, ctx);
                transicionou = true;
              } catch (erro) {
                expect(erro).toBeInstanceOf(ErroTransicaoRac);
              }

              // Os dois lados concordam: transicionou se e só se o predicado libera.
              expect(transicionou).toBe(autorizadoPeloPredicado);
              // E, quando transicionou, o destino é o que `destinoDeRac` anuncia —
              // a autorização não muda o destino, só decide se ele sai.
              if (transicionou) {
                expect(destino).toBe(destinoDeRac(transicaoAcao));
              }

              permitidosTransicao.push(transicionou);
              permitidosPodeExecutar.push(autorizadoPeloPredicado);
            }
          }
        }
      }
    }

    // Número literal — os dois lados foram exercitados. Permitidos:
    //   TRATAR 6 · CONCLUIR 6 · VERIFICAR_EFICAZ 4 · VERIFICAR_INEFICAZ 4 · CANCELAR 12
    // = 32 permitidos, 328 negados. Duas implementações que negassem tudo também
    // "concordariam"; por isso a contagem, e não um `toContain`.
    expect(PAPEIS).toHaveLength(3);
    expect(TODOS_STATUS).toHaveLength(6);
    expect(TODAS_TRANSICOES).toHaveLength(5);
    expect(permitidosTransicao).toHaveLength(360);
    expect(permitidosTransicao.filter(Boolean)).toHaveLength(32);
    expect(permitidosPodeExecutar.filter(Boolean)).toHaveLength(32);
  });
});
