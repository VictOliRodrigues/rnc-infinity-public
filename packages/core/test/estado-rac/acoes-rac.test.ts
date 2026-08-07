import { describe, it, expect } from 'vitest';

import { Papel, StatusRac } from '../../src/enums';
import {
  AcaoRac,
  acoesDisponiveisRac,
  podeExecutarRac,
  type ContextoAcaoRac,
} from '../../src/estado-rac/acoes-rac';

/**
 * Testes TDD das ações contextuais do RAC (@rnc/core, src/estado-rac/acoes-rac)
 * — E11 (tratamento) + **E12** (verificação, cancelamento, conclusão de ação).
 *
 * **Espelha `estado/acoes.ts` do RNC de propósito** (não é abstração
 * compartilhada): o RAC tem o próprio ciclo de vida e o próprio par de leituras
 * da matriz. A matriz nasceu MÍNIMA em E11 e **cresce na mesma tabela** na E12,
 * exatamente como a do RNC cresceu de E5 a E8.
 *
 *   | Estado                   | RGQ                  | Resp. processo | Resp. de ação   |
 *   |--------------------------|----------------------|----------------|-----------------|
 *   | ABERTO                   | CANCELAR             | TRATAR         | —               |
 *   | EM_TRATAMENTO            | CANCELAR             | CONCLUIR       | CONCLUIR_ACAO   |
 *   | AGUARDANDO_VERIFICACAO   | VERIFICAR, CANCELAR  | —              | —               |
 *   | encerrados (3)           | —                    | —              | —               |
 *
 * O que os casos fixam:
 *
 * - **`TRATAR`/`CONCLUIR` e `CONCLUIR_ACAO` são autorizadas pela PESSOA**
 *   (`ehResponsavelProcesso`/`ehResponsavelAcao`), não pelo papel — como `TRATAR`
 *   no RNC. Só `VERIFICAR`/`CANCELAR` são `soRgq`.
 * - **`CONCLUIR_ACAO` é ação, não transição** (marca `RacAcao.concluida`, não
 *   `Rac.status`) — como `CORRIGIR` no RNC. Ela existe aqui, mas fica **fora** de
 *   `AcaoTransicaoRac` (ver `transicao-rac.test.ts`).
 * - **Estado terminal não oferece ação de fluxo** — sem reabertura (§4 do módulo).
 * - **`podeExecutarRac` e `acoesDisponiveisRac` são a mesma tabela em duas
 *   formas**: a UI monta os botões com a primeira, a action autoriza com a
 *   segunda. Divergir seria permitir o que a tela esconde.
 *
 * Funções puras: sem mock, sem sessão, sem banco.
 */

/**
 * As varreduras saem dos enums de verdade, não de listas mantidas à mão: um
 * papel ou status novo que ninguém acrescentasse aqui passaria sem ter sido
 * testado. O tamanho de cada varredura é fixado em número literal para que
 * crescer o enum quebre o teste em vez de mudar a cobertura em silêncio.
 */
const PAPEIS: readonly Papel[] = Object.values(Papel);
const TODOS_STATUS: readonly StatusRac[] = Object.values(StatusRac);
const TODAS_ACOES: readonly AcaoRac[] = Object.values(AcaoRac);

function contexto(
  papel: Papel,
  status: StatusRac,
  ehResponsavelProcesso = false,
  ehResponsavelAcao = false,
): ContextoAcaoRac {
  return { papel, status, ehResponsavelProcesso, ehResponsavelAcao };
}

describe('acoesDisponiveisRac — o responsável pelo processo', () => {
  it('trata um RAC aberto', () => {
    // Autorizado pela PESSOA: o papel é COMUM e mesmo assim ele trata,
    // porque é o responsável pelo processo designado (como TRATAR no RNC).
    const acoes = acoesDisponiveisRac(contexto(Papel.COMUM, StatusRac.ABERTO, true));

    expect(acoes).toEqual([AcaoRac.TRATAR]);
    expect(podeExecutarRac(AcaoRac.TRATAR, contexto(Papel.COMUM, StatusRac.ABERTO, true))).toBe(
      true,
    );
  });

  it('conclui um RAC em tratamento', () => {
    // A segunda etapa: de EM_TRATAMENTO para AGUARDANDO_VERIFICACAO.
    const acoes = acoesDisponiveisRac(contexto(Papel.COMUM, StatusRac.EM_TRATAMENTO, true));

    expect(acoes).toEqual([AcaoRac.CONCLUIR]);
    expect(
      podeExecutarRac(AcaoRac.CONCLUIR, contexto(Papel.COMUM, StatusRac.EM_TRATAMENTO, true)),
    ).toBe(true);
  });

  it('trata sendo líder ou RGQ, porque o que conta é ser a pessoa', () => {
    // Não vacuidade da regra "pela pessoa": o mesmo contexto com papéis
    // diferentes autoriza igual, desde que `ehResponsavelProcesso` seja true.
    for (const papel of PAPEIS) {
      expect(acoesDisponiveisRac(contexto(papel, StatusRac.ABERTO, true))).toContain(
        AcaoRac.TRATAR,
      );
    }
    expect(PAPEIS).toHaveLength(3);
  });
});

