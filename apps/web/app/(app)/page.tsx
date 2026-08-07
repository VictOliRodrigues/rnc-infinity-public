import { redirect } from 'next/navigation';

/**
 * Raiz da área autenticada — redireciona para a lista de RNC.
 *
 * §5.2 define a **lista como a tela inicial** do sistema. Ela mora em `/rnc`
 * porque é lá que o detalhe (`/rnc/[id]`), a abertura (`/rnc/abertura`) e as
 * telas de E6/E7 se organizam — e porque `revalidatePath('/rnc')`, que a action
 * de abertura já chamava desde E4, precisa apontar para uma rota real.
 *
 * Redirecionar em vez de renderizar a lista aqui é deliberado: **uma só
 * implementação**. Duplicar a tela nas duas rotas garantiria que uma delas
 * ficasse para trás na primeira mudança de filtro ou de coluna.
 *
 * O card de boas-vindas que ocupava este arquivo saiu: ele existia enquanto não
 * havia para onde ir depois do login.
 */
export default function HomePage() {
  redirect('/rnc');
}
