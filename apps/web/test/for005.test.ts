import { describe, it, expect } from 'vitest';

import { FormaDeteccao, StatusRac, TipoAcaoRac } from '@rnc/core';

import type { RacDetalhe } from '@/lib/consulta-rac';
import {
  RODAPE_FOR005,
  documentoFor005,
  nomeArquivoFor005,
  type DocumentoFor005,
  type SecaoFor005,
} from '@/lib/for005';

/**
 * Testes TDD da montagem do FOR 005 (@rnc/web, lib/for005) — E12 (T12.4).
 *
 * §7.5 do módulo: *"PDF — replica o FOR 005, com os carimbos no lugar das linhas
 * de assinatura, respeitando a regra de visibilidade"*. Este módulo é a parte
 * **pura** disso — dado o RAC, o que o papel diz. Mora em `lib/` e não no
 * componente `@react-pdf` pelo mesmo motivo de `for004.ts` (E9): o ambiente de
 * teste é `node`, sem DOM. `pdf/documento-for005.tsx` só desenha.
 *
 * Invariantes que os casos carregam:
 *
 * - **RAC parcialmente preenchido também exporta.** Campo ausente vira travessão,
 *   carimbo de seção não assinada é `null` — e nada lança.
 * - **Os carimbos são os dois do §4 do módulo:** o do responsável pelo processo
 *   (fim do tratamento) e o do RGQ (verificação, campo 10), via `textoAssinatura`
 *   do core.
 * - **A faixa de desfecho leva o nº da Nova Ação** quando o RAC encerra ineficaz e
 *   já encadeou (§7.3) — o vínculo é derivado (`novasAcoes`), não uma coluna.
 * - **O rodapé é `For 005 - Ver.01`** — a versão do formulário aprovado.
 *
 * Funções puras: sem React, sem Prisma, sem mock.
 */

const RESP_PROCESSO = { nome: 'João Silva', username: 'jsilva' };
const RGQ = { nome: 'Ana Lima', username: 'alima' };
const OPERADOR = { nome: 'André Op', username: 'aop' };

const DETECCAO = new Date('2026-07-01T12:00:00Z');
const ABERTURA = new Date('2026-07-01T13:00:00Z');
const ANALISE = new Date('2026-07-05T12:00:00Z');
const PRAZO = new Date('2026-07-30T12:00:00Z');
// 17:30 UTC = 14:30 em São Paulo.
const ASSIN_PROCESSO = new Date('2026-07-10T17:30:00Z');
const ASSIN_RGQ = new Date('2026-07-20T17:40:00Z');

/** RAC sintético recém-aberto; cada caso altera só o que está testando. */
function rac(dados: Partial<RacDetalhe> = {}): RacDetalhe {
  return {
    id: 'rac-1',
    numero: 'RAC 0001/2026',
    ano: 2026,
    sequencial: 1,
    status: StatusRac.ABERTO,

    // Abertura (§7.1)
    dataDeteccao: DETECCAO,
    dataAbertura: ABERTURA,
    responsavelProcessoId: 'u-resp',
    formaDeteccao: FormaDeteccao.AUDITORIA_INTERNA,
    formaDeteccaoRef: 'AI-2026-03',
    descricaoNc: 'Não conformidade reincidente na etapa de solda.',
    abrangencia: 'Linha 2, turno da tarde.',
    responsavelProcesso: RESP_PROCESSO,
    responsavelProcessoSetor: { nome: 'Produção' },

    // Ação imediata e análise (campos 3, 4)
    acaoImediataEficaz: null,
    analiseData: null,
    analiseObs: null,
    assinadoResponsavelProcessoEm: null,
    analiseResponsavel: null,

    // Causa raiz e desdobramentos (campos 5, 7, 8, 9)
    causaRaiz: null,
    atualizarRiscos: null,
    podeOutrosProcessos: null,
    podeOutrosProcessosDesc: null,
    necessitaMudancaSg: null,

    // Verificação (campo 10)
    rgqId: null,
    implementado: null,
    eficaz: null,
    verificacaoObs: null,
    assinadoRgqEm: null,
    rgq: null,

    // Cancelamento
    canceladoEm: null,
    justificativaCancelamento: null,
    canceladoPor: null,

    // Vínculos (§8 / §4)
    rncOrigemId: null,
    rncOrigem: null,
    novaAcaoDeId: null,
    novaAcaoDe: null,
    novasAcoes: [],

    // Plano de ação (campos 3 e 6)
    acoes: [],

    ...dados,
  } as RacDetalhe;
}

