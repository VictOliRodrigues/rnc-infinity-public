import { describe, it, expect } from 'vitest';

import { AcaoRnc, StatusRnc } from '@rnc/core';

import {
  encerramentoDo,
  estadoEficacia,
  estadoTratativa,
  proximoPasso,
  rotaAcao,
  rotuloAcao,
  type EstadoSecao,
} from '../lib/detalhe-rnc';

/**
 * Testes TDD do estado das seções do detalhe (@rnc/web, lib/detalhe-rnc) —
 * E5 · T5.4, casos 90 a 98 do plano.
 *
 * §5.8 pede o documento inteiro em leitura, nas três seções, com as **não
 * preenchidas esmaecidas e com o status** ("aguardando designação", "aguardando
 * tratativa de *Fulano*"). Este módulo é a parte pura disso: dado o RNC, qual é
 * o estado de cada seção e qual é a frase que acompanha o esmaecido.
 *
 * Fica em `lib/` e não no componente porque a decisão é regra de leitura, não
 * marcação — e porque o ambiente de teste é `node`, sem DOM: componente React
 * não se testa aqui (reference doc `rnc-web.md`).
 *
 * Decisão 2 do plano, ancorada nos casos 97 e 98: o detalhe mostra a frase do
 * próximo passo **para todos os perfis** (e os botões de ação desabilitados,
 * porque as telas de designação/tratativa/verificação são E6/E7). Por isso
 * `proximoPasso` não recebe papel: a informação é a mesma para quem quer que
 * abra o documento.
 *
 * O bloco final cobre `rotuloAcao`, a outra metade exportada do módulo: o texto
 * dos botões que `acoesDisponiveis` (`@rnc/core/estado/acoes`) manda desenhar.
 * Ele saiu de E5 sem asserção nenhuma, e é o mesmo par de invariantes dos demais
 * mapas de rótulo da web — o ramo de fallback, inalcançável pelos tipos e
 * alcançável pelo banco, e o pareamento completo entre `AcaoRnc` e os textos.
 */

/** O RNC como o detalhe o enxerga — só o necessário para decidir as seções. */
type DetalheRnc = {
  status: StatusRnc;
  responsavel: { nome: string } | null;
  assinadoResponsavelEm: Date | null;
  assinadoRgqEm: Date | null;
};

/** RNC sintética; cada caso altera só o que está testando. */
function rnc(dados: Partial<DetalheRnc> = {}): DetalheRnc {
  return {
    status: StatusRnc.ABERTA,
    responsavel: null,
    assinadoResponsavelEm: null,
    assinadoRgqEm: null,
    ...dados,
  };
}

const ASSINADO_EM = new Date('2026-07-10T13:00:00Z');

const MARIA: DetalheRnc['responsavel'] = { nome: 'Maria Souza' };

/** A frase de status da seção, provando que ela existe antes de inspecioná-la. */
function frase(estado: EstadoSecao): string {
  const texto = estado.aguardando;
  if (typeof texto !== 'string' || texto.trim() === '') {
    throw new Error(
      `esperava a frase de status da seção, recebido: ${JSON.stringify(texto)}`,
    );
  }
  return texto;
}

