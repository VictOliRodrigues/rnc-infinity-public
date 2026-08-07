'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';

import { AcaoRnc } from '@rnc/core';

import { designarResponsavel } from '@/app/actions/tratativa';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { CandidatoDesignacao, SetorDesignacao } from '@/lib/designacao';
import { rotaAcao, rotuloAcao } from '@/lib/detalhe-rnc';

import { ModalCancelamento } from './cancelamento';

/**
 * Painel de ações do detalhe (escopo §5.5, §5.8) — E6 · T6.1 e T6.2.
 *
 * Substitui os botões desabilitados de E5. `acoesDisponiveis` (Server Component,
 * `page.tsx`) já decide **quais** botões cada perfil vê em cada estado; este
 * componente decide o que cada um **faz**:
 *
 * - `TRATAR`, `VERIFICAR` e `CORRIGIR` viram **links** para as telas de ação
 *   (`rotaAcao`);
 * - `DESIGNAR`/`REDESIGNAR` abrem o **modal de designação**, que mora aqui porque
 *   é o único consumidor — §5.5 o chama de "modal simples" e ele **não pede
 *   assinatura** (§4 reserva a assinatura para abertura, tratativa e verificação);
 * - `CANCELAR` abre o `ModalCancelamento` (E7 · T7.3), que também não pede
 *   assinatura: o que o protege é a justificativa obrigatória (§6).
 *
 * **E7 fechou o painel** — não há botão desabilitado: toda ação da matriz §6 faz
 * alguma coisa. Um botão que só existe para ficar cinza convida a pergunta "por
 * que não posso?" quando a resposta é "ainda não foi construído".
 *
 * **E8 tornou `passo` anulável.** A RNC encerrada não tem próximo passo
 * (`proximoPasso` devolve `null`) e mesmo assim tem `CORRIGIR` para o RGQ — §6 é
 * literal em que o estado exigido para editar após assinatura é *qualquer*. Com
 * `passo: string` obrigatório, o painel inteiro sumiria justamente onde a
 * correção é o único caminho de escrita que sobra.
 *
 * `'use client'` por causa do estado do modal e do `router.refresh()` pós-envio.
 * A autorização real é do servidor: a action `designarResponsavel` revalida papel
 * e estado — esconder o botão nunca é a guarda.
 */

/** Só uma ação de designação existe por estado (`ABERTA` ou `EM_TRATATIVA`). */
function acaoDeDesignacao(acoes: readonly AcaoRnc[]): AcaoRnc | null {
  if (acoes.includes(AcaoRnc.DESIGNAR)) return AcaoRnc.DESIGNAR;
  if (acoes.includes(AcaoRnc.REDESIGNAR)) return AcaoRnc.REDESIGNAR;
  return null;
}

