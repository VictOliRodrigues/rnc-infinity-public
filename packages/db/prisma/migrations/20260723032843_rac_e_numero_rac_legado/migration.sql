/*
  E11 · T11.1 — a coluna `numeroRac` do `Rnc` é RENOMEADA para `numeroRacLegado`
  (nota legada de leitura), preservando o dado. O AlterTable abaixo foi editado à
  mão de DROP+ADD (que o Prisma gera para um rename) para RENAME COLUMN. Ver rnc-db.md.
*/
-- CreateEnum
CREATE TYPE "StatusRac" AS ENUM ('ABERTO', 'EM_TRATAMENTO', 'AGUARDANDO_VERIFICACAO', 'ENCERRADO_EFICAZ', 'ENCERRADO_INEFICAZ', 'CANCELADO');

-- CreateEnum
CREATE TYPE "FormaDeteccao" AS ENUM ('AUDITORIA_INTERNA', 'AUDITORIA_EXTERNA', 'REGISTRO_SAIDAS_NAO_CONFORMES', 'ANALISE_DESEMPENHO', 'PROCESSO', 'OUTROS');

-- CreateEnum
CREATE TYPE "TipoAcaoRac" AS ENUM ('IMEDIATA', 'CORRETIVA');

-- AlterTable
ALTER TABLE "Rnc" RENAME COLUMN "numeroRac" TO "numeroRacLegado";

-- CreateTable
CREATE TABLE "Rac" (
    "id" TEXT NOT NULL,
    "numero" TEXT NOT NULL,
    "ano" INTEGER NOT NULL,
    "sequencial" INTEGER NOT NULL,
    "status" "StatusRac" NOT NULL DEFAULT 'ABERTO',
    "dataDeteccao" TIMESTAMP(3) NOT NULL,
    "dataAbertura" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "responsavelProcessoId" TEXT NOT NULL,
    "responsavelProcessoSetorId" TEXT NOT NULL,
    "formaDeteccao" "FormaDeteccao" NOT NULL,
    "formaDeteccaoRef" TEXT,
    "rncOrigemId" TEXT,
    "novaAcaoDeId" TEXT,
    "descricaoNc" TEXT NOT NULL,
    "abrangencia" TEXT NOT NULL,
    "acaoImediataEficaz" BOOLEAN,
    "analiseResponsavelId" TEXT,
    "analiseData" TIMESTAMP(3),
    "analiseObs" TEXT,
    "assinadoResponsavelProcessoEm" TIMESTAMP(3),
    "causaRaiz" TEXT,
    "atualizarRiscos" BOOLEAN,
    "podeOutrosProcessos" BOOLEAN,
    "podeOutrosProcessosDesc" TEXT,
    "necessitaMudancaSg" BOOLEAN,
    "rgqId" TEXT,
    "implementado" BOOLEAN,
    "eficaz" BOOLEAN,
    "verificacaoObs" TEXT,
    "assinadoRgqEm" TIMESTAMP(3),
    "canceladoPorId" TEXT,
    "canceladoEm" TIMESTAMP(3),
    "justificativaCancelamento" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Rac_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RacAcao" (
    "id" TEXT NOT NULL,
    "racId" TEXT NOT NULL,
    "tipo" "TipoAcaoRac" NOT NULL,
    "descricao" TEXT NOT NULL,
    "responsavelId" TEXT NOT NULL,
    "setorId" TEXT,
    "prazo" TIMESTAMP(3) NOT NULL,
    "concluida" BOOLEAN NOT NULL DEFAULT false,
    "concluidaEm" TIMESTAMP(3),
    "concluidaPorId" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RacAcao_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Rac_status_idx" ON "Rac"("status");

-- CreateIndex
CREATE INDEX "Rac_responsavelProcessoId_idx" ON "Rac"("responsavelProcessoId");

-- CreateIndex
CREATE INDEX "Rac_responsavelProcessoSetorId_idx" ON "Rac"("responsavelProcessoSetorId");

-- CreateIndex
CREATE INDEX "Rac_rncOrigemId_idx" ON "Rac"("rncOrigemId");

-- CreateIndex
CREATE INDEX "Rac_novaAcaoDeId_idx" ON "Rac"("novaAcaoDeId");

-- CreateIndex
CREATE UNIQUE INDEX "Rac_ano_sequencial_key" ON "Rac"("ano", "sequencial");

-- CreateIndex
CREATE INDEX "RacAcao_racId_idx" ON "RacAcao"("racId");

-- CreateIndex
CREATE INDEX "RacAcao_responsavelId_idx" ON "RacAcao"("responsavelId");

-- CreateIndex
CREATE INDEX "RacAcao_setorId_idx" ON "RacAcao"("setorId");

-- AddForeignKey
ALTER TABLE "Rac" ADD CONSTRAINT "Rac_responsavelProcessoId_fkey" FOREIGN KEY ("responsavelProcessoId") REFERENCES "Usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Rac" ADD CONSTRAINT "Rac_responsavelProcessoSetorId_fkey" FOREIGN KEY ("responsavelProcessoSetorId") REFERENCES "Setor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Rac" ADD CONSTRAINT "Rac_analiseResponsavelId_fkey" FOREIGN KEY ("analiseResponsavelId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Rac" ADD CONSTRAINT "Rac_rgqId_fkey" FOREIGN KEY ("rgqId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Rac" ADD CONSTRAINT "Rac_canceladoPorId_fkey" FOREIGN KEY ("canceladoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Rac" ADD CONSTRAINT "Rac_rncOrigemId_fkey" FOREIGN KEY ("rncOrigemId") REFERENCES "Rnc"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Rac" ADD CONSTRAINT "Rac_novaAcaoDeId_fkey" FOREIGN KEY ("novaAcaoDeId") REFERENCES "Rac"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RacAcao" ADD CONSTRAINT "RacAcao_racId_fkey" FOREIGN KEY ("racId") REFERENCES "Rac"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RacAcao" ADD CONSTRAINT "RacAcao_responsavelId_fkey" FOREIGN KEY ("responsavelId") REFERENCES "Usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RacAcao" ADD CONSTRAINT "RacAcao_setorId_fkey" FOREIGN KEY ("setorId") REFERENCES "Setor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RacAcao" ADD CONSTRAINT "RacAcao_concluidaPorId_fkey" FOREIGN KEY ("concluidaPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