describe('estadoTratativa', () => {
  it('RNC aberta mostra a tratativa esmaecida aguardando designação', () => {
    const estado: EstadoSecao = estadoTratativa(rnc({ status: StatusRnc.ABERTA }));

    // Seção vazia sem explicação parece campo que ninguém preencheu. Com a
    // frase, o documento diz de quem é a bola — que é o que §5.8 pede.
    expect(estado.preenchida).toBe(false);
    expect(frase(estado)).toMatch(/aguardando/i);
    expect(frase(estado)).toMatch(/designa/i);
  });

  it('RNC em tratativa nomeia quem precisa responder', () => {
    const estado: EstadoSecao = estadoTratativa(
      rnc({ status: StatusRnc.EM_TRATATIVA, responsavel: MARIA }),
    );

    // §5.8 é literal: "aguardando tratativa de *Fulano*". O nome é o que
    // transforma o detalhe em ferramenta de cobrança — sem ele, quem abre o
    // documento não sabe a quem perguntar.
    expect(estado.preenchida).toBe(false);
    expect(frase(estado)).toContain('Maria Souza');
  });

  it('tratativa assinada aparece preenchida', () => {
    const estado: EstadoSecao = estadoTratativa(
      rnc({
        status: StatusRnc.AGUARDANDO_VERIFICACAO,
        responsavel: MARIA,
        assinadoResponsavelEm: ASSINADO_EM,
      }),
    );

    // O critério é a ASSINATURA, não o status: é o carimbo que fecha a seção
    // (§4), e é ele que o `CarimboAssinatura` exibe no lugar da frase.
    expect(estado.preenchida).toBe(true);
    expect(estado.aguardando ?? null).toBeNull();
  });

  it('responsável sem nome não quebra a frase', () => {
    const semResponsavel: EstadoSecao = estadoTratativa(
      rnc({ status: StatusRnc.EM_TRATATIVA, responsavel: null }),
    );

    // Estado inconsistente (EM_TRATATIVA sem responsável carregado, relação não
    // incluída na consulta, dado migrado do papel em T10.3). A tela precisa
    // continuar legível: "Aguardando tratativa de undefined" é o defeito
    // clássico da interpolação direta.
    const texto = frase(semResponsavel);
    expect(texto).not.toMatch(/undefined|null/i);
    expect(semResponsavel.preenchida).toBe(false);

    // O outro lado do mesmo defeito — e o que o nome deste caso promete: a
    // relação veio, mas o nome está em branco. Um `responsavel ? de ${nome} :`
    // atende o trecho acima e ainda assim escreve "Aguardando tratativa de "
    // apontando para ninguém. A saída tem que ser a MESMA frase genérica.
    const nomeEmBranco: EstadoSecao = estadoTratativa(
      rnc({ status: StatusRnc.EM_TRATATIVA, responsavel: { nome: '   ' } }),
    );
    expect(frase(nomeEmBranco)).toBe(texto);
  });
});

describe('estadoEficacia', () => {
  it('eficácia fica esmaecida enquanto a tratativa não fecha', () => {
    const estado: EstadoSecao = estadoEficacia(
      rnc({ status: StatusRnc.EM_TRATATIVA, responsavel: MARIA }),
    );

    // A verificação de eficácia só começa depois da tratativa assinada — a
    // seção não está "esperando o RGQ", está esperando a etapa anterior.
    // Mostrá-la como pendência do RGQ colocaria trabalho na fila errada.
    expect(estado.preenchida).toBe(false);
    expect(frase(estado)).toMatch(/tratativa/i);
  });

  it('eficácia aguarda a verificação quando a tratativa já foi assinada', () => {
    const antes: EstadoSecao = estadoEficacia(
      rnc({ status: StatusRnc.EM_TRATATIVA, responsavel: MARIA }),
    );
    const depois: EstadoSecao = estadoEficacia(
      rnc({
        status: StatusRnc.AGUARDANDO_VERIFICACAO,
        responsavel: MARIA,
        assinadoResponsavelEm: ASSINADO_EM,
      }),
    );

    expect(depois.preenchida).toBe(false);
    expect(frase(depois)).toMatch(/verifica/i);

    // A frase MUDA quando a tratativa fecha. Uma implementação que devolvesse
    // sempre o mesmo texto "aguardando" satisfaria o caso anterior e este
    // isoladamente, e o documento nunca sinalizaria que a bola virou.
    expect(frase(depois)).not.toBe(frase(antes));
  });
});

describe('RNC encerrada', () => {
  it('RNC cancelada não fica esperando ninguém', () => {
    const cancelada = rnc({ status: StatusRnc.CANCELADA });

    const frases = [estadoTratativa(cancelada), estadoEficacia(cancelada)].map(
      (estado) => estado.aguardando ?? '',
    );

    // Nenhuma seção pede ação: sem isso, um documento cancelado pediria
    // tratativa para sempre — e o cancelamento é definitivo (§3, sem
    // reabertura).
    for (const texto of frases) {
      expect(texto).not.toMatch(/aguardando (a )?(designa|tratativa|verifica)/i);
    }

    // Mas a frase existe e explica o porquê do vazio: seção em branco sem
    // explicação parece documento incompleto, não documento encerrado.
    expect(frases.join(' ')).toMatch(/cancel/i);
    expect(proximoPasso(cancelada)).toBeNull();
  });

  it('RNC encerrada não tem próximo passo', () => {
    const terminais = [
      StatusRnc.ENCERRADA_EFICAZ,
      StatusRnc.ENCERRADA_INEFICAZ,
      StatusRnc.CANCELADA,
    ];

    const passos = terminais.map((status) =>
      proximoPasso(rnc({ status, responsavel: MARIA, assinadoResponsavelEm: ASSINADO_EM })),
    );

    // `null` é o que faz o painel de ações sumir. Uma frase genérica de
    // "aguardando" num RNC encerrado convidaria alguém a procurar um botão que
    // não existe — e não existe de propósito: nenhum estado terminal tem ação,
    // nem para o RGQ.
    expect(passos).toEqual([null, null, null]);
  });
});

