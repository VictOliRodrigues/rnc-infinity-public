'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';

import { criarTratativaSchema, exigeDisposicaoOutro, type Disposicao } from '@rnc/core';

import { registrarTratativa } from '@/app/actions/tratativa';
import { ModalAssinatura } from '@/components/rnc/modal-assinatura';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { DISPOSICOES_SELECIONAVEIS, rotuloDisposicao } from '@/lib/disposicoes-rnc';

/**
 * Formulário da tratativa (escopo §5.6) — E6 · T6.3 e T6.4.
 *
 * Valida com o MESMO schema que a action revalida (`criarTratativaSchema`) e
 * decide se mostra o campo "Outro" com a MESMA função que o schema usa para
 * exigi-lo (`exigeDisposicaoOutro`) — duplicar a condicional produziria campo
 * obrigatório invisível, que é o defeito clássico deste par.
 *
 * Mesmas convenções do formulário de abertura (E4):
 *
 * - **Marcação múltipla em `<input type="checkbox">` nativo** — não há `checkbox`
 *   vendorizado, e as caixas do FOR 004 são exatamente o controle nativo.
 * - **Responsável e setor em somente leitura**: vêm da designação (§5.6), e quem
 *   os altera é o RGQ pela redesignação, não esta tela.
 * - **Valida e só então abre o `ModalAssinatura`** — nada é enviado antes da
 *   assinatura, que é o que confirma a tratativa (§4). O modal é o ponto único de
 *   reconfirmação de senha; esta tela reutiliza, não recria.
 * - **O `max` do campo de data é conveniência de tela**: não impede envio
 *   programático, e por isso o servidor revalida a mesma regra.
 *
 * Sucesso navega para o detalhe: a seção 2 passa a aparecer preenchida e
 * assinada, e a RNC entra na fila de verificação do RGQ.
 */
