import { renderToBuffer } from '@react-pdf/renderer';

import { obterRnc } from '@/lib/consulta-rnc';
import { documentoFor004, nomeArquivoFor004 } from '@/lib/for004';
import { adquirirVagaRender, liberarVagaRender } from '@/lib/limite-render';
import { ErroBloqueio, chavePdf, garantirNaoBloqueado, registrarFalha } from '@/lib/rate-limit';
import { lerSessao } from '@/lib/sessao';

import { elementoFor004 } from './documento';

/**
 * Exportação do FOR 004 em PDF (escopo §5.8 e §6) — E9 · T9.2.
 *
 * `GET /rnc/[id]/pdf` → o documento renderizado **no servidor** (§8), para
 * download.
 *
 * ## Por que Route Handler, se `rnc-web.md` proíbe "rota REST paralela"
 *
 * A proibição existe para impedir uma **segunda API de domínio** ao lado das
 * server actions. Não é o caso aqui:
 *
 * - Uma server action devolve valor serializável pelo protocolo RSC e **não
 *   consegue** definir `Content-Type: application/pdf` nem
 *   `Content-Disposition`. Um download binário não é expressável como action.
 * - A rota é `GET`, não muda nada, não recebe corpo e **não devolve dado de
 *   domínio em JSON** — devolve um artefato renderizado do documento que a
 *   pessoa já vê na tela.
 * - Usa a **mesma** autenticação e a **mesma** função de leitura da página.
 *
 * A regra passa a ser: *route handler é permitido para **entregar arquivo**;
 * route handler que devolva **JSON de domínio** continua sendo bug.*
 *
 * ## A armadilha: Route Handler NÃO executa layout
 *
 * A guarda de sessão e de senha temporária de `(app)/layout.tsx` **não vale**
 * aqui, mesmo esta rota morando debaixo do grupo `(app)`. Por isso a
 * autenticação é refeita com `lerSessao()` no próprio handler. Sem isso, um
 * cookie assinado de usuário **inativo** — que o middleware aprova, porque ele
 * só confere assinatura — baixaria o documento.
 *
 * ## Sem guarda de papel e sem guarda de estado, e é deliberado
 *
 * §6 dá a exportação a *"quem enxerga o RNC"*, em *"qualquer"* estado. É a
 * segunda escrita de espinha do sistema sem `exigirPapelNaSessao` (a primeira é
 * `abrirRnc`, §6 "qualquer usuário ativo"), e pelo mesmo motivo: registrar a
 * ausência evita que uma revisão futura a "conserte". Quem separa é a
 * **visibilidade** (§5.2), aplicada no `where` por `obterRnc` — `null` vira
 * **404**, nunca `/acesso-negado`, pela mesma razão do detalhe: "existe, mas
 * você não pode ver" já é informação sobre documento alheio.
 *
 * ## Exportar não audita, e não assina
 *
 * §9 lista as ações auditáveis, **todas de escrita**; exportar é leitura — a
 * mesma decisão de E5. Exportar não fez o enum crescer: `AcaoAuditoria` tem 25
 * membros (18 RNC + 7 RAC), nenhum deles de exportação. E §4 lista três
 * assinaturas (abertura, tratativa e verificação): exportar não é nenhuma
 * delas, então não há `ModalAssinatura`, não há senha. O PDF **exibe** o carimbo
 * já gravado. Não "conserte" as ausências.
 *
 * ## Endurecimento contra DoS (Fase C)
 *
 * O render é caro e um `GET` autenticado é fácil de repetir. Duas defesas, antes
 * do render, na ordem barato→caro:
 *
 * 1. **Throttle por usuário** (`pdf:<id>`, `lib/rate-limit`) — barra a rajada de
 *    exportações do mesmo usuário. Vem ANTES da leitura da RNC: bloqueado, nem
 *    consulta o banco. **Não zera no sucesso** — cada download conta.
 * 2. **Semáforo de concorrência** (`lib/limite-render`) — limita renders
 *    SIMULTÂNEOS; cheio, responde 503 ("tente já") em vez de aceitar a carga e
 *    cair. A vaga é devolvida num `finally` (mantida durante todo o render).
 */

/**
 * `nodejs`, nunca Edge: `@react-pdf/renderer` carrega o Yoga em **WASM** e
 * resolve fontes por `require` dinâmico. É também por isso que ele está em
 * `serverExternalPackages` (ver `next.config.mjs`).
 */
export const runtime = 'nodejs';

export async function GET(
  _requisicao: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  // 1. Autenticar — o layout NÃO roda aqui. 401 e não redirect: é endpoint de
  //    arquivo. Na prática o middleware já barra antes; este ramo cobre o
  //    cookie assinado de usuário inativo, que `lerSessao()` recusa.
  const sessao = await lerSessao();
  if (!sessao) {
    return new Response('Não autenticado.', { status: 401 });
  }

  // 2. Throttle por usuário — ANTES da leitura, para o bloqueado nem tocar o
  //    banco. Bloqueio vira 429, não 500 (é resposta esperada, não erro).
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

  // 3. Autorizar — visibilidade no `where`, pela ÚNICA leitura de RNC do
  //    sistema. E9 não abriu consulta nova ao delegate de RNC do Prisma: a
  //    varredura do reference doc continua devolvendo `lib/consulta-rnc.ts` e
  //    `lib/pendencias.ts`, e este handler é só mais um consumidor do primeiro.
  const rnc = await obterRnc(sessao, id);
  if (!rnc) {
    return new Response('Não encontrado.', { status: 404 });
  }

  // 4. Semáforo de concorrência — o render é caro; cheio, recusa com 503 em vez
  //    de aceitar a carga. A vaga só é devolvida no `finally`, mantida durante
  //    todo o render (`renderToBuffer` conclui antes do retorno).
  if (!adquirirVagaRender()) {
    return new Response('Servidor ocupado. Tente novamente em instantes.', {
      status: 503,
      headers: { 'Retry-After': '2' },
    });
  }

  try {
    // 5. Montar (puro) e renderizar. A ordem importa: um 404 depois da
    //    renderização já teria custado a leitura e o processamento do documento.
    const documento = documentoFor004(rnc);
    const pdf = await renderToBuffer(elementoFor004(documento));

    // A exportação aconteceu: conta na cota de PDF do usuário. O throttle NÃO
    // zera no sucesso (ao contrário do login) — é o que barra a rajada.
    registrarFalha(chavePdf(sessao.id));

    // `new Uint8Array(pdf)` e não o `Buffer` direto: desde o TS 5.7 os typed
    // arrays são genéricos no buffer que os sustenta, e o `BodyInit` do DOM exige
    // `ArrayBufferView<ArrayBuffer>`. A cópia é preferível ao cast: são alguns KB
    // (o FOR 004 não embute imagem nem fonte).
    return new Response(new Uint8Array(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        // `attachment`, não `inline`: a ação de §5.8 é *exportar*. `inline`
        // abriria o visualizador do navegador e a pessoa acharia que não baixou.
        'Content-Disposition': `attachment; filename="${nomeArquivoFor004(rnc.numero)}"`,
        // Documento de acesso restrito por pessoa: um proxy intermediário não
        // pode guardar o PDF de uma RNC e entregá-lo a outra sessão.
        'Cache-Control': 'no-store',
      },
    });
  } finally {
    // Devolve a vaga SEMPRE — inclusive se `renderToBuffer` lançar —, senão o
    // semáforo encolheria a cada erro até travar as exportações de todo mundo.
    liberarVagaRender();
  }
}