describe('proximoPasso', () => {
  it('o próximo passo de uma RNC aberta é a designação pela Gestão da Qualidade', () => {
    const passo = proximoPasso(rnc({ status: StatusRnc.ABERTA }));

    expect(passo).toMatch(/designa/i);
    // Diz QUEM: sem o responsável pela próxima etapa, a frase vira aviso de que
    // nada aconteceu, em vez de indicação de onde o processo parou.
    expect(passo).toMatch(/qualidade|rgq/i);

    // Decisão 2: a mesma informação para qualquer perfil. Isso está no
    // contrato, não no corpo — a função recebe só o RNC. Um parâmetro de papel
    // aqui seria o começo de "o comum vê uma frase, o RGQ vê outra", e o
    // detalhe deixaria de ser o mesmo documento para todo mundo.
    expect(proximoPasso.length).toBe(1);
  });
});

/**
 * Âncora de cardinalidade: as **seis** ações da matriz §6 — `DESIGNAR`,
 * `REDESIGNAR`, `TRATAR`, `VERIFICAR`, `CANCELAR` e, desde E8 · T8.3,
 * `CORRIGIR`.
 *
 * Literal de propósito. As varreduras abaixo iteram `Object.values(AcaoRnc)`, e
 * um tamanho esperado derivado da mesma lista iterada passaria com a lista
 * vazia — isto é, com o enum inteiro apagado.
 */
const ACOES_DA_MATRIZ = 6;

/**
 * Valor fora do enum, como um dado inesperado pode chegar. O cast duplo é a
 * única forma de alcançar o `?? 'Ação'` do módulo, e é o mesmo formato usado em
 * `status-rnc.test.ts` para o fallback de `estiloStatus`.
 */
const ACAO_FORA_DO_ENUM = 'XPTO' as unknown as AcaoRnc;

/**
 * O texto de cada botão da matriz, na ordem do enum.
 *
 * Literal de propósito. `new Set(rotulos).size` recusa textos **iguais**, nunca
 * textos **errados**: sem esta lista, só `DESIGNAR` e `VERIFICAR` estavam presos
 * ao seu texto, e `REDESIGNAR`, `TRATAR` e `CANCELAR` passariam com qualquer
 * string distinta das demais. E percorrer os rótulos checando
 * `typeof === 'string'` num `Record<AcaoRnc, string>` é asserção que o tipo já
 * garante — não pode falhar, logo não testa.
 *
 * §5.8 e §6 não fixam o texto dos botões; a fonte aqui é o próprio módulo.
 */
const ROTULOS_DA_MATRIZ = [
  'Designar responsável',
  'Redesignar responsável',
  'Preencher tratativa',
  'Verificar eficácia',
  'Cancelar RNC',
  'Corrigir RNC',
];

/** O botão do ramo de fallback: genérico de propósito, mas não vazio. */
const ROTULO_ACAO_PADRAO = 'Ação';

