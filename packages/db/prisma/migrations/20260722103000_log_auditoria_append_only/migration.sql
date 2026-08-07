-- E8 · T8.1 — LogAuditoria append-only, garantido pelo próprio Postgres.
--
-- Escopo §9: "Log de auditoria IMUTÁVEL: login, criação, designação,
-- redesignação, cada assinatura, edição pós-assinatura, cancelamento, alteração
-- de usuário e de setor."
--
-- ESTA MIGRATION FOI ESCRITA À MÃO, e não gerada por `prisma migrate dev`.
-- E8 não acrescentou coluna, índice nem enum: `LogAuditoria` já tinha os seis
-- campos de §7 e os dois índices desde T1.2. Não há diff de schema para o Prisma
-- gerar — o que entra aqui é DDL que o `schema.prisma` não sabe representar.
--
-- POR QUE NO BANCO, E NÃO SÓ NO CÓDIGO. A camada de aplicação já é append-only
-- por construção: `registrarAuditoria` (packages/db/src/auditoria.ts) é a única
-- função que toca esta tabela para escrever, não existe par de update/delete, e
-- o mock de testes nem sequer expõe `delete`/`deleteMany`. Isso protege contra o
-- descuido, não contra o acesso direto ao Postgres — e é justamente a garantia
-- verificável, sem ler código, que o auditor pede. O trigger é a resposta a
-- "como você sabe que ninguém editou o log?".
--
-- Validação manual sugerida (tem que FALHAR):
--   UPDATE "LogAuditoria" SET acao = 'x';
--   DELETE FROM "LogAuditoria";

CREATE OR REPLACE FUNCTION log_auditoria_somente_insercao() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'LogAuditoria e append-only: % nao e permitido.', TG_OP;
END;
$$ LANGUAGE plpgsql;

-- `BEFORE`, e não `AFTER`: a exceção precisa impedir a escrita, não desfazê-la.
-- `FOR EACH ROW` cobre também o `UPDATE`/`DELETE` em massa, que é exatamente a
-- forma que alguém usaria para apagar a trilha de uma vez.
--
-- `DROP` antes do `CREATE` porque o Postgres não tem `CREATE OR REPLACE TRIGGER`
-- antes da versão 14 e porque reaplicar em ambiente já migrado precisa ser
-- idempotente.
DROP TRIGGER IF EXISTS log_auditoria_append_only ON "LogAuditoria";

CREATE TRIGGER log_auditoria_append_only
  BEFORE UPDATE OR DELETE ON "LogAuditoria"
  FOR EACH ROW EXECUTE FUNCTION log_auditoria_somente_insercao();

-- TRUNCATE não dispara trigger de linha: ele precisa do próprio nível de evento.
-- Sem isto, `TRUNCATE "LogAuditoria"` limparia a trilha inteira sem esbarrar em
-- nada — que é o caminho mais curto entre "auditoria imutável" e "auditoria
-- vazia".
DROP TRIGGER IF EXISTS log_auditoria_sem_truncate ON "LogAuditoria";

CREATE TRIGGER log_auditoria_sem_truncate
  BEFORE TRUNCATE ON "LogAuditoria"
  FOR EACH STATEMENT EXECUTE FUNCTION log_auditoria_somente_insercao();
