/**
 * Schemas Zod dos cadastros administrativos (E3) — validação COMPARTILHADA
 * cliente/servidor.
 *
 * Escopo §8: "mesmos schemas no cliente e no servidor". O formulário valida
 * antes de enviar e a server action revalida o mesmo objeto; se os dois lados
 * divergissem, a validação do cliente viraria decoração.
 *
 * Dois pontos que condicionam o resto:
 *
 * - **O `username` usa a MESMA normalização do `loginSchema`**
 *   (`trim().toLowerCase()`). Divergir aqui criaria uma conta que a tela de
 *   login nunca encontraria: o cadastro gravaria `JSilva` e o login procuraria
 *   `jsilva`. O `regex` adicional existe porque, ao contrário do login (que só
 *   consulta), aqui o valor está sendo **criado** — e é a hora de recusar
 *   espaço no meio e caractere que ninguém consegue ditar.
 * - **`usuarioEditarSchema` não aceita `username`** (decisão 2 do plano). Ele
 *   aparece no carimbo de assinatura (§4), que é derivado na renderização e não
 *   gravado — renomear um usuário reescreveria retroativamente a identificação
 *   de assinaturas já dadas. Na tela de edição o campo é somente leitura, e o
 *   contrato garante isso mesmo contra chamada direta da action.
 *
 * O **path** de cada erro importa: é ele que põe a mensagem embaixo do campo
 * certo no formulário.
 */

import { z } from 'zod';

import { Papel } from '../enums';

/** Limite de nome de setor — folgado para nome real, curto o bastante para caber na tabela. */
const MAX_NOME_SETOR = 100;
/** Limite de nome de pessoa. */
const MAX_NOME_USUARIO = 150;
/** Mínimo do identificador de acesso. */
const MIN_USERNAME = 3;
const MAX_USERNAME = 50;

/**
 * Nome de setor.
 *
 * A ordem importa: o `min` roda DEPOIS do `trim`, então uma entrada só de
 * espaços é recusada em vez de virar um setor de nome vazio no banco.
 */
const nomeSetor = z
  .string()
  .trim()
  .min(1, 'Informe o nome do setor.')
  .max(MAX_NOME_SETOR, `O nome do setor deve ter no máximo ${MAX_NOME_SETOR} caracteres.`);

/** Identificador de linha. Nunca vem do usuário digitando — vem da própria tela. */
const id = z.string().min(1, 'Registro não identificado.');

/**
 * Identificador de acesso.
 *
 * `trim().toLowerCase()` primeiro (mesma normalização do `loginSchema`), depois
 * tamanho, depois formato — assim `'  JSilva  '` vira `'jsilva'` e é aceito,
 * enquanto `'j silva'` e `'josé@rnc'` são recusados com erro no campo certo.
 */
const username = z
  .string()
  .trim()
  .toLowerCase()
  .min(MIN_USERNAME, `O usuário deve ter ao menos ${MIN_USERNAME} caracteres.`)
  .max(MAX_USERNAME, `O usuário deve ter no máximo ${MAX_USERNAME} caracteres.`)
  .regex(
    /^[a-z0-9._-]+$/,
    'O usuário aceita apenas letras sem acento, números, ponto, hífen e sublinhado.',
  );

/** Nome completo da pessoa (escopo §5.9). */
const nomeUsuario = z
  .string()
  .trim()
  .min(1, 'Informe o nome completo.')
  .max(MAX_NOME_USUARIO, `O nome deve ter no máximo ${MAX_NOME_USUARIO} caracteres.`);

/** Setor do usuário — obrigatório: no schema.prisma todo `Usuario` tem `setorId`. */
const setorId = z.string().min(1, 'Selecione o setor.');

/**
 * Perfil (escopo §2 — três, nem a mais nem a menos).
 *
 * `nativeEnum` recusa valor fora do enum: aceitar um `'ADMIN'` qualquer gravaria
 * um papel que nenhuma guarda de permissão sabe avaliar.
 */
const papel = z.nativeEnum(Papel, {
  errorMap: () => ({ message: 'Selecione um perfil válido.' }),
});

/** Criação de setor (§5.10). */
export const setorSchema = z.object({ nome: nomeSetor });
export type EntradaSetor = z.infer<typeof setorSchema>;

/** Renomeação de setor (§5.10). */
export const renomearSetorSchema = z.object({ id, nome: nomeSetor });
export type EntradaRenomearSetor = z.infer<typeof renomearSetorSchema>;

/**
 * Ativação/inativação de setor (§5.10).
 *
 * `confirmado` é **opcional e sem default**: a ausência é o que distingue
 * "avisar" de "gravar". Um `.default(true)` aqui apagaria a regra inteira.
 */
export const situacaoSetorSchema = z.object({
  id,
  ativo: z.boolean(),
  confirmado: z.boolean().optional(),
});
export type EntradaSituacaoSetor = z.infer<typeof situacaoSetorSchema>;

/** Criação de usuário (§5.9). A senha não entra: quem a gera é o servidor. */
export const usuarioCriarSchema = z.object({
  username,
  nome: nomeUsuario,
  setorId,
  papel,
});
export type EntradaUsuarioCriar = z.infer<typeof usuarioCriarSchema>;

/**
 * Edição de usuário (§5.9) — **sem `username`**.
 *
 * `z.object` descarta chave desconhecida (comportamento `strip`), então um
 * `username` enviado por chamada direta não sobrevive à análise e nunca chega
 * ao `data` do Prisma. Ver a nota do módulo sobre o carimbo de assinatura.
 */
export const usuarioEditarSchema = z.object({
  id,
  nome: nomeUsuario,
  setorId,
  papel,
  ativo: z.boolean(),
});
export type EntradaUsuarioEditar = z.infer<typeof usuarioEditarSchema>;

/** Alvo de uma ação que só precisa saber em quem mexer (reset de senha). */
export const alvoUsuarioSchema = z.object({ id });
export type EntradaAlvoUsuario = z.infer<typeof alvoUsuarioSchema>;

/** Situação de usuário (inativar/reativar) — §5.9. */
export const situacaoUsuarioSchema = z.object({ id, ativo: z.boolean() });
export type EntradaSituacaoUsuario = z.infer<typeof situacaoUsuarioSchema>;