describe('rotuloAcao', () => {
  it('dá ao botão o verbo da ação, não o nome do enum', () => {
    // Contra a string literal, e não só contra "é string não vazia": um mapa que
    // devolvesse o mesmo texto para tudo passaria em qualquer teste mais frouxo.
    expect(rotuloAcao(AcaoRnc.DESIGNAR)).toBe('Designar responsável');
    expect(rotuloAcao(AcaoRnc.VERIFICAR)).toBe('Verificar eficácia');
  });

  it('usa rótulo neutro de fallback para ação desconhecida, sem lançar', () => {
    // Mesma política dos demais mapas de rótulo: valor inesperado não pode
    // quebrar a renderização do painel de ações.
    expect(() => rotuloAcao(ACAO_FORA_DO_ENUM)).not.toThrow();

    const padrao = rotuloAcao(ACAO_FORA_DO_ENUM);
    // Exigência de conteúdo, não só de forma: `not.toThrow()` mais
    // `typeof === 'string'` mais `length > 0` é satisfeito por QUALQUER rótulo
    // real, então nada disso provava que o `??` chegou a ser alcançado. O literal
    // prova — e é o único jeito, porque o fallback deste módulo é "Ação" e não
    // casa com a regex /desconhecid/ dos outros dois mapas.
    expect(padrao).toBe(ROTULO_ACAO_PADRAO);

    // E o fallback tem que ser distinguível de uma ação real — um botão genérico
    // é aceitável; um botão genérico com o texto de "Cancelar RNC" não é.
    const reais = Object.values(AcaoRnc).map((acao) => rotuloAcao(acao));
    expect(reais).toHaveLength(ACOES_DA_MATRIZ);
    expect(reais).not.toContain(padrao);
  });

  it('toda ação da matriz tem texto próprio, nenhuma colapsa no fallback', () => {
    const acoes = Object.values(AcaoRnc);
    const rotulos = acoes.map((acao) => rotuloAcao(acao));
    const padrao = rotuloAcao(ACAO_FORA_DO_ENUM);

    // Âncora literal: `toHaveLength(acoes.length)` seria verde com a lista
    // vazia, e é esse o buraco que este caso existe para tapar.
    expect(rotulos).toHaveLength(ACOES_DA_MATRIZ);

    // O verbo de cada botão. Esta é a linha que recusa o rótulo ERRADO — o
    // `new Set(...).size` abaixo só recusa o rótulo REPETIDO, e `REDESIGNAR`,
    // `TRATAR` e `CANCELAR` não estavam presos a texto nenhum.
    expect(rotulos).toEqual(ROTULOS_DA_MATRIZ);

    // O caso que carrega o peso: T7.4 constrói `transicao()` sobre a mesma
    // tabela e pode acrescentar uma ação. Sem entrada no mapa, o detalhe passa a
    // desenhar um botão escrito "Ação" — que não diz o que faz — e nada acusa.
    expect(rotulos).not.toContain(padrao);

    // Seis textos distintos: `DESIGNAR` e `REDESIGNAR` são as duas vizinhas em
    // que copiar/colar a entrada do mapa sem trocar o texto passa despercebido.
    expect(new Set(rotulos).size).toBe(ACOES_DA_MATRIZ);
  });
});

/**
 * `rotaAcao` (E6, casos 58 a 60 do plano) — o **destino** de cada botão, irmão
 * de `rotuloAcao`.
 *
 * Até E5 os cinco botões apareciam desabilitados, porque nenhuma das telas de
 * ação existia. E6 ligou a primeira (`/rnc/[id]/tratativa`) e **E7 liga a
 * última** (`/rnc/[id]/verificacao`). As três que continuam sem rota são as
 * três que **nunca terão**: `DESIGNAR`, `REDESIGNAR` e `CANCELAR` são modais do
 * próprio detalhe — não há tela para onde navegar. Não existe mais "espera a
 * próxima épica" neste mapa.
 *
 * `null` é resposta legítima, não ausência de resposta: é o que faz o painel
 * renderizar um botão que abre diálogo (ou um botão desabilitado) em vez de um
 * link para 404.
 */
