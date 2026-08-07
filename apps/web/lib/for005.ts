import { textoAssinatura } from '@rnc/core';

import type { RacDetalhe } from './consulta-rac';
import {
  encerramentoDoRac,
  estadoTratamento,
  estadoVerificacao,
  type FaixaEncerramentoRac,
} from './detalhe-rac';
import { formatarData, formatarDataHora } from './format';
import { rotuloFormaDeteccao } from './forma-deteccao-rac';

/**
 * Montagem do FOR 005 para exportação em PDF (§7.5 do módulo) — E12 · T12.4.
 *
 * Espelha `lib/for004.ts` (E9): a parte **pura** da exportação — dado o RAC, o que
 * o papel diz. Não sabe desenhar: quem desenha é
 * `app/(app)/rac/[id]/pdf/documento-for005.tsx`, em componentes `@react-pdf`.
 *
 * Decisões herdadas de `for004.ts`:
 *
 * 1. **A frase de seção vazia e a faixa de desfecho são REUSADAS** de
 *    `detalhe-rac.ts` (`estadoTratamento`, `estadoVerificacao`, `encerramentoDoRac`).
 *    Tela e PDF dizem a mesma coisa sobre o mesmo RAC.
 * 2. **O carimbo sai de `textoAssinatura` (core) + `formatarDataHora`** — os
 *    mesmos dois da tela. No papel, ocupa o lugar da linha de assinatura.
 * 3. **Valor ausente vira travessão, nunca string vazia.**
 * 4. **Nada aqui lança.** Dado inesperado do banco não pode impedir a exportação
 *    de um documento já assinado.
 * 5. **RAC parcialmente preenchido também exporta** — sem guarda de "só se
 *    completo".
 */

/** Identificação da versão do formulário aprovado, no rodapé de toda página. */
export const RODAPE_FOR005 = 'For 005 - Ver.01';

/** Título do documento impresso. */
export const TITULO_FOR005 = 'REGISTRO DE AÇÃO CORRETIVA';

/** O que ocupa o lugar de um valor que não existe. */
const AUSENTE = '—';

/** Prefixo do arquivo baixado; sozinho, é o nome degradado de último recurso. */
const PREFIXO_ARQUIVO = 'RAC';

/** Um par rótulo/valor do documento. */
export type CampoFor005 = {
  rotulo: string;
  valor: string;
  largura: 'meia' | 'inteira';
};

/** Uma seção do FOR 005. */
export type SecaoFor005 = {
  titulo: string;
  preenchida: boolean;
  /** Frase de espera da seção ainda não preenchida; `null` quando fechada. */
  aguardando: string | null;
  campos: CampoFor005[];
  /** `textoAssinatura` já pronto, ou `null` quando ninguém assinou a seção. */
  carimbo: string | null;
};

/** Uma linha do plano de ação impressa. */
export type LinhaPlanoFor005 = {
  tipo: string;
  descricao: string;
  responsavel: string;
  setor: string;
  prazo: string;
  concluida: boolean;
  /** "Concluída em … por …" ou "Pendente". */
  status: string;
};

/** O FOR 005 inteiro, pronto para ser desenhado. */
export type DocumentoFor005 = {
  numero: string;
  titulo: string;
  rodape: string;
  /** Desfecho do RAC encerrado; `null` enquanto está em aberto. */
  encerramento: FaixaEncerramentoRac | null;
  secoes: SecaoFor005[];
  plano: LinhaPlanoFor005[];
};

/** Texto utilizável, ou o travessão — só-espaços conta como ausente. */
function texto(valor: string | null | undefined): string {
  const limpo = valor?.trim();
  return limpo ? limpo : AUSENTE;
}

/** Data no padrão do sistema (`dd/mm/aaaa`), ou travessão. */
function data(valor: Date | null | undefined): string {
  if (valor === null || valor === undefined) return AUSENTE;
  return texto(formatarData(valor));
}

