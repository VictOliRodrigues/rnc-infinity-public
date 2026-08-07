import { describe, it, expect } from 'vitest';

import {
  AcaoAuditoria,
  ErroAuditoria,
  alteracoes,
  detalheDeAlteracao,
  garantirSemSegredo,
} from '../../src/auditoria';

/**
 * Testes TDD do vocabulário de auditoria (@rnc/core, src/auditoria) —
 * E8 · T8.1.
 *
 * Escopo §9 lista, nominalmente, as ações auditáveis: *"login, criação,
 * designação, redesignação, cada assinatura, edição pós-assinatura,
 * cancelamento, alteração de usuário e de setor"*. Todas são de **escrita** —
 * leitura não é evento. Este módulo é a parte pura disso: o vocabulário
 * (`AcaoAuditoria`), a diferença antes/depois (`alteracoes`) e a guarda que
 * impede segredo de entrar no `detalhe` (`garantirSemSegredo`).
 *
 * Três invariantes que os casos abaixo protegem:
 *
 * - **Marcação múltipla é conjunto, não sequência.** As caixas do FOR 004
 *   (`tipos[]`, `disposicoes[]`) não têm ordem; comparar por posição acusaria
 *   alteração onde não houve e encheria a linha do tempo de ruído.
 * - **`Date` vira ISO.** O `detalhe` é jsonb: um `Date` cru seria serializado
 *   pelo driver de um jeito e comparado de outro, e a comparação por referência
 *   daria falso positivo mesmo para o mesmo instante.
 * - **`garantirSemSegredo` LANÇA.** Vazamento de senha num jsonb append-only é
 *   irreversível por construção — o trigger do banco recusa `UPDATE` e
 *   `DELETE`. Um erro em teste é barato; uma senha gravada para sempre, não.
 *
 * Funções puras: sem mock, sem relógio, sem banco.
 */

describe('AcaoAuditoria — o vocabulário de §9', () => {
  it('cobre as ações de escrita do RNC e do RAC (E12)', () => {
    const membros = Object.values(AcaoAuditoria);

    // Número literal, e não `Object.keys(...).length`: o const object vazio
    // satisfaria uma comparação consigo mesmo e a varredura abaixo ficaria
    // vacuosa. Eram 18 até E8; a E12 acrescenta os **7** membros do RAC.
    expect(membros).toHaveLength(25);

    // Cada linha de §9, nomeada. Uma ação que sumisse daqui deixaria de ser
    // registrada sem nada acusar — e o buraco só apareceria na auditoria.
    expect(membros).toEqual(
      expect.arrayContaining([
        AcaoAuditoria.LOGIN,
        AcaoAuditoria.SENHA_ALTERADA,
        AcaoAuditoria.RNC_ABERTA,
        AcaoAuditoria.RNC_DESIGNADA,
        AcaoAuditoria.RNC_REDESIGNADA,
        AcaoAuditoria.TRATATIVA_REGISTRADA,
        AcaoAuditoria.VERIFICACAO_REGISTRADA,
        AcaoAuditoria.RNC_CANCELADA,
        AcaoAuditoria.RNC_CORRIGIDA,
        AcaoAuditoria.USUARIO_CRIADO,
        AcaoAuditoria.USUARIO_ALTERADO,
        AcaoAuditoria.USUARIO_INATIVADO,
        AcaoAuditoria.USUARIO_REATIVADO,
        AcaoAuditoria.SENHA_RESETADA,
        AcaoAuditoria.SETOR_CRIADO,
        AcaoAuditoria.SETOR_RENOMEADO,
        AcaoAuditoria.SETOR_INATIVADO,
        AcaoAuditoria.SETOR_REATIVADO,
      ]),
    );
  });

  it('cobre as sete ações do ciclo de vida do RAC (E12)', () => {
    const membros = Object.values(AcaoAuditoria);

    // A trilha do RAC nasce na E12: abertura (direta / Nova Ação), as duas etapas
    // do tratamento, a conclusão de ação do plano, a verificação e o cancelamento.
    expect(membros).toEqual(
      expect.arrayContaining([
        AcaoAuditoria.RAC_ABERTO,
        AcaoAuditoria.RAC_ACAO_IMEDIATA_REGISTRADA,
        AcaoAuditoria.RAC_TRATAMENTO_CONCLUIDO,
        AcaoAuditoria.RAC_ACAO_CONCLUIDA,
        AcaoAuditoria.RAC_VERIFICADO,
        AcaoAuditoria.RAC_NOVA_ACAO,
        AcaoAuditoria.RAC_CANCELADO,
      ]),
    );

    // Os sete são distintos dos do RNC — nenhum reaproveitamento de rótulo.
    const doRac = membros.filter((acao) => acao.startsWith('RAC_'));
    expect(doRac).toHaveLength(7);
  });

  it('grava o nome do membro como valor, sem duplicidade', () => {
    // Mesma forma dos enums do core: valor igual ao nome. A coluna `acao` é
    // `String` no Prisma, então é este valor que vai para o banco e é por ele
    // que a linha do tempo (T8.2) reconhece o evento anos depois.
    for (const [nome, valor] of Object.entries(AcaoAuditoria)) {
      expect(valor).toBe(nome);
    }

    const valores = Object.values(AcaoAuditoria);
    expect(new Set(valores).size).toBe(valores.length);
  });
});

