'use client';

import { useState, type FormEvent } from 'react';

import {
  criarAberturaSchema,
  exigeTerceiroEnvolvido,
  type TipoNaoConformidade,
} from '@rnc/core';

import { abrirRnc } from '@/app/actions/rnc';
import { ModalAssinatura } from '@/components/rnc/modal-assinatura';
import { TIPOS_SELECIONAVEIS, rotuloTipo } from '@/lib/tipos-rnc';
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

/**
 * Formulário de abertura de RNC (escopo §5.4) — E4 · T4.2.
 *
 * Valida com o MESMO schema que a action revalida (`criarAberturaSchema`), e
 * decide se mostra o campo de cliente/fornecedor com a MESMA função que o
 * schema usa para exigi-lo (`exigeTerceiroEnvolvido`) — duplicar a condicional
 * produziria campo obrigatório invisível.
 *
 * **Marcação múltipla usa `<input type="checkbox">` nativo.** Não há `checkbox`
 * em `components/ui/`, e acrescentá-lo traria `@radix-ui/react-checkbox` como
 * dependência nova; as caixas do FOR 004 são exatamente o controle nativo. O
 * formulário de usuário (E3) já registrou esse precedente com o `Select`.
 *
 * **O sucesso substitui o formulário por um painel de confirmação**, destacando
 * o **número gerado** — o dado que o emitente precisa anotar. Desde E5 a RNC
 * também aparece na lista (`/rnc`), que o `revalidatePath('/rnc')` da action já
 * atualiza.
 *
 * **Os rótulos de tipo vêm de `lib/tipos-rnc.ts`** desde E5, e não mais de um
 * mapa local: a lista e o filtro precisam exatamente dos mesmos textos, e um
 * mapa preso dentro deste Client Component não podia ser reutilizado por um
 * Server Component.
 */

/** Campo automático em somente leitura (§5.4: "gerado pelo sistema"). */
function CampoAutomatico({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div className="space-y-1">
      <p className="text-muted-foreground text-xs font-medium">{rotulo}</p>
      <p className="text-sm">{valor}</p>
    </div>
  );
}

