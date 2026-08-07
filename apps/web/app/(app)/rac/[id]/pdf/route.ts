import { renderToBuffer } from '@react-pdf/renderer';

import { obterRac } from '@/lib/consulta-rac';
import { documentoFor005, nomeArquivoFor005 } from '@/lib/for005';
import { adquirirVagaRender, liberarVagaRender } from '@/lib/limite-render';
import { ErroBloqueio, chavePdf, garantirNaoBloqueado, registrarFalha } from '@/lib/rate-limit';
import { lerSessao } from '@/lib/sessao';

import { elementoFor005 } from './documento-for005';

/**
 * Exportação do FOR 005 em PDF (§7.5 do módulo) — E12 · T12.4.
 *
 * `GET /rac/[id]/pdf` → o documento renderizado **no servidor**, para download.
 * Espelha o handler do FOR 004 (E9), e a mesma exceção vale: route handler é
 * permitido para **entregar arquivo** (um download binário não é expressável como
 * server action); route handler que devolva **JSON de domínio** continua sendo bug.
 *
 * ## Route Handler NÃO executa layout
 *
 * A guarda de `(app)/layout.tsx` não vale aqui. A autenticação é refeita com
 * `lerSessao()` no próprio handler (sem sessão → 401, não redirect: é endpoint de
 * arquivo). Sem isso, um cookie assinado de usuário **inativo** — que o middleware
 * aprova — baixaria o documento.
 *
 * ## Sem guarda de papel e sem guarda de estado, e é deliberado
 *
 * §7.5 dá a exportação a quem enxerga o RAC, em qualquer estado. Quem separa é a
 * **visibilidade**: `obterRac(sessao, id)` → `null` vira **404**, nunca
 * `/acesso-negado`. **RAC parcialmente preenchido também exporta.**
 *
 * ## Exportar não audita e não assina
 *
 * §9 lista ações de escrita; exportar é leitura. O PDF **exibe** o carimbo já
 * gravado.
 *
 * ## Endurecimento contra DoS (Fase C) — espelha o FOR 004
 *
 * Throttle por usuário (`pdf:<id>`) antes da leitura (bloqueado vira 429, sem
 * tocar o banco; não zera no sucesso) e semáforo de concorrência de render
 * (cheio → 503), com a vaga devolvida num `finally`.
 */

/**
 * `nodejs`, nunca Edge: `@react-pdf/renderer` carrega o Yoga em WASM e resolve
 * fontes por `require` dinâmico (por isso está em `serverExternalPackages`).
 */
export const runtime = 'nodejs';

export async function GET(
  _requisicao: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  // 1. Autenticar — o layout NÃO roda aqui. 401, não redirect.
  const sessao = await lerSessao();
  if (!sessao) {
    return new Response('Não autenticado.', { status: 401 });
  }

  // 2. Throttle por usuário — ANTES da leitura; bloqueado vira 429.
  try {
    garantirNaoBloqueado(chavePdf(sessao.id));
  } catch (erro) {
    if (erro instanceof ErroBloqueio) {
      return new Response(erro.message, {
        status: 429,
        headers: {
          'Retry-After': String(
            Math.max(0, Math.ceil((erro.liberaEm.getTime() - Date.now()) / 1000)),
          ),
        },
      });
    }
    throw erro;
  }

  const { id } = await params;

  // 3. Autorizar — visibilidade no `where`, pela leitura de RAC do sistema.
  const rac = await obterRac(sessao, id);
  if (!rac) {
    return new Response('Não encontrado.', { status: 404 });
  }

  // 4. Semáforo de concorrência — cheio, recusa com 503 em vez de aceitar a carga.
  if (!adquirirVagaRender()) {
    return new Response('Servidor ocupado. Tente novamente em instantes.', {
      status: 503,
      headers: { 'Retry-After': '2' },
    });
  }

  try {
    // 5. Montar (puro) e renderizar. A ordem importa: um 404 depois da
    //    renderização já teria custado a leitura e o processamento do documento.
    const documento = documentoFor005(rac);
    const pdf = await renderToBuffer(elementoFor005(documento));

    // A exportação aconteceu: conta na cota de PDF do usuário (não zera no sucesso).
    registrarFalha(chavePdf(sessao.id));

    // `new Uint8Array(pdf)`: o `BodyInit` do DOM exige `ArrayBufferView<ArrayBuffer>`
    // e o `Buffer` que `renderToBuffer` devolve é genérico no buffer — a cópia é
    // preferível ao cast (são alguns KB).
    return new Response(new Uint8Array(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        // `attachment`, não `inline`: a ação é *exportar*.
        'Content-Disposition': `attachment; filename="${nomeArquivoFor005(rac.numero)}"`,
        // Documento de acesso restrito por pessoa: um proxy não pode guardar o
        // PDF de um RAC e entregá-lo a outra sessão.
        'Cache-Control': 'no-store',
      },
    });
  } finally {
    // Devolve a vaga SEMPRE — inclusive se `renderToBuffer` lançar.
    liberarVagaRender();
  }
}
