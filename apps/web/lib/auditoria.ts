import { headers } from 'next/headers';

import type { AcaoAuditoria, DetalheAuditoria } from '@rnc/core';
import type { AuditoriaDaEscrita } from '@rnc/db';

/**
 * Carimbo de auditoria da web (E8 · T8.1) — servidor apenas.
 *
 * §7 define a coluna `ip` do `LogAuditoria`, e ela é **`NOT NULL`**. O endereço
 * vem de cabeçalho HTTP, que pode simplesmente não existir: chamada local,
 * teste, proxy mal configurado. Esta é a fronteira que garante que a inserção do
 * log nunca derrube a escrita que o originou por causa disso — e as duas moram
 * na mesma transação, então uma falha aqui desfaria o login, a abertura ou a
 * designação.
 *
 * **O cabeçalho é evidência, não identidade.** Quem fala direto com a aplicação
 * pode forjar `x-forwarded-for` à vontade; ele só passa a valer alguma coisa
 * atrás do proxy, que anexa o hop confiável. Quem responde "quem fez" é o
 * `usuarioId`, que sai da sessão e é conferido no banco a cada request (E2). O IP
 * responde "de onde", com a confiança que a rede permitir.
 *
 * **Contrato do IP reescrito para exposição pública (VPS + Coolify/Traefik):**
 * lê o **último** endereço do `x-forwarded-for`, não o primeiro. O Caddy do perfil
 * LAN **sobrescrevia** o header com o IP do peer (o primeiro era confiável); o
 * Traefik do Coolify **anexa** o IP observado ao FINAL da cadeia, e o que o cliente
 * pré-injetou fica ANTES. Com **um** proxy confiável, o hop verdadeiro é o último.
 *
 * A divisão com `@rnc/db` é a de sempre: aqui se **monta** a carga (que precisa
 * do request); lá se **grava**, dentro da transação da escrita.
 */

/**
 * Marcador para quando não há cabeçalho de endereço.
 *
 * Texto, e não string vazia: `''` gravado na coluna pareceria endereço
 * registrado e não é. É a mesma escolha dos fallbacks de rótulo do sistema —
 * genérico, mas nunca vazio.
 */
export const IP_DESCONHECIDO = 'desconhecido';

/**
 * O endereço de quem fez a requisição.
 *
 * Fonte única: o **último** endereço do `x-forwarded-for` → `IP_DESCONHECIDO`.
 *
 * - **`x-forwarded-for` traz a cadeia inteira.** Atrás de um proxy confiável
 *   (Traefik), o hop verdadeiro é o **último** — o que o proxy anexou. Pegar o
 *   primeiro gravaria o valor que o cliente pôde forjar antes do proxy.
 * - **O ramo `x-real-ip` foi REMOVIDO** de propósito: atrás do Traefik ele não é
 *   a fonte de verdade, e mantê-lo reabriria um caminho de IP fora do hop
 *   confiável.
 *
 * Descarta entradas em branco (cabeçalho presente mas vazio, vírgula à toa) e
 * **nunca devolve string vazia**: um `''` gravado pareceria endereço registrado,
 * e a coluna `ip` é `NOT NULL` (§7).
 */
export async function ipDaRequisicao(): Promise<string> {
  const cabecalhos = await headers();

  const enderecos = (cabecalhos.get('x-forwarded-for') ?? '')
    .split(',')
    .map((endereco) => endereco.trim())
    .filter((endereco) => endereco !== '');

  return enderecos.at(-1) ?? IP_DESCONHECIDO;
}

/**
 * Monta o carimbo que desce até a camada de dados.
 *
 * `rncId` **não** entra aqui: quem o conhece é a própria escrita — na abertura
 * ele só existe depois do `create`, dentro da transação.
 *
 * `detalhe` tem default `{}` porque há ação sem antes/depois: o login é o fato
 * de ter acontecido, e um detalhe fabricado seria ruído numa tabela que não pode
 * ser limpa depois.
 */
export async function carimboAuditoria(
  usuarioId: string,
  acao: AcaoAuditoria,
  detalhe: DetalheAuditoria = {},
): Promise<AuditoriaDaEscrita> {
  return {
    usuarioId,
    acao,
    detalhe,
    ip: await ipDaRequisicao(),
  };
}