/** Sim/Não do papel — `null` (ainda não respondido) vira travessão. */
function simNao(valor: boolean | null | undefined): string {
  if (valor === null || valor === undefined) return AUSENTE;
  return valor ? 'Sim' : 'Não';
}

/**
 * O carimbo de assinatura de uma seção, ou `null`.
 *
 * `null` é decisão, não ausência: carimbo em seção não assinada seria assinatura
 * em branco. Exige as **duas** pontas (a pessoa e o instante).
 */
function carimbo(
  pessoa: { nome: string; username: string } | null,
  assinadoEm: Date | null,
): string | null {
  if (pessoa === null || assinadoEm === null) return null;

  return textoAssinatura({
    nome: pessoa.nome,
    username: pessoa.username,
    dataHoraFormatada: formatarDataHora(assinadoEm),
  });
}

/** Seção 1 — Identificação e detecção (§7.1). A abertura não assina: carimbo `null`. */
function secaoAbertura(rac: RacDetalhe): SecaoFor005 {
  return {
    titulo: 'Identificação e detecção',
    // A abertura sempre está preenchida (o RAC nasce dela).
    preenchida: true,
    aguardando: null,
    campos: [
      { rotulo: 'RAC Nº', valor: texto(rac.numero), largura: 'meia' },
      { rotulo: 'Data de abertura', valor: data(rac.dataAbertura), largura: 'meia' },
      { rotulo: 'Data da detecção', valor: data(rac.dataDeteccao), largura: 'meia' },
      {
        rotulo: 'Responsável pelo processo',
        valor: texto(rac.responsavelProcesso?.nome),
        largura: 'meia',
      },
      {
        rotulo: 'Setor do responsável',
        valor: texto(rac.responsavelProcessoSetor?.nome),
        largura: 'meia',
      },
      {
        rotulo: 'Forma de detecção',
        valor: texto(rotuloFormaDeteccao(rac.formaDeteccao)),
        largura: 'meia',
      },
      { rotulo: 'Referência', valor: texto(rac.formaDeteccaoRef), largura: 'meia' },
      {
        rotulo: 'Descrição da não conformidade',
        valor: texto(rac.descricaoNc),
        largura: 'inteira',
      },
      {
        rotulo: 'Abrangência / efeito / impacto',
        valor: texto(rac.abrangencia),
        largura: 'inteira',
      },
    ],
    carimbo: null,
  };
}

/** Seção 2 — Tratamento (campos 3 a 9). Carimbo do responsável pelo processo (§7.2). */
function secaoTratamento(rac: RacDetalhe): SecaoFor005 {
  const estado = estadoTratamento(rac);

  return {
    titulo: 'Tratamento',
    preenchida: estado.preenchida,
    aguardando: estado.aguardando,
    campos: [
      {
        rotulo: 'A ação imediata foi eficaz?',
        valor: simNao(rac.acaoImediataEficaz),
        largura: 'meia',
      },
      {
        rotulo: 'Responsável pela análise',
        valor: texto(rac.analiseResponsavel?.nome),
        largura: 'meia',
      },
      { rotulo: 'Data da análise', valor: data(rac.analiseData), largura: 'meia' },
      { rotulo: 'Observações da análise', valor: texto(rac.analiseObs), largura: 'inteira' },
      { rotulo: 'Causa raiz (campo 5)', valor: texto(rac.causaRaiz), largura: 'inteira' },
      {
        rotulo: 'Atualizar Riscos e Oportunidades? (7)',
        valor: simNao(rac.atualizarRiscos),
        largura: 'meia',
      },
      {
        rotulo: 'Pode ocorrer em outros processos? (8)',
        valor: simNao(rac.podeOutrosProcessos),
        largura: 'meia',
      },
      {
        rotulo: 'Onde mais pode ocorrer',
        valor: texto(rac.podeOutrosProcessosDesc),
        largura: 'inteira',
      },
      {
        rotulo: 'Precisa de mudança no SG? (9)',
        valor: simNao(rac.necessitaMudancaSg),
        largura: 'meia',
      },
    ],
    carimbo: carimbo(rac.responsavelProcesso, rac.assinadoResponsavelProcessoEm),
  };
}

