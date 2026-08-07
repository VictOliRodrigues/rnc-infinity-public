import { describe, it, expect } from 'vitest';

import {
  JANELA_MS,
  MAX_CRIACAO,
  MAX_TENTATIVAS,
  bloqueadoAte,
  estaBloqueado,
  limparTentativas,
  registrarFalha,
  type EstadoTentativas,
} from '../../src/autenticacao/rate-limit';

/**
 * Testes TDD do bloqueio por tentativas (@rnc/core, autenticacao/rate-limit).
 *
 * Regra do escopo §5.1 e §9: **5 falhas em 15 minutos** bloqueiam — no login e,
 * pelo §4, também no modal de assinatura. A regra é pura e mora no core; o
 * armazenamento (um `Map` de módulo) fica em `apps/web/lib/rate-limit.ts`, e é
 * justamente essa separação que permite testar a regra sem mock e sem I/O.
 *
 * O estado é uma lista de timestamps das falhas, e `agora` é sempre injetado —
 * nenhum teste lê o relógio. Todos os instantes derivam de um único `t0` fixo
 * com offset explícito (-03:00), então "janela de 15 min" é aritmética exata,
 * não aproximação.
 *
 * As bordas cobertas são as que costumam sair erradas na implementação:
 * quatro falhas ainda passam (limite inferior), a quinta trava, falhas velhas
 * saem da janela e param de contar, e o bloqueio se dissolve sozinho quando a
 * janela passa. O caso final protege a pureza: `registrarFalha` devolve um
 * array novo e **não** altera o que recebeu — mutação aqui vazaria estado entre
 * chaves diferentes no armazenamento da web.
 */

const MINUTO_MS = 60 * 1000;

const T0 = new Date('2026-07-20T14:00:00-03:00');

/** Soma minutos a T0 sem depender do relógio. */
function emT0Mais(milissegundos: number): Date {
  return new Date(T0.getTime() + milissegundos);
}

/** Registra `quantidade` falhas no mesmo instante, encadeando o estado. */
function acumularFalhas(
  quantidade: number,
  instante: Date,
  inicial: EstadoTentativas = [],
): EstadoTentativas {
  let estado = inicial;
  for (let i = 0; i < quantidade; i += 1) {
    estado = registrarFalha(estado, instante);
  }
  return estado;
}

describe('estaBloqueado', () => {
  it('não bloqueia após quatro falhas dentro da janela', () => {
    const estado = acumularFalhas(4, T0);

    const resultado = estaBloqueado(estado, T0);

    expect(estado).toHaveLength(4);
    expect(resultado).toBe(false);
  });

  it('bloqueia na quinta falha dentro de quinze minutos', () => {
    const instantes = [
      T0,
      emT0Mais(15 * 1000),
      emT0Mais(30 * 1000),
      emT0Mais(45 * 1000),
      emT0Mais(MINUTO_MS),
    ];

    let estado: EstadoTentativas = [];
    for (const instante of instantes) {
      estado = registrarFalha(estado, instante);
    }

    const resultado = estaBloqueado(estado, emT0Mais(MINUTO_MS));

    expect(MAX_TENTATIVAS).toBe(5);
    expect(estado).toHaveLength(5);
    expect(resultado).toBe(true);
  });

  it('descarta falhas que saíram da janela de quinze minutos', () => {
    const dezesseisMinutos = emT0Mais(16 * MINUTO_MS);

    // As quatro primeiras já não contam aos 16 min; sobra uma só.
    const estadoAntigo = acumularFalhas(4, T0);
    const estado = registrarFalha(estadoAntigo, dezesseisMinutos);

    const resultado = estaBloqueado(estado, dezesseisMinutos);

    expect(resultado).toBe(false);
    expect(bloqueadoAte(estado, dezesseisMinutos)).toBeNull();
  });

  it('libera o acesso quando a janela de bloqueio passa', () => {
    const estado = acumularFalhas(5, T0);
    const depoisDaJanela = emT0Mais(15 * MINUTO_MS + 1);

    const durante = estaBloqueado(estado, T0);
    const depois = estaBloqueado(estado, depoisDaJanela);

    expect(durante).toBe(true);
    expect(depois).toBe(false);
  });

  it('sucesso limpa as tentativas acumuladas', () => {
    const acumulado = acumularFalhas(4, T0);

    // Login bem-sucedido zera o contador; a falha seguinte recomeça do zero.
    const limpo = limparTentativas();
    const depoisDaLimpeza = registrarFalha(limpo, T0);

    expect(acumulado).toHaveLength(4);
    expect(limpo).toEqual([]);
    expect(depoisDaLimpeza).toHaveLength(1);
    expect(estaBloqueado(depoisDaLimpeza, T0)).toBe(false);
  });
});