describe('acoesDisponiveisRac — o responsável de uma ação do plano', () => {
  it('marca a própria ação concluída num RAC em tratamento', () => {
    // Autorização por PESSOA, no eixo das ações: quem é responsável por uma
    // linha do plano pode marcá-la concluída, mesmo sendo COMUM e não sendo o
    // responsável pelo processo (§7.4).
    const ctx = contexto(Papel.COMUM, StatusRac.EM_TRATAMENTO, false, true);

    expect(podeExecutarRac(AcaoRac.CONCLUIR_ACAO, ctx)).toBe(true);
    expect(acoesDisponiveisRac(ctx)).toContain(AcaoRac.CONCLUIR_ACAO);
  });

  it('não marca ação quando não é responsável de nenhuma', () => {
    // Par obrigatório: `ehResponsavelAcao: false` nega, para todos os papéis.
    for (const papel of PAPEIS) {
      const ctx = contexto(papel, StatusRac.EM_TRATAMENTO, false, false);
      expect(podeExecutarRac(AcaoRac.CONCLUIR_ACAO, ctx)).toBe(false);
    }
    expect(PAPEIS).toHaveLength(3);
  });

  it('só marca ação em EM_TRATAMENTO — não no RAC aberto nem em verificação', () => {
    // A conclusão de ação acompanha a janela em que o plano existe: as ações
    // nascem na etapa 1 (o RAC passa a EM_TRATAMENTO) e o plano deixa de aceitar
    // marcação quando o tratamento é concluído.
    const foraDaJanela: readonly StatusRac[] = [
      StatusRac.ABERTO,
      StatusRac.AGUARDANDO_VERIFICACAO,
      StatusRac.ENCERRADO_INEFICAZ,
    ];
    for (const status of foraDaJanela) {
      expect(
        podeExecutarRac(AcaoRac.CONCLUIR_ACAO, contexto(Papel.COMUM, status, false, true)),
      ).toBe(false);
    }
  });
});

describe('acoesDisponiveisRac — o RGQ', () => {
  it('verifica um RAC que aguarda verificação', () => {
    // `VERIFICAR` é `soRgq`: só o RGQ verifica e encerra (§7.3).
    const ctx = contexto(Papel.RGQ, StatusRac.AGUARDANDO_VERIFICACAO);

    expect(podeExecutarRac(AcaoRac.VERIFICAR, ctx)).toBe(true);
    expect(acoesDisponiveisRac(ctx)).toContain(AcaoRac.VERIFICAR);
  });

  it('não verifica sendo comum ou líder, mesmo aguardando verificação', () => {
    for (const papel of [Papel.COMUM, Papel.LIDER_SETOR]) {
      const ctx = contexto(papel, StatusRac.AGUARDANDO_VERIFICACAO, true, true);
      expect(podeExecutarRac(AcaoRac.VERIFICAR, ctx)).toBe(false);
    }
  });

  it('cancela em qualquer estado não encerrado', () => {
    // §9: "Cancelar — RGQ, com justificativa — qualquer não encerrado".
    const naoEncerrados: readonly StatusRac[] = [
      StatusRac.ABERTO,
      StatusRac.EM_TRATAMENTO,
      StatusRac.AGUARDANDO_VERIFICACAO,
    ];
    for (const status of naoEncerrados) {
      expect(podeExecutarRac(AcaoRac.CANCELAR, contexto(Papel.RGQ, status))).toBe(true);
    }
  });

  it('não cancela um RAC já encerrado', () => {
    // Sem reabertura pela porta dos fundos: estado terminal não tem ação.
    const encerrados: readonly StatusRac[] = [
      StatusRac.ENCERRADO_EFICAZ,
      StatusRac.ENCERRADO_INEFICAZ,
      StatusRac.CANCELADO,
    ];
    for (const status of encerrados) {
      expect(podeExecutarRac(AcaoRac.CANCELAR, contexto(Papel.RGQ, status))).toBe(false);
    }
  });

  it('cancelar é do RGQ — comum e líder não cancelam', () => {
    for (const papel of [Papel.COMUM, Papel.LIDER_SETOR]) {
      expect(podeExecutarRac(AcaoRac.CANCELAR, contexto(papel, StatusRac.ABERTO, true, true))).toBe(
        false,
      );
    }
  });
});