/** Seção 3 — Verificação da eficácia (campo 10). Carimbo do RGQ (§7.3). */
function secaoVerificacao(rac: RacDetalhe): SecaoFor005 {
  const estado = estadoVerificacao(rac);

  return {
    titulo: 'Verificação da eficácia',
    preenchida: estado.preenchida,
    aguardando: estado.aguardando,
    campos: [
      {
        rotulo: 'Responsável pela Gestão da Qualidade',
        valor: texto(rac.rgq?.nome),
        largura: 'meia',
      },
      { rotulo: 'Implementada?', valor: simNao(rac.implementado), largura: 'meia' },
      { rotulo: 'Eficaz?', valor: simNao(rac.eficaz), largura: 'meia' },
      { rotulo: 'Observações', valor: texto(rac.verificacaoObs), largura: 'inteira' },
    ],
    carimbo: carimbo(rac.rgq, rac.assinadoRgqEm),
  };
}

/** Rótulo de tipo de ação, sem depender de mapa de UI (poucos valores fixos). */
function rotuloTipoAcao(tipo: string): string {
  if (tipo === 'IMEDIATA') return 'Imediata';
  if (tipo === 'CORRETIVA') return 'Corretiva';
  return 'Ação';
}

/** O plano de ação (campos 3 e 6), com o carimbo de conclusão por linha (§7.4). */
function planoDeAcao(rac: RacDetalhe): LinhaPlanoFor005[] {
  return rac.acoes.map((acao) => {
    const concluida = acao.concluida === true;
    const status = concluida
      ? `Concluída em ${data(acao.concluidaEm)} por ${texto(acao.concluidaPor?.nome)}`
      : 'Pendente';

    return {
      tipo: rotuloTipoAcao(acao.tipo),
      descricao: texto(acao.descricao),
      responsavel: texto(acao.responsavel?.nome),
      setor: texto(acao.setor?.nome),
      prazo: data(acao.prazo),
      concluida,
      status,
    };
  });
}

/**
 * O FOR 005 de um RAC, na forma que o papel tem.
 *
 * Recebe `RacDetalhe` — o mesmo documento que o detalhe (§7.5) consome —, e não um
 * tipo próprio e estreito: amarrar-se ao retorno da consulta é o que faz um campo
 * removido de `SELECAO_DETALHE_RAC` quebrar a compilação em vez de sumir da folha
 * assinada. Sempre devolve as seções, em qualquer estado (RAC parcial também
 * exporta).
 */
export function documentoFor005(rac: RacDetalhe): DocumentoFor005 {
  return {
    numero: rac.numero,
    titulo: TITULO_FOR005,
    rodape: RODAPE_FOR005,
    encerramento: encerramentoDoRac(rac),
    secoes: [secaoAbertura(rac), secaoTratamento(rac), secaoVerificacao(rac)],
    plano: planoDeAcao(rac),
  };
}

/**
 * O nome do arquivo baixado, a partir do número do RAC (`RAC 0001/2026`).
 *
 * O destino é um cabeçalho HTTP (`Content-Disposition`), onde `/` quebra o caminho
 * e `"` fecha o `filename` antes da hora. Espaço e barra viram hífen (o número
 * continua legível); o que sobra fora de `[A-Za-z0-9-]` é descartado. Nunca
 * devolve string vazia.
 */
export function nomeArquivoFor005(numero: string): string {
  const base = (numero ?? '')
    .replace(/[\s/]+/g, '-')
    .replace(/[^A-Za-z0-9-]/g, '')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '');

  return base === '' ? `${PREFIXO_ARQUIVO}.pdf` : `${PREFIXO_ARQUIVO}-${base}.pdf`;
}