describe('alteracoes — a diferença antes/depois', () => {
  it('lista as diferenças de campo entre antes e depois', () => {
    const diferencas = alteracoes(
      { descricao: 'a', tipos: ['PRODUTO_SERVICO'] },
      { descricao: 'b', tipos: ['PRODUTO_SERVICO'] },
    );

    // Só o que mudou. Registrar campo inalterado transformaria a linha do tempo
    // num despejo do documento inteiro a cada correção.
    expect(diferencas).toEqual([{ campo: 'descricao', antes: 'a', depois: 'b' }]);
  });

  it('devolve lista vazia quando nada mudou', () => {
    const diferencas = alteracoes(
      { descricao: 'a', numeroRac: 'RAC-1' },
      { descricao: 'a', numeroRac: 'RAC-1' },
    );

    // É o que faz a action recusar "correção sem alteração": um log com
    // `alteracoes: []` seria uma linha do tempo dizendo que algo aconteceu sem
    // dizer o quê.
    expect(diferencas).toEqual([]);
  });

  it('ignora campo ausente em depois em vez de tratá-lo como apagado', () => {
    const diferencas = alteracoes({ descricao: 'a', numeroRac: 'RAC-1' }, { descricao: 'b' });

    // O formulário de correção só manda os campos da seção que está sendo
    // corrigida. Tratar a ausência como `null` gravaria "nº da RAC: de RAC-1
    // para nada" — e a action mandaria apagar o número no banco.
    expect(diferencas).toEqual([{ campo: 'descricao', antes: 'a', depois: 'b' }]);
    expect(diferencas.map((alteracao) => alteracao.campo)).not.toContain('numeroRac');
  });

  it('trata marcação múltipla como conjunto, não como sequência', () => {
    const diferencas = alteracoes({ tipos: ['A', 'B'] }, { tipos: ['B', 'A'] });

    // As caixas do FOR 004 não têm ordem: a tela devolve na ordem em que a
    // pessoa clicou. Comparar por posição acusaria alteração em toda correção
    // que só reabrisse o formulário.
    expect(diferencas).toEqual([]);
  });

  it('detecta inclusão e remoção na marcação múltipla', () => {
    const diferencas = alteracoes({ tipos: ['A'] }, { tipos: ['A', 'B'] });

    // Par obrigatório do caso anterior: comparar como conjunto não pode virar
    // "não compara". Uma implementação que ignorasse arrays passaria lá e
    // falharia aqui.
    expect(diferencas).toHaveLength(1);

    const alteracao = diferencas[0];
    expect(alteracao?.campo).toBe('tipos');
    expect(alteracao?.antes).toEqual(['A']);
    expect(alteracao?.depois).toEqual(['A', 'B']);
  });

  it('compara data pelo instante e grava a forma ISO', () => {
    const antes = new Date('2026-07-01T12:00:00Z');
    const depois = new Date('2026-07-02T12:00:00Z');

    const diferencas = alteracoes({ dataOcorrido: antes }, { dataOcorrido: depois });

    expect(diferencas).toHaveLength(1);

    const alteracao = diferencas[0];
    // jsonb não guarda `Date`: o valor precisa sair daqui já como string, e em
    // ISO — que é a única forma comparável e legível anos depois, sem depender
    // do fuso de quem lê o log.
    expect(alteracao?.antes).toBe(antes.toISOString());
    expect(alteracao?.depois).toBe(depois.toISOString());
    expect(typeof alteracao?.antes).toBe('string');
  });

  it('não acusa alteração quando a data é o mesmo instante em outro objeto', () => {
    const instante = Date.parse('2026-07-01T12:00:00Z');

    const diferencas = alteracoes(
      { dataResolucao: new Date(instante) },
      { dataResolucao: new Date(instante) },
    );

    // Dois `Date` distintos com o mesmo `getTime()`: comparação por referência
    // (ou `===`) daria falso positivo, e toda releitura do documento nasceria
    // "corrigida".
    expect(diferencas).toEqual([]);
  });

  it('trata null e string vazia como valores distintos', () => {
    const diferencas = alteracoes({ terceiroEnvolvido: null }, { terceiroEnvolvido: '' });

    // "Nunca teve valor" e "foi esvaziado" são fatos diferentes no documento.
    // Uma normalização preguiçosa (`?? ''`) apagaria a distinção justamente no
    // campo condicional de §5.4.
    expect(diferencas).toHaveLength(1);
    expect(diferencas[0]?.antes).toBeNull();
    expect(diferencas[0]?.depois).toBe('');
  });

  it('normaliza ausência em antes como nulo, sem deixar undefined no jsonb', () => {
    const diferencas = alteracoes({}, { observacoes: 'texto novo' });

    // `undefined` não existe em JSON: gravado, ele **some** da coluna e o log
    // diria "de (nada) para texto novo" com a chave `antes` faltando.
    expect(diferencas).toHaveLength(1);
    expect(diferencas[0]?.antes).toBeNull();
    expect(Object.keys(diferencas[0] ?? {})).toEqual(['campo', 'antes', 'depois']);
  });
});