describe('rotaAcao', () => {
  it('a ação de tratar leva à tela de tratativa', () => {
    // O `id` entra no caminho — uma rota fixa mandaria todo mundo para a mesma
    // RNC. É o mesmo destino de `rotaPendencia(MINHA_TRATATIVA, id)`, e os dois
    // precisam concordar: são o botão e o clique da pendência para a mesma tela.
    expect(rotaAcao(AcaoRnc.TRATAR, 'r1')).toBe('/rnc/r1/tratativa');
    expect(rotaAcao(AcaoRnc.TRATAR, 'r2')).toBe('/rnc/r2/tratativa');
  });

  it('designar e redesignar não têm rota — são modal', () => {
    // §5.5 chama a designação de "modal simples", e ele mora no próprio detalhe:
    // não há tela para onde navegar. Devolver uma rota aqui produziria um link
    // para 404 no botão mais usado do RGQ.
    expect(rotaAcao(AcaoRnc.DESIGNAR, 'r1')).toBeNull();
    expect(rotaAcao(AcaoRnc.REDESIGNAR, 'r1')).toBeNull();

    // Contraste obrigatório: uma função que devolvesse `null` para tudo passaria
    // neste caso e no seguinte. É `TRATAR` que prova que o `null` foi uma
    // decisão, e não a implementação inteira faltando.
    expect(rotaAcao(AcaoRnc.TRATAR, 'r1')).not.toBeNull();
  });

  it('a ação de verificar leva à tela de verificação', () => {
    // E7 liga a última tela de ação (§5.7). O `id` entra no caminho — uma rota
    // fixa mandaria todo mundo para a mesma RNC —, e o destino é o MESMO de
    // `rotaPendencia(AGUARDANDO_VERIFICACAO, id)`: o botão do detalhe e o clique
    // da pendência abrem a mesma tela.
    expect(rotaAcao(AcaoRnc.VERIFICAR, 'r1')).toBe('/rnc/r1/verificacao');
    expect(rotaAcao(AcaoRnc.VERIFICAR, 'r2')).toBe('/rnc/r2/verificacao');
  });

  it('cancelar continua sem rota — é modal do detalhe', () => {
    // Motivo diferente do de E6: `CANCELAR` não esperava tela nenhuma. O
    // cancelamento é um `Dialog` do próprio detalhe (justificativa obrigatória
    // + confirmação de irreversibilidade), como a designação de §5.5 — não há
    // para onde navegar, e devolver uma rota aqui produziria link para 404.
    expect(rotaAcao(AcaoRnc.CANCELAR, 'r1')).toBeNull();

    // Contraste obrigatório: uma função que devolvesse `null` para tudo passaria
    // neste caso. São `TRATAR` e `VERIFICAR` que provam que o `null` é decisão,
    // e não implementação faltando.
    expect(rotaAcao(AcaoRnc.TRATAR, 'r1')).not.toBeNull();
    expect(rotaAcao(AcaoRnc.VERIFICAR, 'r1')).not.toBeNull();

    // A divisão exata da matriz: das SEIS ações, TRÊS têm tela (`TRATAR`,
    // `VERIFICAR` e `CORRIGIR`) e TRÊS são modal do detalhe (`DESIGNAR`,
    // `REDESIGNAR`, `CANCELAR`). Contar os dois lados é o que pega uma rota
    // criada por engano para o que é modal — `typeof destino === 'string' ||
    // destino === null` não pegaria, porque o tipo de retorno já garante isso e
    // a asserção não pode falhar.
    const destinos = Object.values(AcaoRnc).map((acao) => rotaAcao(acao, 'r1'));
    expect(destinos).toHaveLength(ACOES_DA_MATRIZ);
    expect(destinos.filter((destino) => destino === null)).toHaveLength(3);
    expect(destinos.filter((destino) => destino !== null)).toHaveLength(3);
  });

  it('a ação de corrigir leva à tela de correção', () => {
    // E8 · T8.3: a correção pós-assinatura é a terceira tela de ação, e a única
    // que existe também para a RNC **encerrada** (§6 — o estado exigido para
    // editar após assinatura é literalmente "qualquer"). O `id` entra no
    // caminho, como nas outras duas.
    expect(rotaAcao(AcaoRnc.CORRIGIR, 'r1')).toBe('/rnc/r1/correcao');
    expect(rotaAcao(AcaoRnc.CORRIGIR, 'r2')).toBe('/rnc/r2/correcao');

    // E ela não colide com as outras duas telas de ação: um copiar/colar da
    // entrada de `VERIFICAR` mandaria o RGQ para a verificação de uma RNC já
    // encerrada, que responde `notFound()`.
    expect(rotaAcao(AcaoRnc.CORRIGIR, 'r1')).not.toBe(rotaAcao(AcaoRnc.TRATAR, 'r1'));
    expect(rotaAcao(AcaoRnc.CORRIGIR, 'r1')).not.toBe(rotaAcao(AcaoRnc.VERIFICAR, 'r1'));
  });
});

/**
 * `encerramentoDo` (E7 · T7.2 e T7.3) — a faixa que o detalhe mostra no topo de
 * um documento já fechado.
 *
 * Enquanto a RNC está viva, quem explica o estado são as três seções e o
 * `proximoPasso`. Fechada, falta a informação que **só** existe no desfecho:
 * §5.7 manda o nº da RAC aparecer **em destaque no detalhe e no PDF** quando a
 * solução foi inadequada, e §6 exige justificativa no cancelamento — que, sem
 * uma faixa própria, ficaria gravada no documento sem nunca ser lida.
 *
 * `null` para RNC em aberto é resposta legítima: é o que faz a faixa não
 * renderizar, em vez de renderizar vazia.
 */

