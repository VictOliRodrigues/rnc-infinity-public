import { describe, it, expect } from 'vitest';

import {
  confirmacaoSenhaSchema,
  loginSchema,
  trocaSenhaSchema,
} from '../../src/schemas/autenticacao';

/**
 * Testes TDD dos schemas Zod de autenticação (@rnc/core, schemas/autenticacao).
 *
 * São os schemas **compartilhados** entre cliente e servidor (escopo §8): o
 * formulário valida antes de enviar e a server action revalida o mesmo objeto.
 * Por isso o teste é do schema, não da tela — se os dois lados divergissem, a
 * validação do cliente viraria decoração.
 *
 * Três contratos distintos:
 * - `loginSchema`: normaliza o usuário (`trim` + minúsculas, para 'JSilva ' e
 *   'jsilva' serem a mesma conta) e **não** aplica política de senha — quem já
 *   tem senha fraca antiga precisa conseguir entrar para poder trocá-la.
 * - `trocaSenhaSchema`: aplica a política na nova senha, exige confirmação igual
 *   (erro no campo `confirmacao`) e proíbe repetir a senha atual (erro no campo
 *   `novaSenha`). O **path** do erro importa: é ele que põe a mensagem embaixo
 *   do campo certo no formulário.
 * - `confirmacaoSenhaSchema`: a senha do modal de assinatura (§4).
 *
 * As asserções olham `success` e o path do erro, nunca o texto exato da
 * mensagem — reescrever a redação não pode quebrar o teste.
 */

/** Mensagens de erro associadas a um campo do resultado de `safeParse`. */
function errosDoCampo(resultado: unknown, campo: string): string[] {
  const erro = (
    resultado as {
      error?: { issues?: Array<{ path?: Array<string | number>; message?: string }> };
    }
  ).error;

  return (erro?.issues ?? [])
    .filter((issue) => String(issue.path?.[0] ?? '') === campo)
    .map((issue) => issue.message ?? '');
}

/** Dados normalizados de um `safeParse` bem-sucedido. */
function dadosDe(resultado: unknown): Record<string, unknown> {
  return (resultado as { data?: Record<string, unknown> }).data ?? {};
}

describe('loginSchema', () => {
  it('loginSchema aceita usuário e senha preenchidos', () => {
    const resultado = loginSchema.safeParse({ username: 'jsilva', senha: 'qualquer' });

    expect(resultado.success).toBe(true);
    expect(dadosDe(resultado).username).toBe('jsilva');
  });

  it('loginSchema normaliza o usuário para minúsculas sem espaços', () => {
    const resultado = loginSchema.safeParse({ username: '  JSilva ', senha: 'x' });

    expect(resultado.success).toBe(true);
    expect(dadosDe(resultado).username).toBe('jsilva');
  });

  it('loginSchema recusa usuário vazio', () => {
    const resultado = loginSchema.safeParse({ username: '   ', senha: 'x' });

    expect(resultado.success).toBe(false);
    expect(errosDoCampo(resultado, 'username').length).toBeGreaterThan(0);
  });

  it('loginSchema recusa senha vazia', () => {
    const resultado = loginSchema.safeParse({ username: 'jsilva', senha: '' });

    expect(resultado.success).toBe(false);
    expect(errosDoCampo(resultado, 'senha').length).toBeGreaterThan(0);
  });

  it('loginSchema não aplica política de senha ao entrar', () => {
    // '123' reprovaria na troca de senha, mas entrar é outra coisa: a política
    // vale para definir senha, não para conferir a que já existe.
    const resultado = loginSchema.safeParse({ username: 'admin', senha: '123' });

    expect(resultado.success).toBe(true);
    expect(dadosDe(resultado).senha).toBe('123');
  });
});

describe('trocaSenhaSchema', () => {
  it('trocaSenhaSchema aceita nova senha válida com confirmação igual', () => {
    const resultado = trocaSenhaSchema.safeParse({
      senhaAtual: 'antiga123',
      novaSenha: 'Rnc2026Forte',
      confirmacao: 'Rnc2026Forte',
    });

    expect(resultado.success).toBe(true);
    expect(dadosDe(resultado).novaSenha).toBe('Rnc2026Forte');
  });

  it('trocaSenhaSchema recusa confirmação diferente', () => {
    const resultado = trocaSenhaSchema.safeParse({
      senhaAtual: 'antiga123',
      novaSenha: 'Rnc2026Forte',
      confirmacao: 'Rnc2026x',
    });

    expect(resultado.success).toBe(false);
    // O erro precisa cair no campo da confirmação, não no da nova senha.
    expect(errosDoCampo(resultado, 'confirmacao').length).toBeGreaterThan(0);
  });

  it('trocaSenhaSchema recusa nova senha igual à atual', () => {
    const resultado = trocaSenhaSchema.safeParse({
      senhaAtual: 'Rnc2026Forte',
      novaSenha: 'Rnc2026Forte',
      confirmacao: 'Rnc2026Forte',
    });

    expect(resultado.success).toBe(false);
    expect(errosDoCampo(resultado, 'novaSenha').length).toBeGreaterThan(0);
  });

  it('trocaSenhaSchema recusa nova senha fora da política', () => {
    const resultado = trocaSenhaSchema.safeParse({
      senhaAtual: 'antiga123',
      novaSenha: '12345678',
      confirmacao: '12345678',
    });

    const mensagens = errosDoCampo(resultado, 'novaSenha');

    expect(resultado.success).toBe(false);
    expect(mensagens.length).toBeGreaterThan(0);
    expect(mensagens.some((mensagem) => /letra/i.test(mensagem))).toBe(true);
  });
});

describe('confirmacaoSenhaSchema', () => {
  it('confirmacaoSenhaSchema exige a senha na assinatura', () => {
    const resultado = confirmacaoSenhaSchema.safeParse({ senha: '' });

    expect(resultado.success).toBe(false);
    expect(errosDoCampo(resultado, 'senha').length).toBeGreaterThan(0);
  });
});