describe('acoesDisponiveisRac — estado errado e estados terminais', () => {
  it('não se trata um RAC que já está em tratamento', () => {
    // Pessoa certa, estado errado: TRATAR só sai de ABERTO. A partir de
    // EM_TRATAMENTO a ação da vez é CONCLUIR — o que isola a guarda de estado da
    // guarda de pessoa.
    const ctx = contexto(Papel.COMUM, StatusRac.EM_TRATAMENTO, true);

    expect(podeExecutarRac(AcaoRac.TRATAR, ctx)).toBe(false);
    // Não vacuidade: o mesmo contexto autoriza a ação que de fato é dele agora.
    expect(podeExecutarRac(AcaoRac.CONCLUIR, ctx)).toBe(true);
  });

  it('estados encerrados não oferecem ação nenhuma', () => {
    // Sem reabertura (§4 do módulo): os três encerrados não têm ação de fluxo —
    // o RAC segue sendo um registro imutável de uma rodada.
    const encerrados: readonly StatusRac[] = [
      StatusRac.ENCERRADO_EFICAZ,
      StatusRac.ENCERRADO_INEFICAZ,
      StatusRac.CANCELADO,
    ];

    for (const status of encerrados) {
      for (const papel of PAPEIS) {
        for (const ehProc of [false, true]) {
          for (const ehAcao of [false, true]) {
            expect(acoesDisponiveisRac(contexto(papel, status, ehProc, ehAcao))).toEqual([]);
          }
        }
      }
    }
    expect(encerrados).toHaveLength(3);
  });
});

describe('invariantes da matriz do RAC', () => {
  it('podeExecutarRac concorda com acoesDisponiveisRac em toda combinação', () => {
    // A varredura de coerência: 3 papéis × 6 status × 2 `ehResponsavelProcesso` ×
    // 2 `ehResponsavelAcao` × 5 ações = 360 casos. O esperado NÃO está escrito à
    // mão: um lado da regra confere o outro.
    const observados: boolean[] = [];
    const tamanhos: number[] = [];

    for (const papel of PAPEIS) {
      for (const status of TODOS_STATUS) {
        for (const ehProc of [false, true]) {
          for (const ehAcao of [false, true]) {
            const ctx = contexto(papel, status, ehProc, ehAcao);
            const acoes = acoesDisponiveisRac(ctx);
            tamanhos.push(acoes.length);

            for (const acao of TODAS_ACOES) {
              const permitido = podeExecutarRac(acao, ctx);
              expect(permitido).toBe(acoes.includes(acao));
              observados.push(permitido);
            }
          }
        }
      }
    }

    // Tamanho fixado em número literal, não derivado do `length` das listas
    // iteradas: uma matriz vazia zeraria o laço e os dois lados da igualdade ao
    // mesmo tempo, e o caso ficaria verde sem chamar as funções uma vez.
    expect(PAPEIS).toHaveLength(3);
    expect(TODOS_STATUS).toHaveLength(6);
    expect(TODAS_ACOES).toHaveLength(5);
    expect(tamanhos).toHaveLength(72);
    expect(observados).toHaveLength(360);

    // Os permitidos, conferíveis à mão:
    //   TRATAR        → ABERTO,        ehProc=true            → 3 papéis × 2 ehAcao = 6
    //   CONCLUIR      → EM_TRATAMENTO, ehProc=true            → 3 papéis × 2 ehAcao = 6
    //   CONCLUIR_ACAO → EM_TRATAMENTO, ehAcao=true            → 3 papéis × 2 ehProc = 6
    //   VERIFICAR     → AGUARDANDO_VERIFICACAO, RGQ           → 1 × 2 ehProc × 2 ehAcao = 4
    //   CANCELAR      → {ABERTO, EM_TRATAMENTO, AGUARDANDO}, RGQ → 1 × 3 status × 2 × 2 = 12
    // Total 34 permitidos, 326 negados. Duas implementações que negassem tudo
    // também "concordariam" — por isso o número literal, e não um `toContain`.
    expect(observados.filter(Boolean)).toHaveLength(34);
    expect(observados.filter((permitido) => !permitido)).toHaveLength(326);

    // Há contexto com mais de uma ação (RGQ que também é responsável) e contexto
    // sem ação nenhuma (encerrados).
    expect(Math.max(...tamanhos)).toBeGreaterThanOrEqual(2);
    expect(Math.min(...tamanhos)).toBe(0);
  });
});