/** RAC encerrado ineficaz, com tratamento e verificação assinados e Nova Ação. */
function racCompleto(dados: Partial<RacDetalhe> = {}): RacDetalhe {
  return rac({
    status: StatusRac.ENCERRADO_INEFICAZ,

    acaoImediataEficaz: false,
    analiseData: ANALISE,
    analiseObs: 'Contenção insuficiente.',
    assinadoResponsavelProcessoEm: ASSIN_PROCESSO,
    analiseResponsavel: RESP_PROCESSO,

    causaRaiz: 'Falta de padrão de parâmetro de solda.',
    atualizarRiscos: true,
    podeOutrosProcessos: false,
    necessitaMudancaSg: false,

    implementado: true,
    eficaz: false,
    verificacaoObs: 'Reincidência na reinspeção.',
    assinadoRgqEm: ASSIN_RGQ,
    rgqId: 'u-rgq',
    rgq: RGQ,

    // Nova Ação encadeada (o filho aponta para este RAC; aqui vem derivado).
    novasAcoes: [{ id: 'rac-2', numero: 'RAC 0002/2026', status: StatusRac.ABERTO }],

    acoes: [
      {
        id: 'ra-1',
        tipo: TipoAcaoRac.IMEDIATA,
        descricao: 'Isolar o lote afetado.',
        prazo: PRAZO,
        concluida: true,
        concluidaEm: new Date('2026-07-06T12:00:00Z'),
        responsavelId: OPERADOR.username,
        responsavel: OPERADOR,
        setor: null,
        concluidaPor: OPERADOR,
      },
      {
        id: 'ra-2',
        tipo: TipoAcaoRac.CORRETIVA,
        descricao: 'Criar instrução de trabalho.',
        prazo: PRAZO,
        concluida: false,
        concluidaEm: null,
        responsavelId: 'u-eng',
        responsavel: { nome: 'Eng Fulano', username: 'eng' },
        setor: { nome: 'Engenharia' },
        concluidaPor: null,
      },
    ],

    ...dados,
  });
}

/** Todos os carimbos não nulos do documento (o lugar das linhas de assinatura). */
function carimbos(documento: DocumentoFor005): string[] {
  return documento.secoes
    .map((secao) => secao.carimbo)
    .filter((carimbo): carimbo is string => carimbo !== null);
}

/** Um campo com valor `AUSENTE` prova que campo não preenchido vira travessão. */
function todosOsValores(documento: DocumentoFor005): string[] {
  return documento.secoes.flatMap((secao: SecaoFor005) => secao.campos.map((campo) => campo.valor));
}

describe('documentoFor005 — estrutura e rodapé', () => {
  it('monta as seções, com o rodapé "For 005 - Ver.01" e o número lido, não gerado', () => {
    const documento = documentoFor005(racCompleto());

    expect(documento.secoes.length).toBeGreaterThan(0);
    // Nenhuma seção sem título.
    expect(documento.secoes.every((secao) => secao.titulo.trim().length > 0)).toBe(true);

    expect(documento.rodape).toBe('For 005 - Ver.01');
    expect(documento.rodape).toBe(RODAPE_FOR005);
    expect(documento.numero).toBe('RAC 0001/2026');
  });
});

describe('documentoFor005 — RAC parcialmente preenchido (T12.4)', () => {
  it('RAC recém-aberto exporta sem lançar, com campos ausentes em travessão e sem carimbo', () => {
    const documento = documentoFor005(rac({ status: StatusRac.ABERTO }));

    // Nada lança e o desfecho não aparece enquanto o RAC está em aberto.
    expect(documento.encerramento).toBeNull();

    // Campo não preenchido vira travessão (a análise, a verificação, a causa raiz).
    expect(todosOsValores(documento)).toContain('—');
    // E nunca string vazia — campo em branco no papel parece campo esquecido.
    expect(todosOsValores(documento)).not.toContain('');

    // Ninguém assinou ainda: nenhum carimbo.
    expect(carimbos(documento)).toEqual([]);
  });
});

