import { describe, it, expect } from 'vitest';

import { AcaoAuditoria } from '@rnc/core';

import {
  camposCorrigidos,
  linhaDoTempo,
  rotuloAcaoAuditoria,
  rotuloCampoAuditado,
  type EventoAuditoria,
} from '@/lib/historico-rnc';

/**
 * Testes TDD da linha do tempo do detalhe (@rnc/web, lib/historico-rnc) —
 * E8 · T8.2.
 *
 * §5.8 manda o detalhe mostrar *"histórico de alterações"* junto do documento,
 * sem restringir por perfil. Este módulo é a parte **pura** disso: dado o que
 * saiu do `LogAuditoria`, qual é a frase que a pessoa lê. A consulta com a
 * visibilidade mora em `lib/consulta-auditoria.ts`, exatamente como
 * `detalhe-rnc.ts` (puro) e `consulta-rnc.ts` (Prisma) já se dividem desde E5.
 *
 * Três decisões ficam presas aqui:
 *
 * - **Fallback neutro para ação desconhecida**, como `rotuloStatus`,
 *   `rotuloPapel` e `rotuloTipo`. O log é append-only: uma linha gravada por uma
 *   versão futura do sistema **não pode** derrubar a renderização do detalhe de
 *   uma RNC antiga.
 * - **A marca de "campo corrigido" vem do LOG, não de coluna nova.** A tela já
 *   carrega o histórico para desenhá-lo; derivar a marca dele custa zero
 *   consulta e mantém uma fonte só (o caso de E7 era o oposto — a justificativa
 *   do cancelamento **precisa** morar no documento porque explica o estado).
 * - **Linha do tempo vazia é resposta legítima.** RNC anterior a E8 não tem log,
 *   e o log **não é retroativo**: fingir que é seria pior que não ter.
 *
 * Funções puras: sem Prisma, sem sessão, sem relógio.
 */

/** Instantes fixos — a ordenação não pode depender do dia em que a suíte roda. */
const T1 = new Date('2026-07-21T09:00:00Z');
const T2 = new Date('2026-07-21T12:00:00Z');
const T3 = new Date('2026-07-22T08:30:00Z');

const AUTOR = { nome: 'Carla Nunes', username: 'cqualidade' };

function evento(dados: Partial<EventoAuditoria> = {}): EventoAuditoria {
  return {
    id: 'log-1',
    acao: AcaoAuditoria.RNC_ABERTA,
    criadoEm: T1,
    detalhe: {},
    usuario: AUTOR,
    ...dados,
  };
}

describe('rotuloAcaoAuditoria', () => {
  it('traduz as ações de RNC para pt-BR', () => {
    expect(rotuloAcaoAuditoria(AcaoAuditoria.RNC_ABERTA)).toMatch(/aberta/i);
    expect(rotuloAcaoAuditoria(AcaoAuditoria.RNC_DESIGNADA)).toMatch(/designa/i);
    expect(rotuloAcaoAuditoria(AcaoAuditoria.RNC_CORRIGIDA)).toMatch(/corrig/i);
    expect(rotuloAcaoAuditoria(AcaoAuditoria.RNC_CANCELADA)).toMatch(/cancel/i);
  });

  it('cobre as vinte e cinco ações sem cair no fallback', () => {
    const generico = rotuloAcaoAuditoria('ACAO_QUE_NAO_EXISTE');
    const rotulos = Object.values(AcaoAuditoria).map(rotuloAcaoAuditoria);

    // Uma ação de §9 (do RNC ou do RAC) sem rótulo apareceria na linha do tempo
    // como texto genérico, e o histórico deixaria de dizer o que aconteceu.
    expect(rotulos).toHaveLength(25);
    for (const rotulo of rotulos) {
      expect(rotulo).not.toBe(generico);
      expect(rotulo.trim()).not.toBe('');
    }
  });

  it('usa rótulo neutro para ação desconhecida', () => {
    // Mesma política de `rotuloStatus`: **não lança**. O log é append-only e uma
    // linha de uma versão futura não pode derrubar o detalhe de uma RNC antiga.
    expect(() => rotuloAcaoAuditoria('ACAO_QUE_NAO_EXISTE')).not.toThrow();
    expect(rotuloAcaoAuditoria('ACAO_QUE_NAO_EXISTE').trim()).not.toBe('');
  });
});

describe('rotuloCampoAuditado', () => {
  it('traduz os campos do FOR 004', () => {
    expect(rotuloCampoAuditado('descricao')).toBe('Descrição');
    expect(rotuloCampoAuditado('numeroRacLegado')).toMatch(/RAC/i);
  });

  it('devolve o próprio nome do campo quando não conhece o rótulo', () => {
    // Fallback que ainda informa: melhor "disposicaoOutro" do que "Campo".
    expect(rotuloCampoAuditado('campoQueNaoExiste')).toBe('campoQueNaoExiste');
  });
});