export function PainelAcoes({
  rncId,
  acoes,
  passo,
  candidatos,
  setores,
  responsavelAtual,
}: {
  rncId: string;
  acoes: readonly AcaoRnc[];
  /** `null` na RNC encerrada, que não tem próximo passo — ver nota do módulo. */
  passo: string | null;
  candidatos: readonly CandidatoDesignacao[];
  setores: readonly SetorDesignacao[];
  /** Responsável vigente — só para contexto na redesignação. */
  responsavelAtual: { nome: string } | null;
}) {
  const router = useRouter();
  const acaoDesignar = acaoDeDesignacao(acoes);

  const [dialogoAberto, setDialogoAberto] = useState(false);
  const [responsavelId, setResponsavelId] = useState('');
  const [responsavelSetorId, setResponsavelSetorId] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  /**
   * Escolher a pessoa **preenche** o setor a partir do cadastro dela (§5.5),
   * mas só quando esse setor ainda está ativo — senão o `Select` de setor não
   * teria o item para representar o valor. O campo continua editável.
   */
  function aoEscolherPessoa(id: string): void {
    setResponsavelId(id);
    const pessoa = candidatos.find((candidato) => candidato.id === id);
    if (pessoa && setores.some((setor) => setor.id === pessoa.setorId)) {
      setResponsavelSetorId(pessoa.setorId);
    }
  }

  function abrirDialogo(): void {
    setResponsavelId('');
    setResponsavelSetorId('');
    setErro(null);
    setDialogoAberto(true);
  }

  async function aoSubmeter(evento: FormEvent<HTMLFormElement>): Promise<void> {
    evento.preventDefault();
    setErro(null);
    setEnviando(true);

    try {
      const resultado = await designarResponsavel({
        rncId,
        responsavelId,
        responsavelSetorId,
      });

      if (!resultado.ok) {
        setErro(resultado.mensagem);
        return;
      }

      setDialogoAberto(false);
      // A lista, o sino de pendências e as seções do detalhe mudam — o
      // `revalidatePath` da action limpa o cache do servidor; o refresh recarrega
      // esta rota com o dado novo.
      router.refresh();
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="bg-muted/40 space-y-3 rounded-lg border p-4">
      {passo !== null && <p className="text-sm">{passo}</p>}

      {acoes.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {acoes.map((acao) => {
            if (acao === AcaoRnc.CANCELAR) {
              return (
                <ModalCancelamento key={acao} rncId={rncId} rotulo={rotuloAcao(acao)} />
              );
            }

            if (acao === AcaoRnc.DESIGNAR || acao === AcaoRnc.REDESIGNAR) {
              return (
                <Button key={acao} size="sm" onClick={abrirDialogo}>
                  {rotuloAcao(acao)}
                </Button>
              );
            }

            // `TRATAR`, `VERIFICAR` e `CORRIGIR` — as três telas de ação. O
            // destino sai de `rotaAcao`, ponto único da decisão; `null` não
            // deveria acontecer para estas três, e o guarda evita renderizar um
            // link sem href.
            const destino = rotaAcao(acao, rncId);
            return (
              destino !== null && (
                <Button key={acao} asChild size="sm">
                  <Link href={destino}>{rotuloAcao(acao)}</Link>
                </Button>
              )
            );
          })}
        </div>
      )}

      {acaoDesignar !== null && (
        <Dialog open={dialogoAberto} onOpenChange={setDialogoAberto}>
          <DialogContent>
            <form onSubmit={aoSubmeter} noValidate>
              <DialogHeader>
                <DialogTitle>{rotuloAcao(acaoDesignar)}</DialogTitle>
                <DialogDescription>
                  Selecione a pessoa responsável. O setor vem do cadastro dela e
                  pode ser ajustado.
                  {responsavelAtual !== null && (
                    <> Responsável atual: {responsavelAtual.nome}.</>
                  )}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4 py-4">
                <div className="space-y-2">
                  <Label htmlFor="responsavel">
                    Pessoa responsável <span aria-hidden="true">*</span>
                  </Label>
                  <Select
                    value={responsavelId}
                    onValueChange={aoEscolherPessoa}
                    disabled={enviando}
                  >
                    <SelectTrigger id="responsavel" className="w-full">
                      <SelectValue placeholder="Selecione a pessoa" />
                    </SelectTrigger>
                    <SelectContent>
                      {candidatos.map((candidato) => (
                        <SelectItem key={candidato.id} value={candidato.id}>
                          {candidato.nome}
                          {candidato.setor !== null && ` · ${candidato.setor.nome}`}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="responsavel-setor">
                    Setor <span aria-hidden="true">*</span>
                  </Label>
                  <Select
                    value={responsavelSetorId}
                    onValueChange={setResponsavelSetorId}
                    disabled={enviando}
                  >
                    <SelectTrigger id="responsavel-setor" className="w-full">
                      <SelectValue placeholder="Selecione o setor" />
                    </SelectTrigger>
                    <SelectContent>
                      {setores.map((setor) => (
                        <SelectItem key={setor.id} value={setor.id}>
                          {setor.nome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {erro !== null && (
                  <p role="alert" className="text-destructive text-sm">
                    {erro}
                  </p>
                )}
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setDialogoAberto(false)}
                  disabled={enviando}
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  disabled={enviando || responsavelId === '' || responsavelSetorId === ''}
                >
                  {enviando ? 'Salvando…' : rotuloAcao(acaoDesignar)}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
