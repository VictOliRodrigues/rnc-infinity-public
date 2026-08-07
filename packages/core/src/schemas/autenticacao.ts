/**
 * Schemas Zod de autenticação — validação COMPARTILHADA cliente/servidor.
 *
 * Escopo §8: "Zod — mesmos schemas no cliente e no servidor". O formulário
 * valida antes de enviar e a server action revalida o mesmo objeto. Se os dois
 * lados divergissem, a validação do cliente viraria decoração; por isso os
 * schemas moram aqui e são importados pelas duas pontas, nunca duplicados.
 *
 * Três contratos, com uma assimetria proposital:
 *
 * - `loginSchema` **não** aplica a política de senha. Entrar é conferir uma
 *   senha que já existe; quem tem senha antiga fraca (ou a temporária do seed)
 *   precisa conseguir entrar justamente para poder trocá-la.
 * - `trocaSenhaSchema` aplica a política, exige confirmação igual e proíbe
 *   repetir a atual.
 * - `confirmacaoSenhaSchema` é a senha do modal de assinatura (§4).
 *
 * O **path** de cada erro importa: é ele que põe a mensagem embaixo do campo
 * certo no formulário.
 */

import { z } from 'zod';

import { validarPolitica } from '../autenticacao/politica-senha';

/**
 * Login (escopo §5.1) — usuário e senha, sem cadastro e sem recuperação.
 *
 * O username é normalizado com `trim().toLowerCase()` para que "  JSilva " e
 * "jsilva" sejam a mesma conta. A ordem importa: o `min(1)` roda DEPOIS do
 * `trim`, então uma entrada só de espaços é recusada.
 */
export const loginSchema = z.object({
  username: z.string().trim().toLowerCase().min(1, 'Informe o usuário.'),
  senha: z.string().min(1, 'Informe a senha.'),
});

export type EntradaLogin = z.infer<typeof loginSchema>;

/**
 * Troca de senha (escopo §5.11) — senha atual + nova + confirmação.
 *
 * A política é avaliada sem o username (`''` desliga a comparação): este schema
 * valida o formulário, que não sabe quem está logado. A server action revalida
 * a política com o username real da sessão antes de gravar.
 */
export const trocaSenhaSchema = z
  .object({
    senhaAtual: z.string().min(1, 'Informe a senha atual.'),
    novaSenha: z.string().min(1, 'Informe a nova senha.'),
    confirmacao: z.string().min(1, 'Confirme a nova senha.'),
  })
  .superRefine((valor, ctx) => {
    for (const mensagem of validarPolitica(valor.novaSenha, { username: '' })) {
      ctx.addIssue({ code: 'custom', path: ['novaSenha'], message: mensagem });
    }

    if (valor.confirmacao !== valor.novaSenha) {
      ctx.addIssue({
        code: 'custom',
        path: ['confirmacao'],
        message: 'A confirmação não confere com a nova senha.',
      });
    }

    if (valor.novaSenha === valor.senhaAtual) {
      // Trocar a senha pela mesma senha esvaziaria o sentido da troca
      // obrigatória do primeiro acesso (`precisaTrocarSenha`).
      ctx.addIssue({
        code: 'custom',
        path: ['novaSenha'],
        message: 'A nova senha precisa ser diferente da atual.',
      });
    }
  });

export type EntradaTrocaSenha = z.infer<typeof trocaSenhaSchema>;

/** Reconfirmação de senha no modal de assinatura (escopo §4). */
export const confirmacaoSenhaSchema = z.object({
  senha: z.string().min(1, 'Informe sua senha para assinar.'),
});

export type EntradaConfirmacaoSenha = z.infer<typeof confirmacaoSenhaSchema>;