describe('linhaDoTempo', () => {
  it('descreve a abertura em uma frase legível', () => {
    const itens = linhaDoTempo([
      evento({
        acao: AcaoAuditoria.RNC_ABERTA,
        detalhe: { numero: '0007/2026' },
      }),
    ]);

    expect(itens).toHaveLength(1);

    const item = itens[0];
    expect(item?.titulo).toMatch(/aberta/i);
    // O número é o que identifica o documento (§7): sem ele o item diria "RNC
    // aberta" sem dizer qual, e a linha do tempo do detalhe perde a âncora.
    expect(item?.titulo).toContain('0007/2026');
    expect(item?.autor).toBe('Carla Nunes');
    expect(item?.quando).toEqual(T1);
  });

  it('descreve a correção listando campo, antes e depois', () => {
    const itens = linhaDoTempo([
      evento({
        acao: AcaoAuditoria.RNC_CORRIGIDA,
        detalhe: {
          justificativa: 'Erro de digitação.',
          alteracoes: [
            { campo: 'descricao', antes: 'solda torta', depois: 'solda fora da especificação' },
            { campo: 'numeroRacLegado', antes: null, depois: 'RAC 013/2026' },
          ],
        },
      }),
    ]);

    const alteracoes = itens[0]?.alteracoes ?? [];

    // Duas linhas, uma por campo. O antes/depois completo é o subtask literal de
    // T8.3 — e o documento guarda só o valor novo, então a trilha é o único
    // lugar onde o anterior sobrevive.
    expect(alteracoes).toHaveLength(2);
    expect(alteracoes[0]?.rotulo).toBe('Descrição');
    expect(alteracoes[0]?.antes).toBe('solda torta');
    expect(alteracoes[0]?.depois).toBe('solda fora da especificação');
    expect(alteracoes[0]?.texto).toMatch(/^Descrição: de .* para .*/);

    // Valor ausente vira traço, nunca string vazia: "de  para RAC 013/2026"
    // pareceria texto quebrado.
    expect(alteracoes[1]?.antes.trim()).not.toBe('');
    expect(alteracoes[1]?.depois).toBe('RAC 013/2026');
  });

  it('não inventa alterações para evento que não as tem', () => {
    const itens = linhaDoTempo([evento({ acao: AcaoAuditoria.LOGIN, detalhe: {} })]);

    // Lista vazia, e não `undefined`: o componente itera sem guarda.
    expect(itens[0]?.alteracoes).toEqual([]);
  });

  it('sobrevive a detalhe fora do formato esperado', () => {
    // O `detalhe` é jsonb: nada no banco garante o formato, e uma linha gravada
    // por outra versão do sistema não pode derrubar o detalhe inteiro.
    const itens = linhaDoTempo([
      evento({ detalhe: null }),
      evento({ id: 'log-2', detalhe: 'texto solto' }),
      evento({ id: 'log-3', detalhe: { alteracoes: 'não é lista' } }),
    ]);

    expect(itens).toHaveLength(3);
    for (const item of itens) {
      expect(item.alteracoes).toEqual([]);
      expect(item.titulo.trim()).not.toBe('');
    }
  });

  it('ordena do mais antigo para o mais novo', () => {
    const itens = linhaDoTempo([
      evento({ id: 'log-3', criadoEm: T3 }),
      evento({ id: 'log-1', criadoEm: T1 }),
      evento({ id: 'log-2', criadoEm: T2 }),
    ]);

    // A mesma ordem da lista de RNC (§5.2): o documento se lê de cima para
    // baixo, na ordem em que aconteceu. A consulta já pede `asc`, e a ordenação
    // aqui é a rede que impede um `findMany` sem `orderBy` de virar caos.
    expect(itens.map((item) => item.id)).toEqual(['log-1', 'log-2', 'log-3']);
  });

  it('linha do tempo vazia é resposta legítima', () => {
    // RNC anterior a E8 não tem log. O log **não é retroativo**, e inventar
    // eventos a partir dos carimbos do documento seria fabricar trilha.
    expect(() => linhaDoTempo([])).not.toThrow();
    expect(linhaDoTempo([])).toEqual([]);
  });

  it('não deixa a ausência de autor quebrar a linha', () => {
    const itens = linhaDoTempo([evento({ usuario: null })]);

    // A relação é obrigatória no schema, mas `select` de relação devolve `null`
    // por muitos motivos — e um `undefined.nome` derrubaria o detalhe inteiro.
    expect(itens[0]?.autor.trim()).not.toBe('');
  });
});

describe('camposCorrigidos', () => {
  it('junta os campos de todas as correções, sem repetição', () => {
    const campos = camposCorrigidos([
      evento({
        acao: AcaoAuditoria.RNC_CORRIGIDA,
        detalhe: {
          alteracoes: [
            { campo: 'descricao', antes: 'a', depois: 'b' },
            { campo: 'dataOcorrido', antes: '2026-07-01', depois: '2026-07-02' },
          ],
        },
      }),
      evento({
        id: 'log-2',
        acao: AcaoAuditoria.RNC_CORRIGIDA,
        criadoEm: T2,
        detalhe: {
          alteracoes: [{ campo: 'descricao', antes: 'b', depois: 'c' }],
        },
      }),
    ]);

    // Corrigir o mesmo campo duas vezes não põe duas marcas no mesmo campo da
    // tela — a marca diz "este campo foi corrigido", não quantas vezes.
    expect(campos.slice().sort()).toEqual(['dataOcorrido', 'descricao']);
  });

  it('ignora eventos que não são correção', () => {
    const campos = camposCorrigidos([
      evento({
        acao: AcaoAuditoria.RNC_DESIGNADA,
        detalhe: {
          alteracoes: [{ campo: 'responsavelId', antes: null, depois: 'u-maria' }],
        },
      }),
      evento({
        id: 'log-2',
        acao: AcaoAuditoria.TRATATIVA_REGISTRADA,
        criadoEm: T2,
        detalhe: { disposicoes: ['CORRECAO'] },
      }),
    ]);

    // Designação e tratativa **preenchem** o documento pelo fluxo normal; marcá-las
    // como "corrigido" acusaria adulteração onde não houve, e a marca perderia o
    // sentido justamente onde ela importa (§3).
    expect(campos).toEqual([]);
  });

  it('lista vazia devolve lista vazia', () => {
    expect(camposCorrigidos([])).toEqual([]);
  });
});