describe('documentoFor005 — carimbos e desfecho', () => {
  it('traz os carimbos do responsável pelo processo e do RGQ', () => {
    const documento = documentoFor005(racCompleto());

    const assinaturas = carimbos(documento);
    // As DUAS assinaturas do §4 do módulo (responsável pelo processo + RGQ).
    expect(assinaturas).toHaveLength(2);

    // O enunciado padronizado do core (`textoAssinatura`), com a pessoa de cada
    // seção — trocar um nome aqui seria falsificar carimbo.
    expect(assinaturas.some((c) => c.includes('João Silva (jsilva)'))).toBe(true);
    expect(assinaturas.some((c) => c.includes('Ana Lima (alima)'))).toBe(true);
    // O enunciado é o do §4 (o mesmo do FOR 004).
    expect(assinaturas.every((c) => c.startsWith('Assinado eletronicamente por'))).toBe(true);
  });

  it('a faixa de desfecho ineficaz destaca o nº da Nova Ação', () => {
    const documento = documentoFor005(racCompleto());

    // §7.3: ao reprovar, o nº da Nova Ação aparece em destaque; o vínculo é
    // derivado (`novasAcoes`), não uma coluna de número no pai.
    expect(documento.encerramento).not.toBeNull();
    expect(documento.encerramento?.titulo).toMatch(/ineficaz/i);
    expect(documento.encerramento?.destaque).toEqual({
      rotulo: 'Nº da Nova Ação',
      valor: 'RAC 0002/2026',
    });
  });

  it('RAC cancelado leva a justificativa para o documento', () => {
    const documento = documentoFor005(
      rac({
        status: StatusRac.CANCELADO,
        canceladoEm: new Date('2026-07-15T12:00:00Z'),
        canceladoPor: RGQ,
        justificativaCancelamento: 'Aberto em duplicidade do RAC 0012/2026.',
      }),
    );

    expect(documento.encerramento?.titulo).toMatch(/cancelad/i);
    expect(documento.encerramento?.destaque?.rotulo).toMatch(/justificativa/i);
    expect(documento.encerramento?.destaque?.valor).toBe('Aberto em duplicidade do RAC 0012/2026.');
  });
});

describe('documentoFor005 — plano de ação', () => {
  it('lista as ações com o carimbo de conclusão por linha', () => {
    const documento = documentoFor005(racCompleto());

    expect(documento.plano).toHaveLength(2);

    const imediata = documento.plano.find((linha) => linha.descricao.includes('Isolar'));
    // A ação concluída mostra quem concluiu e quando (§7.4).
    expect(imediata?.concluida).toBe(true);
    expect(imediata?.status).toMatch(/André Op/);

    const corretiva = documento.plano.find((linha) => linha.descricao.includes('instrução'));
    expect(corretiva?.concluida).toBe(false);
  });
});

describe('nomeArquivoFor005', () => {
  it('sanea a barra e o prefixo do número do RAC', () => {
    const nome = nomeArquivoFor005('RAC 0001/2026');

    // `/` é separador de caminho e `"` fecha o `filename="..."` antes da hora.
    expect(nome).not.toContain('/');
    expect(nome).not.toContain('"');
    expect(nome).not.toContain(' ');
    expect(nome).toMatch(/^RAC-[A-Za-z0-9-]+\.pdf$/);
    // O número continua legível.
    expect(nome).toContain('0001-2026');
  });

  it('nunca devolve nome vazio', () => {
    const vazio = nomeArquivoFor005('');
    const soLixo = nomeArquivoFor005('///');

    expect(vazio).toMatch(/^[A-Za-z0-9-]+\.pdf$/);
    expect(soLixo).toMatch(/^[A-Za-z0-9-]+\.pdf$/);
    expect(vazio.endsWith('.pdf')).toBe(true);
  });
});
