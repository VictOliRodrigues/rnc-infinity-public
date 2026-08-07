import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { defineConfig } from 'vitest/config';

const dirAtual = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  // Mesmo alias do tsconfig.json ("@/*" → raiz de apps/web). Sem isto o Vitest
  // não resolve os imports `@/lib/...` que as server actions usam, e o
  // `vi.mock('@/lib/...')` não casaria com o especificador do módulo real.
  resolve: {
    alias: {
      '@': dirAtual,
    },
  },
  // O `tsconfig.json` declara `jsx: "preserve"` porque quem transforma JSX no
  // Next é o SWC, no build. O Vitest não passa pelo SWC: sem esta linha, o
  // esbuild herdaria o `preserve` do tsconfig e entregaria JSX cru ao Node.
  //
  // Passou a importar desde **E9**: `pdf/route.ts` importa `pdf/documento.tsx`
  // (o FOR 004 em componentes `@react-pdf`), e `test/pdf-route.test.ts` carrega
  // a rota. Continua valendo que **componente React não se testa aqui** — o
  // ambiente é `node`, sem DOM; o que se testa é a espinha da rota, com
  // `renderToBuffer` mockado.
  esbuild: {
    jsx: 'automatic',
  },
  test: {
    // Testes ficam fora de app/ e lib/ (convenção do reference doc rnc-web).
    include: ['test/**/*.test.ts'],
    environment: 'node',
    // Timeout acima do default de 5 s por causa dos testes de PDF
    // (`for004-pdf`, `for005-pdf`): o PRIMEIRO `renderToBuffer` de cada worker
    // paga a inicialização única do Yoga em WASM do `@react-pdf/renderer`, que
    // sozinha pode passar de 5 s sob carga — os renders seguintes, já com o Yoga
    // quente, levam ~0,5 s. Sem esta folga, o primeiro caso de um arquivo de PDF
    // falha por timeout de forma intermitente (o segundo em diante passa), o que
    // é flake de cold-start, não de layout. 20 s ainda barra loop de verdade.
    testTimeout: 20_000,
    hookTimeout: 20_000,
  },
});
