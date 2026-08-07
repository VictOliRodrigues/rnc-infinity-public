import { describe, it, expect } from 'vitest';

import { Papel } from '../../src/enums';
import {
  setorSchema,
  situacaoSetorSchema,
  usuarioCriarSchema,
  usuarioEditarSchema,
} from '../../src/schemas/cadastros';

/**
 * Testes TDD dos schemas Zod de cadastro (@rnc/core, schemas/cadastros).
 *
 * São os schemas **compartilhados** entre o formulário e a server action
 * (escopo §8). Três contratos que valem destacar:
 *
 * - O `username` usa a **mesma** normalização do `loginSchema`
 *   (`trim().toLowerCase()`) mais `^[a-z0-9._-]+$`. Divergir aqui criaria uma
 *   conta que o login nunca encontraria — o cadastro gravaria "JSilva" e o
 *   login procuraria "jsilva".
 * - O `usuarioEditarSchema` **não carrega `username`** (decisão 2 do plano): ele
 *   aparece no carimbo de assinatura, que é derivado na renderização, então
 *   renomear reescreveria retroativamente assinaturas já dadas. O caso 9 fixa
 *   isso no contrato, não só na UI.
 * - O `situacaoSetorSchema` aceita `confirmado` opcional — é o campo que a
 *   action usa para distinguir "avisar" de "gravar" (§5.10).
 *
 * As asserções olham `success`, o path do erro e o objeto analisado, nunca o
 * texto exato da mensagem: reescrever a redação não pode quebrar o teste.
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

/** Dados normalizados de um `safeParse` bem-sucedido (vazio quando falhou). */
function dadosDe(resultado: unknown): Record<string, unknown> {
  return (resultado as { data?: Record<string, unknown> }).data ?? {};
}

const USUARIO_VALIDO = {
  username: 'jsilva',
  nome: 'João da Silva',
  setorId: 's-producao',
  papel: Papel.COMUM,
};

describe('setorSchema', () => {
  it('aceita nome de setor válido e remove espaços nas pontas', () => {
    const resultado = setorSchema.safeParse({ nome: '  Produção  ' });

    expect(resultado.success).toBe(true);
    expect(dadosDe(resultado).nome).toBe('Produção');
  });

  it('recusa nome de setor só com espaços', () => {
    // A ordem importa: o `min` roda DEPOIS do `trim`, senão três espaços
    // virariam um setor de nome vazio no banco.
    const resultado = setorSchema.safeParse({ nome: '   ' });

    expect(resultado.success).toBe(false);
    expect(errosDoCampo(resultado, 'nome').length).toBeGreaterThan(0);
  });

  it('recusa nome de setor acima do limite', () => {
    const nomeLongo = 'a'.repeat(200);
    const resultado = setorSchema.safeParse({ nome: nomeLongo });

    expect(resultado.success).toBe(false);
    expect(errosDoCampo(resultado, 'nome').length).toBeGreaterThan(0);
  });
});

describe('usuarioCriarSchema', () => {
  it('normaliza o username para minúsculas e sem espaços', () => {
    const resultado = usuarioCriarSchema.safeParse({
      ...USUARIO_VALIDO,
      username: '  JSilva  ',
    });

    expect(resultado.success).toBe(true);
    // Mesma normalização do `loginSchema`: sem isso o cadastro cria uma conta
    // que a tela de login não acha.
    expect(dadosDe(resultado).username).toBe('jsilva');
  });

  it('recusa username com espaço no meio ou caractere fora do permitido', () => {
    const comEspaco = usuarioCriarSchema.safeParse({ ...USUARIO_VALIDO, username: 'j silva' });
    const comSimbolo = usuarioCriarSchema.safeParse({ ...USUARIO_VALIDO, username: 'josé@rnc' });

    expect(comEspaco.success).toBe(false);
    expect(errosDoCampo(comEspaco, 'username').length).toBeGreaterThan(0);

    expect(comSimbolo.success).toBe(false);
    expect(errosDoCampo(comSimbolo, 'username').length).toBeGreaterThan(0);
  });

  it('recusa username curto demais', () => {
    const resultado = usuarioCriarSchema.safeParse({ ...USUARIO_VALIDO, username: 'ab' });

    expect(resultado.success).toBe(false);
    expect(errosDoCampo(resultado, 'username').length).toBeGreaterThan(0);
  });

  it('exige setor no cadastro de usuário', () => {
    const resultado = usuarioCriarSchema.safeParse({ ...USUARIO_VALIDO, setorId: '' });

    expect(resultado.success).toBe(false);
    expect(errosDoCampo(resultado, 'setorId').length).toBeGreaterThan(0);
  });

  it('recusa perfil fora dos três do escopo', () => {
    // 'ADMIN' não existe no enum `Papel` (§2). Aceitar aqui gravaria um papel
    // que nenhuma guarda de permissão sabe avaliar.
    const resultado = usuarioCriarSchema.safeParse({
      ...USUARIO_VALIDO,
      papel: 'ADMIN' as unknown as Papel,
    });

    expect(resultado.success).toBe(false);
    expect(errosDoCampo(resultado, 'papel').length).toBeGreaterThan(0);
  });
});

describe('usuarioEditarSchema', () => {
  it('o schema de edição não aceita username', () => {
    const base = {
      id: 'u-alvo',
      nome: 'João da Silva',
      setorId: 's-producao',
      papel: Papel.COMUM,
      ativo: true,
    };

    // Sem `username` o schema aceita: o campo não faz parte do contrato de
    // edição, é somente leitura na tela.
    const semUsername = usuarioEditarSchema.safeParse(base);
    expect(semUsername.success).toBe(true);
    expect(dadosDe(semUsername).nome).toBe('João da Silva');

    // Com `username` extra, o valor não pode sobreviver à análise: se ele
    // passasse adiante, a action repassaria `data` ao Prisma e reescreveria o
    // identificador que aparece nos carimbos de assinatura já gravados.
    const comUsername = usuarioEditarSchema.safeParse({ ...base, username: 'renomeado' });

    // O contrato é `strip` (default do `z.object`): a chave desconhecida é
    // DESCARTADA, e a análise segue válida. Fixar `success` antes de olhar o
    // objeto não é redundância — `dadosDe` devolve `{}` quando a análise falha,
    // e sem esta linha um schema que rejeitasse o payload (por este ou por
    // qualquer outro motivo) faria as duas asserções abaixo passarem VAZIAS.
    expect(comUsername.success).toBe(true);

    const dados = dadosDe(comUsername);

    expect(Object.keys(dados)).not.toContain('username');
    expect(JSON.stringify(dados)).not.toContain('renomeado');
    // E o resto do objeto sobreviveu — prova de que a análise realmente rodou.
    expect(dados.nome).toBe('João da Silva');
  });
});

describe('situacaoSetorSchema', () => {
  it('o schema de situação de setor aceita a confirmação opcional', () => {
    const semConfirmacao = situacaoSetorSchema.safeParse({ id: 's-1', ativo: false });
    const comConfirmacao = situacaoSetorSchema.safeParse({
      id: 's-1',
      ativo: false,
      confirmado: true,
    });

    expect(semConfirmacao.success).toBe(true);
    expect(comConfirmacao.success).toBe(true);

    expect(dadosDe(comConfirmacao).confirmado).toBe(true);
    // Ausente não pode virar confirmado: é a diferença entre avisar e gravar.
    expect(dadosDe(semConfirmacao).confirmado).not.toBe(true);
  });
});