export function FormTratativa({
  rncId,
  responsavel,
  setor,
  hojeIso,
}: {
  rncId: string;
  responsavel: string;
  setor: string;
  hojeIso: string;
}) {
  const router = useRouter();

  const [disposicoes, setDisposicoes] = useState<Disposicao[]>([]);
  const [disposicaoOutro, setDisposicaoOutro] = useState('');
  const [descricaoDisposicao, setDescricaoDisposicao] = useState('');
  const [dataResolucao, setDataResolucao] = useState(hojeIso);
  const [erro, setErro] = useState<string | null>(null);
  const [modalAberto, setModalAberto] = useState(false);

  const exigeOutro = exigeDisposicaoOutro(disposicoes);

  function alternarDisposicao(disposicao: Disposicao, marcada: boolean): void {
    setDisposicoes((atuais) =>
      marcada ? [...atuais, disposicao] : atuais.filter((item) => item !== disposicao),
    );
  }

  /** Entrada como o schema a espera (sem a senha, que só o modal coleta). */
  function montarEntrada() {
    return {
      disposicoes,
      // O valor digitado continua no estado quando o campo some da tela; quem
      // descarta é o schema, para não gravar resíduo de campo escondido.
      disposicaoOutro: disposicaoOutro === '' ? undefined : disposicaoOutro,
      descricaoDisposicao,
      dataResolucao,
    };
  }

  /** Valida e ABRE O MODAL — nada é enviado ainda. */
  function aoEnviar(evento: FormEvent<HTMLFormElement>): void {
    evento.preventDefault();
    setErro(null);

    const analise = criarTratativaSchema(hojeIso).safeParse(montarEntrada());
    if (!analise.success) {
      setErro(analise.error.issues[0]?.message ?? 'Verifique os campos.');
      return;
    }

    setModalAberto(true);
  }

  /**
   * Confirmação do modal.
   *
   * **Lança** quando a action recusa: é o contrato do `ModalAssinatura`, que
   * mostra a mensagem dentro dele. A action devolve a mensagem como dado (e não
   * lança) porque o Next redige erros de server action em produção — quem
   * transforma dado em exceção é este ponto, já no cliente.
   */
  async function aoConfirmarAssinatura(senha: string): Promise<void> {
    const resultado = await registrarTratativa({
      rncId,
      ...montarEntrada(),
      senha,
    });

    if (!resultado.ok) {
      throw new Error(resultado.mensagem);
    }

    router.push(`/rnc/${rncId}`);
    router.refresh();
  }

  return (
    <>
      <form onSubmit={aoEnviar} noValidate>
        <Card>
          <CardHeader>
            <CardTitle>Tratativa</CardTitle>
            <CardDescription>
              Responsável e setor vêm da designação. Campos marcados com{' '}
              <span aria-hidden="true">*</span> são obrigatórios.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1">
                <p className="text-muted-foreground text-xs font-medium">Responsável</p>
                <p className="text-sm">{responsavel}</p>
              </div>
              <div className="space-y-1">
                <p className="text-muted-foreground text-xs font-medium">Setor</p>
                <p className="text-sm">{setor}</p>
              </div>
            </div>

            <fieldset className="space-y-3">
              <legend className="text-sm font-medium">
                Disposição <span aria-hidden="true">*</span>
              </legend>
              <p className="text-muted-foreground text-xs">
                Marque quantas se aplicarem.
              </p>

              <div className="grid gap-2 sm:grid-cols-2">
                {DISPOSICOES_SELECIONAVEIS.map((disposicao) => (
                  <label
                    key={disposicao}
                    className="hover:bg-accent flex cursor-pointer items-center gap-2 rounded-md border p-3 text-sm"
                  >
                    <input
                      type="checkbox"
                      className="accent-primary size-4"
                      checked={disposicoes.includes(disposicao)}
                      onChange={(evento) =>
                        alternarDisposicao(disposicao, evento.target.checked)
                      }
                    />
                    {rotuloDisposicao(disposicao)}
                  </label>
                ))}
              </div>
            </fieldset>

            {/*
              Condicional de §5.6: aparece E vira obrigatório quando "Outro" está
              marcado. A decisão é da mesma função que o schema consulta.
            */}
            {exigeOutro && (
              <div className="space-y-2">
                <Label htmlFor="disposicaoOutro">
                  Qual outra disposição <span aria-hidden="true">*</span>
                </Label>
                <Input
                  id="disposicaoOutro"
                  value={disposicaoOutro}
                  onChange={(evento) => setDisposicaoOutro(evento.target.value)}
                  required
                />
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="descricaoDisposicao">
                Descrição detalhada da disposição <span aria-hidden="true">*</span>
              </Label>
              <Textarea
                id="descricaoDisposicao"
                value={descricaoDisposicao}
                onChange={(evento) => setDescricaoDisposicao(evento.target.value)}
                rows={6}
                placeholder="O que foi feito, por quem e com que resultado."
                required
              />
            </div>

            <div className="space-y-2 sm:max-w-xs">
              <Label htmlFor="dataResolucao">
                Data da resolução <span aria-hidden="true">*</span>
              </Label>
              <Input
                id="dataResolucao"
                type="date"
                value={dataResolucao}
                max={hojeIso}
                onChange={(evento) => setDataResolucao(evento.target.value)}
                required
              />
              <p className="text-muted-foreground text-xs">
                Não pode ser futura — você assina que a disposição já foi executada.
              </p>
            </div>

            {erro !== null && (
              <p role="alert" className="text-destructive text-sm">
                {erro}
              </p>
            )}

            <div className="flex justify-end">
              <Button type="submit">Assinar e enviar tratativa</Button>
            </div>
          </CardContent>
        </Card>
      </form>

      <ModalAssinatura
        aberto={modalAberto}
        onAbertoChange={setModalAberto}
        descricao="Confirme sua senha para assinar a tratativa. A RNC segue para a verificação de eficácia."
        rotuloConfirmar="Assinar e enviar"
        onConfirmar={aoConfirmarAssinatura}
      />
    </>
  );
}