describe('detalheDeAlteracao — a carga do log', () => {
  it('monta o detalhe com as alterações e os extras recebidos', () => {
    const detalhe = detalheDeAlteracao(
      { descricao: 'a' },
      { descricao: 'b' },
      { numero: '0007/2026' },
    );

    expect(detalhe).toEqual({
      numero: '0007/2026',
      alteracoes: [{ campo: 'descricao', antes: 'a', depois: 'b' }],
    });
  });

  it('não deixa os extras sobrescreverem as alterações', () => {
    const detalhe = detalheDeAlteracao(
      { descricao: 'a' },
      { descricao: 'b' },
      // Chave que colide com a do próprio detalhe — o formato de erro que uma
      // montagem por espalhamento na ordem errada produziria.
      { alteracoes: 'texto qualquer' },
    );

    // As alterações são o conteúdo do log, não um extra: perdê-las deixaria a
    // linha registrada sem dizer o que mudou, e não há como reconstituir depois.
    expect(detalhe.alteracoes).toEqual([{ campo: 'descricao', antes: 'a', depois: 'b' }]);
  });
});

describe('garantirSemSegredo — a guarda do detalhe', () => {
  it('lança ao encontrar campo de senha no detalhe', () => {
    // Ancorado por TIPO: um `toThrow()` solto seria satisfeito por um
    // `TypeError` de implementação incompleta, e a guarda nunca seria provada.
    expect(() => garantirSemSegredo({ senha: 'x' })).toThrow(ErroAuditoria);
  });

  it('lança ao encontrar senha aninhada no detalhe', () => {
    // A varredura é **recursiva** e olha também o `campo` de uma `Alteracao`:
    // auditar a troca de senha campo a campo poria dois hashes no jsonb, e o
    // trigger de append-only impede qualquer remoção posterior.
    expect(() =>
      garantirSemSegredo({
        alteracoes: [{ campo: 'senhaHash', antes: 'h', depois: 'h2' }],
      }),
    ).toThrow(ErroAuditoria);
  });

  it('lança para a senha temporária entregue pelo RGQ', () => {
    // §2: a temporária aparece **uma única vez**, no retorno da action, para o
    // RGQ entregar à pessoa. Ela é credencial de vida curta, não de vida nenhuma.
    expect(() => garantirSemSegredo({ senhaTemporaria: 'Abc-1234' })).toThrow(ErroAuditoria);
  });

  it('aceita detalhe sem segredo', () => {
    // Par obrigatório dos casos acima: uma guarda que lançasse sempre passaria
    // nos três anteriores e bloquearia o log inteiro.
    expect(() => garantirSemSegredo({ numero: '0001/2026' })).not.toThrow();
    expect(() =>
      garantirSemSegredo({
        alteracoes: [{ campo: 'descricao', antes: 'a', depois: 'b' }],
        justificativa: 'Erro de digitação na descrição.',
      }),
    ).not.toThrow();
  });

  it('aceita um detalhe típico da verificação do RAC (E12)', () => {
    // A trilha do RAC (E12) grava o desfecho, quem verificou e as respostas de
    // implementação/eficácia — nada de segredo. A guarda não pode barrá-lo.
    expect(() =>
      garantirSemSegredo({
        rgq: 'Ana Lima',
        rgqUsername: 'ana',
        desfecho: 'ENCERRADO_INEFICAZ',
        implementado: true,
        eficaz: false,
      }),
    ).not.toThrow();
  });

  it('o erro tem nome próprio, para atravessar a fronteira da action', () => {
    let capturado: unknown;
    try {
      garantirSemSegredo({ senha: 'x' });
    } catch (erro) {
      capturado = erro;
    }

    expect(capturado).toBeInstanceOf(ErroAuditoria);
    expect((capturado as ErroAuditoria).name).toBe('ErroAuditoria');
  });
});
