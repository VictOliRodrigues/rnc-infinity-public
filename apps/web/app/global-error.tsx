'use client';

/**
 * Fronteira de erro global (endurecimento T10.5 · Fase E-4).
 *
 * `global-error.tsx` **substitui o layout raiz inteiro** quando um erro não
 * tratado escapa — por isso precisa dos próprios `<html>`/`<body>`, e por isso
 * o CSS do layout (Tailwind via `globals.css`) NÃO está disponível: os estilos
 * aqui são inline, para a tela renderizar legível mesmo sem folha de estilo.
 *
 * É Client Component (contrato do App Router para error boundaries) e mostra uma
 * mensagem **genérica**: nunca `error.message` nem `error.digest` na tela, para
 * não vazar stack ou detalhe interno numa app exposta publicamente. Por isso a
 * prop `error` é declarada no tipo mas **não** desestruturada nem exibida. O
 * `reset()` tenta re-renderizar o segmento; o link para o início é a saída
 * garantida.
 */
export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="pt-BR">
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
          background: '#f8f9fa',
          color: '#1f2937',
          padding: '1.5rem',
        }}
      >
        <main
          style={{
            width: '100%',
            maxWidth: '28rem',
            background: '#ffffff',
            border: '1px solid #e5e7eb',
            borderRadius: '0.75rem',
            padding: '2rem',
            boxShadow: '0 1px 3px rgba(0,0,0,0.08)',
          }}
        >
          <h1 style={{ fontSize: '1.25rem', fontWeight: 600, margin: '0 0 0.5rem' }}>
            Algo deu errado
          </h1>
          <p
            style={{
              fontSize: '0.875rem',
              lineHeight: 1.6,
              color: '#4b5563',
              margin: '0 0 1.5rem',
            }}
          >
            Ocorreu um erro inesperado ao carregar esta página. Tente novamente;
            se o problema continuar, fale com a Gestão da Qualidade.
          </p>
          <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => reset()}
              style={{
                flex: '1 1 auto',
                cursor: 'pointer',
                border: 'none',
                borderRadius: '0.5rem',
                padding: '0.625rem 1rem',
                fontSize: '0.875rem',
                fontWeight: 500,
                background: '#111827',
                color: '#ffffff',
              }}
            >
              Tentar novamente
            </button>
            <a
              href="/"
              style={{
                flex: '1 1 auto',
                textAlign: 'center',
                textDecoration: 'none',
                borderRadius: '0.5rem',
                padding: '0.625rem 1rem',
                fontSize: '0.875rem',
                fontWeight: 500,
                border: '1px solid #d1d5db',
                color: '#111827',
              }}
            >
              Voltar ao início
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}
