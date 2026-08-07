/**
 * Seed do banco — carga inicial idempotente (@rnc/db).
 *
 * Roda na primeira subida do sistema e a cada `prisma migrate reset`. Cria:
 *  - setores base (idempotente via `upsert` por `nome`);
 *  - o primeiro RGQ (`admin`) com senha temporária Argon2id e
 *    `precisaTrocarSenha=true`, satisfazendo a invariante do escopo §2
 *    ("o sistema nunca fica sem RGQ ativo") já na primeira subida.
 *
 * NÃO gera nenhum `Rnc` nem `Rac`: a numeração é transacional (T4.1 / T11.1) e
 * fica fora deste script. Aqui `RNC_SEQ_INICIAL` e `RAC_SEQ_INICIAL` são apenas
 * VALIDADOS/registrados no boot via `lerSeqInicial`, para que a decisão de
 * implantação (série do papel vs. série digital de 2027) falhe cedo se estiver
 * mal configurada.
 *
 * A regra de BLOQUEIO de rebaixar/inativar o último RGQ ativo é E3/T3.3 — aqui
 * só o dado nasce; o enforcement fica para depois. O redirecionamento forçado
 * de troca de senha no login é E2/T2.3 — este seed só grava o flag.
 *
 * Idempotência: rodar o seed 2x não duplica setores nem usuários e não quebra.
 * Em especial, o `upsert` do admin NÃO sobrescreve `senhaHash` nem
 * `precisaTrocarSenha` de um admin já existente (ver bloco `update`).
 *
 * Este script instancia seu PRÓPRIO PrismaClient (não reusa o singleton de
 * `src/index.ts`, que é voltado ao runtime da app) e desconecta no `finally`.
 */
import { PrismaClient } from '@prisma/client';
import { hash } from '@node-rs/argon2';

import { lerSeqInicial } from '../src/seq-inicial';

const prisma = new PrismaClient();

// Setor do RGQ admin (obrigatório: todo Usuario pertence a um Setor).
const SETOR_QUALIDADE = 'Gestão da Qualidade';

// Setores base. Só "Gestão da Qualidade", que é o setor do admin e sem o qual o
// seed não tem onde pendurar o primeiro RGQ.
//
// Decisão de cutover (T10.3, 24/07/2026): NENHUM setor placeholder. Setor não é
// excluído neste sistema, é inativado (§5.10) — um "Administrativo" ou
// "Produção" semeado por conveniência ficaria PARA SEMPRE no banco de produção,
// aparecendo inativo na gestão de setores sem nunca ter sido usado. Os setores
// reais da empresa são cadastrados pelo RGQ na tela de setores, no dia da
// virada (ver docs/runbook-implantacao.md).
const SETORES_BASE = [SETOR_QUALIDADE];

async function main(): Promise<void> {
  // Valida os parâmetros de numeração cedo — aborta o boot se qualquer um
  // estiver inválido, em vez de deixar a decisão de série para a hora de criar o
  // 1º documento. `RNC_SEQ_INICIAL` (§7) e — desde E11 · T11.1 —
  // `RAC_SEQ_INICIAL` (§6 do RAC), pelo mesmo parser, com o nome da variável na
  // mensagem de erro.
  const seqInicial = lerSeqInicial(process.env.RNC_SEQ_INICIAL);
  console.log(`[seed] RNC_SEQ_INICIAL validado: ${seqInicial}`);

  const seqInicialRac = lerSeqInicial(process.env.RAC_SEQ_INICIAL, 'RAC_SEQ_INICIAL');
  console.log(`[seed] RAC_SEQ_INICIAL validado: ${seqInicialRac}`);

  // ── Setores base (idempotente) ─────────────────────────────────────────
  for (const nome of SETORES_BASE) {
    await prisma.setor.upsert({
      where: { nome },
      update: {}, // nada a atualizar: a mera existência do setor basta.
      create: { nome },
    });
  }
  console.log(`[seed] setores base garantidos: ${SETORES_BASE.join(', ')}`);

  const setorQualidade = await prisma.setor.findUniqueOrThrow({
    where: { nome: SETOR_QUALIDADE },
    select: { id: true },
  });

  // ── Primeiro RGQ (admin) ───────────────────────────────────────────────
  const username = process.env.SEED_ADMIN_USERNAME?.trim() || 'admin';

  const senhaTemporaria = process.env.SEED_ADMIN_SENHA_TEMPORARIA;
  if (!senhaTemporaria || senhaTemporaria.trim() === '') {
    // Sem fallback silencioso para senha: uma senha em branco/padrão criaria um
    // RGQ com credencial previsível — o admin é a conta mais sensível do
    // sistema. Falha explícita e clara em vez de seguir com um segredo fraco.
    throw new Error(
      'SEED_ADMIN_SENHA_TEMPORARIA ausente ou vazia. Defina uma senha ' +
        'temporária forte no ambiente antes de rodar o seed (o admin será ' +
        'forçado a trocá-la no primeiro login).',
    );
  }

  // Argon2id é o padrão do @node-rs/argon2 — mesmo algoritmo do login (E2).
  const senhaHash = await hash(senhaTemporaria);

  await prisma.usuario.upsert({
    where: { username },
    // IMPORTANTE — idempotência SEGURA: ao reexecutar o seed, atualiza no
    // máximo o `nome` (campo seguro). `senhaHash` e `precisaTrocarSenha` ficam
    // FORA de propósito: reexecutar o seed jamais pode resetar a senha de um
    // admin já existente que talvez já a tenha trocado.
    update: {
      nome: 'Administrador da Qualidade',
    },
    create: {
      username,
      nome: 'Administrador da Qualidade',
      senhaHash,
      papel: 'RGQ',
      ativo: true,
      precisaTrocarSenha: true,
      setorId: setorQualidade.id,
    },
  });

  // Nunca logar a senha nem o hash — apenas o username garantido.
  console.log(
    `[seed] RGQ admin garantido: "${username}" ` +
      `(papel RGQ, precisa trocar a senha no 1º acesso).`,
  );
}

main()
  .catch((erro) => {
    console.error('[seed] falhou:', erro);
    // Sinaliza falha para `prisma db seed` / CI abortarem (via código de saída).
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