describe('estaBloqueado — teto parametrizável pelo max (criação)', () => {
  /**
   * Endurecimento T10.5 · fiação da chave `criacao:`. `estaBloqueado`/`bloqueadoAte`
   * ganham um `max` OPCIONAL (default `MAX_TENTATIVAS = 5`). A criação de RNC/RAC
   * usa `MAX_CRIACAO` — um teto próprio e generoso, separado do 5/15 do login: quem
   * abre em rajada é barrado sem punir o caminho feliz. Os casos existentes acima
   * (sem `max`) continuam valendo com o default.
   */
  it('o teto da criação (MAX_CRIACAO) é maior que o do login (MAX_TENTATIVAS)', () => {
    expect(MAX_CRIACAO).toBeGreaterThan(MAX_TENTATIVAS);
  });

  it('com max = MAX_CRIACAO, cinco falhas ainda não bloqueiam', () => {
    const estado = acumularFalhas(MAX_TENTATIVAS, T0);

    // O mesmo estado que travaria o login (5) não trava sob o teto da criação...
    expect(estaBloqueado(estado, T0, MAX_CRIACAO)).toBe(false);
    expect(bloqueadoAte(estado, T0, MAX_CRIACAO)).toBeNull();
    // ...mas trava sob o default (contraprova: é o mesmo estado).
    expect(estaBloqueado(estado, T0)).toBe(true);
  });

  it('com max = MAX_CRIACAO, o teto da criação bloqueia ao ser atingido', () => {
    const umAbaixo = acumularFalhas(MAX_CRIACAO - 1, T0);
    const noLimite = acumularFalhas(MAX_CRIACAO, T0);

    expect(estaBloqueado(umAbaixo, T0, MAX_CRIACAO)).toBe(false);
    expect(estaBloqueado(noLimite, T0, MAX_CRIACAO)).toBe(true);
    expect(bloqueadoAte(noLimite, T0, MAX_CRIACAO)).not.toBeNull();
  });

  it('sem o parâmetro max, o teto permanece em MAX_TENTATIVAS', () => {
    const quatro = acumularFalhas(MAX_TENTATIVAS - 1, T0);
    const cinco = acumularFalhas(MAX_TENTATIVAS, T0);

    expect(estaBloqueado(quatro, T0)).toBe(false);
    expect(estaBloqueado(cinco, T0)).toBe(true);
  });
});

describe('bloqueadoAte', () => {
  it('informa até quando o bloqueio dura', () => {
    const estado = acumularFalhas(5, T0);

    const resultado = bloqueadoAte(estado, T0);

    expect(JANELA_MS).toBe(15 * MINUTO_MS);
    expect(resultado).not.toBeNull();
    expect(resultado?.getTime()).toBe(emT0Mais(15 * MINUTO_MS).getTime());
  });

  it('não informa prazo quando não há bloqueio', () => {
    const estado = acumularFalhas(2, T0);

    const resultado = bloqueadoAte(estado, T0);

    expect(estado).toHaveLength(2);
    expect(resultado).toBeNull();
  });
});

describe('registrarFalha', () => {
  it('estado é imutável: registrar falha não altera o estado anterior', () => {
    const anterior = acumularFalhas(2, T0);
    const tamanhoOriginal = anterior.length;
    // Cópia tirada ANTES da chamada: comparar conteúdo, e não só tamanho,
    // também pega uma implementação que podasse e reinserisse in-place
    // mantendo o comprimento.
    const copiaAntes = [...anterior];

    const novo = registrarFalha(anterior, T0);

    // O array recebido continua intacto e o retorno é outro objeto.
    expect(anterior).toHaveLength(tamanhoOriginal);
    expect(anterior).toHaveLength(2);
    expect(anterior).toEqual(copiaAntes);
    expect(novo).toHaveLength(3);
    expect(novo).not.toBe(anterior);
  });
});