export function FormAbertura({
  emitente,
  setor,
  hojeIso,
}: {
  emitente: string;
  setor: string;
  hojeIso: string;
}) {
  const [dataOcorrido, setDataOcorrido] = useState(hojeIso);
  const [tipos, setTipos] = useState<TipoNaoConformidade[]>([]);
  const [terceiroEnvolvido, setTerceiroEnvolvido] = useState('');
  const [descricao, setDescricao] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [modalAberto, setModalAberto] = useState(false);
  const [numeroGerado, setNumeroGerado] = useState<string | null>(null);

  const exigeTerceiro = exigeTerceiroEnvolvido(tipos);

  function alternarTipo(tipo: TipoNaoConformidade, marcado: boolean): void {
    setTipos((atuais) =>
      marcado ? [...atuais, tipo] : atuais.filter((item) => item !== tipo),
    );
  }

  /** Entrada como o schema a espera (sem a senha, que só o modal coleta). */
  function montarEntrada() {
    return {
      dataOcorrido,
      tipos,
      // O valor digitado continua no estado quando o campo some da tela; quem
      // descarta é o schema, para não gravar resíduo de campo escondido.
      terceiroEnvolvido: terceiroEnvolvido === '' ? undefined : terceiroEnvolvido,
      descricao,
    };
  }

  /**
   * Envio do formulário: valida e ABRE O MODAL. Nada é enviado ainda — a
   * assinatura (§4) é o último passo, e é ela que confirma a abertura.
   */
  function aoEnviar(evento: FormEvent<HTMLFormElement>): void {
    evento.preventDefault();
    setErro(null);

    const analise = criarAberturaSchema(hojeIso).safeParse(montarEntrada());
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
   * mostra a mensagem do erro dentro dele. A action devolve a mensagem como
   * dado (e não lança) porque o Next redige erros de server action em produção —
   * quem transforma dado em exceção é este ponto, já no cliente.
   */
  async function aoConfirmarAssinatura(senha: string): Promise<void> {
    const resultado = await abrirRnc({ ...montarEntrada(), senha });

    if (!resultado.ok) {
      throw new Error(resultado.mensagem);
    }

    setNumeroGerado(resultado.numero);
  }

  function abrirOutra(): void {
    setDataOcorrido(hojeIso);
    setTipos([]);
    setTerceiroEnvolvido('');
    setDescricao('');
    setErro(null);
    setNumeroGerado(null);
  }

  if (numeroGerado !== null) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>RNC aberta</CardTitle>
          <CardDescription>
            O registro foi criado e assinado eletronicamente. Anote o número —
            ele identifica esta RNC no sistema da qualidade.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            <p className="text-muted-foreground text-xs font-medium">RNC Nº</p>
            <p className="text-2xl font-semibold tabular-nums">{numeroGerado}</p>
          </div>
          <p className="text-muted-foreground text-sm">
            A RNC entrou na fila da Gestão da Qualidade para designação do
            responsável.
          </p>
          <Button type="button" onClick={abrirOutra}>
            Abrir outra RNC
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <>
      <form onSubmit={aoEnviar} noValidate>
        <Card>
          <CardHeader>
            <CardTitle>Identificação</CardTitle>
            <CardDescription>
              Preenchida pelo sistema — você não edita estes campos.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            {/*
              Número e data de abertura são gerados NO ENVIO (a numeração é
              transacional, §7). Mostrar um valor provisório aqui seria mentira:
              ele mudaria — ou colidiria — no momento da gravação.
            */}
            <CampoAutomatico rotulo="RNC Nº" valor="Gerado no envio" />
            <CampoAutomatico rotulo="Data de abertura" valor="Gerada no envio" />
            <CampoAutomatico rotulo="Emitente" valor={emitente} />
            <CampoAutomatico rotulo="Setor" valor={setor} />
          </CardContent>
        </Card>

        <Card className="mt-4">
          <CardHeader>
            <CardTitle>Não conformidade</CardTitle>
            <CardDescription>
              Campos marcados com <span aria-hidden="true">*</span> são
              obrigatórios.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="space-y-2 sm:max-w-xs">
              <Label htmlFor="dataOcorrido">
                Data do ocorrido <span aria-hidden="true">*</span>
              </Label>
              <Input
                id="dataOcorrido"
                type="date"
                value={dataOcorrido}
                // O `max` é conveniência de tela: ele não impede envio
                // programático, e por isso o servidor revalida a mesma regra.
                max={hojeIso}
                onChange={(evento) => setDataOcorrido(evento.target.value)}
                required
              />
              <p className="text-muted-foreground text-xs">
                Não pode ser futura.
              </p>
            </div>

            <fieldset className="space-y-3">
              <legend className="text-sm font-medium">
                Não conformidade identificada <span aria-hidden="true">*</span>
              </legend>
              <p className="text-muted-foreground text-xs">
                Marque quantas se aplicarem.
              </p>

              <div className="grid gap-2 sm:grid-cols-2">
                {TIPOS_SELECIONAVEIS.map((tipo) => (
                  <label
                    key={tipo}
                    className="hover:bg-accent flex cursor-pointer items-center gap-2 rounded-md border p-3 text-sm"
                  >
                    <input
                      type="checkbox"
                      className="accent-primary size-4"
                      checked={tipos.includes(tipo)}
                      onChange={(evento) => alternarTipo(tipo, evento.target.checked)}
                    />
                    {rotuloTipo(tipo)}
                  </label>
                ))}
              </div>
            </fieldset>

            {/*
              Condicional do escopo §5.4: aparece E vira obrigatório com
              "Provedores Externos" ou "Reclamação de Clientes". A decisão é da
              mesma função que o schema consulta.
            */}
            {exigeTerceiro && (
              <div className="space-y-2">
                <Label htmlFor="terceiroEnvolvido">
                  Cliente / fornecedor envolvido{' '}
                  <span aria-hidden="true">*</span>
                </Label>
                <Input
                  id="terceiroEnvolvido"
                  value={terceiroEnvolvido}
                  onChange={(evento) => setTerceiroEnvolvido(evento.target.value)}
                  required
                />
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="descricao">
                Descrição detalhada <span aria-hidden="true">*</span>
              </Label>
              <Textarea
                id="descricao"
                value={descricao}
                onChange={(evento) => setDescricao(evento.target.value)}
                rows={6}
                placeholder="O que aconteceu, onde, e o que foi identificado."
                required
              />
            </div>

            {erro !== null && (
              <p role="alert" className="text-destructive text-sm">
                {erro}
              </p>
            )}

            <div className="flex justify-end">
              <Button type="submit">Assinar e abrir RNC</Button>
            </div>
          </CardContent>
        </Card>
      </form>

      <ModalAssinatura
        aberto={modalAberto}
        onAbertoChange={setModalAberto}
        descricao="Confirme sua senha para assinar a abertura. O número da RNC é gerado neste momento."
        rotuloConfirmar="Assinar e abrir"
        onConfirmar={aoConfirmarAssinatura}
      />
    </>
  );
}