/** O RNC como a faixa de encerramento o enxerga — o recorte de `encerramentoDo`. */
type RncEncerrado = {
  status: StatusRnc;
  numeroRacLegado: string | null;
  justificativaCancelamento: string | null;
};

function encerrado(dados: Partial<RncEncerrado> = {}): RncEncerrado {
  return {
    status: StatusRnc.ENCERRADA_EFICAZ,
    numeroRacLegado: null,
    justificativaCancelamento: null,
    ...dados,
  };
}

/** A faixa, provando que ela existe antes de inspecioná-la. */
function faixa(rnc: RncEncerrado): {
  titulo: string;
  destaque: { rotulo: string; valor: string } | null;
} {
  const encerramento = encerramentoDo(rnc);
  if (encerramento === null) {
    throw new Error(
      `esperava a faixa de encerramento, e veio null para o status ${rnc.status}`,
    );
  }
  if (typeof encerramento.titulo !== 'string' || encerramento.titulo.trim() === '') {
    throw new Error(
      `esperava título de encerramento, recebido: ${JSON.stringify(encerramento.titulo)}`,
    );
  }
  return encerramento;
}

describe('encerramentoDo', () => {
  it('RNC em aberto não tem faixa de encerramento', () => {
    expect(encerramentoDo(encerrado({ status: StatusRnc.EM_TRATATIVA }))).toBeNull();

    // Contraste obrigatório: uma função que devolvesse `null` para tudo passaria
    // neste caso — e a faixa nunca apareceria, em RNC nenhuma. Os três status em
    // aberto de um lado, um encerrado do outro.
    expect(encerramentoDo(encerrado({ status: StatusRnc.ABERTA }))).toBeNull();
    expect(
      encerramentoDo(encerrado({ status: StatusRnc.AGUARDANDO_VERIFICACAO })),
    ).toBeNull();
    expect(encerramentoDo(encerrado({ status: StatusRnc.ENCERRADA_EFICAZ }))).not.toBeNull();
  });

  it('RNC ineficaz põe o nº da RAC em destaque', () => {
    const encerramento = faixa(
      encerrado({ status: StatusRnc.ENCERRADA_INEFICAZ, numeroRacLegado: 'RAC 012/2026' }),
    );

    // §5.7 é literal: o número é "exibido em destaque no detalhe e no PDF". Ele
    // é a única ponta solta do documento — o ciclo de ação corretiva acontece
    // fora deste sistema (§12), e é por este número que alguém o encontra.
    expect(encerramento.destaque).not.toBeNull();
    expect(encerramento.destaque?.valor).toContain('RAC 012/2026');

    // O rótulo, e não só o valor: um número solto na tela não diz o que é.
    expect(encerramento.destaque?.rotulo).toBe('Nº da RAC');
  });

  it('RNC cancelada mostra a justificativa', () => {
    const justificativa = 'Aberta em duplicidade da 0012/2026.';
    const encerramento = faixa(
      encerrado({
        status: StatusRnc.CANCELADA,
        justificativaCancelamento: justificativa,
      }),
    );

    // §6 exige a justificativa, e o detalhe é onde ela é lida (o `LogAuditoria`
    // é a trilha, não o documento — T8.1). Sem isto, o documento diria
    // "cancelada" e nada mais, para sempre: não há reabertura nem quem perguntar.
    expect(encerramento.destaque?.valor).toContain(justificativa);
    expect(encerramento.destaque?.rotulo).toMatch(/justificativa/i);

    // E o título distingue o cancelamento do encerramento por verificação: os
    // dois são terminais, mas um diz que o ciclo terminou e o outro que ele não
    // aconteceu.
    expect(encerramento.titulo).not.toBe(
      faixa(encerrado({ status: StatusRnc.ENCERRADA_EFICAZ })).titulo,
    );
  });

  it('RNC eficaz encerra sem destaque', () => {
    const encerramento = faixa(
      encerrado({ status: StatusRnc.ENCERRADA_EFICAZ, numeroRacLegado: null }),
    );

    // O desfecho feliz não tem nada a destacar: não há RAC (a solução foi
    // adequada) nem justificativa. `null` é o que faz a faixa mostrar só o
    // título — um destaque vazio pareceria campo que ninguém preencheu.
    expect(encerramento.destaque).toBeNull();
    expect(encerramento.titulo).toMatch(/eficaz|encerrad/i);
  });
});
