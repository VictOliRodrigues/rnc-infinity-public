-- CreateEnum
CREATE TYPE "Papel" AS ENUM ('COMUM', 'LIDER_SETOR', 'RGQ');

-- CreateEnum
CREATE TYPE "StatusRnc" AS ENUM ('ABERTA', 'EM_TRATATIVA', 'AGUARDANDO_VERIFICACAO', 'ENCERRADA_EFICAZ', 'ENCERRADA_INEFICAZ', 'CANCELADA');

-- CreateEnum
CREATE TYPE "TipoNaoConformidade" AS ENUM ('PRODUTO_SERVICO', 'PROVEDORES_EXTERNOS', 'RECLAMACAO_CLIENTES', 'FALHA_PROCESSOS_INTERNOS');

-- CreateEnum
CREATE TYPE "Disposicao" AS ENUM ('CORRECAO', 'DEVOLUCAO_FORNECEDOR', 'RETORNO_SUSPENSAO_SERVICOS', 'INFORMACAO_CLIENTE', 'OUTRO');

-- CreateTable
CREATE TABLE "Setor" (
    "id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Setor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Usuario" (
    "id" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "senhaHash" TEXT NOT NULL,
    "setorId" TEXT NOT NULL,
    "papel" "Papel" NOT NULL DEFAULT 'COMUM',
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "precisaTrocarSenha" BOOLEAN NOT NULL DEFAULT false,
    "ultimoLoginEm" TIMESTAMP(3),
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Usuario_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Rnc" (
    "id" TEXT NOT NULL,
    "numero" TEXT NOT NULL,
    "ano" INTEGER NOT NULL,
    "sequencial" INTEGER NOT NULL,
    "status" "StatusRnc" NOT NULL DEFAULT 'ABERTA',
    "emitenteId" TEXT NOT NULL,
    "emitenteSetorId" TEXT NOT NULL,
    "dataAbertura" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dataOcorrido" TIMESTAMP(3) NOT NULL,
    "tipos" "TipoNaoConformidade"[],
    "terceiroEnvolvido" TEXT,
    "descricao" TEXT NOT NULL,
    "assinadoEmitenteEm" TIMESTAMP(3),
    "responsavelId" TEXT,
    "responsavelSetorId" TEXT,
    "designadoPorId" TEXT,
    "designadoEm" TIMESTAMP(3),
    "disposicoes" "Disposicao"[],
    "disposicaoOutro" TEXT,
    "descricaoDisposicao" TEXT,
    "dataResolucao" TIMESTAMP(3),
    "assinadoResponsavelEm" TIMESTAMP(3),
    "rgqId" TEXT,
    "dataReinspecao" TIMESTAMP(3),
    "solucaoAdequada" BOOLEAN,
    "numeroRac" TEXT,
    "observacoes" TEXT,
    "assinadoRgqEm" TIMESTAMP(3),
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Rnc_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LogAuditoria" (
    "id" TEXT NOT NULL,
    "rncId" TEXT,
    "usuarioId" TEXT NOT NULL,
    "acao" TEXT NOT NULL,
    "detalhe" JSONB NOT NULL,
    "ip" TEXT NOT NULL,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LogAuditoria_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Setor_nome_key" ON "Setor"("nome");

-- CreateIndex
CREATE UNIQUE INDEX "Usuario_username_key" ON "Usuario"("username");

-- CreateIndex
CREATE INDEX "Usuario_setorId_idx" ON "Usuario"("setorId");

-- CreateIndex
CREATE INDEX "Rnc_status_idx" ON "Rnc"("status");

-- CreateIndex
CREATE INDEX "Rnc_emitenteId_idx" ON "Rnc"("emitenteId");

-- CreateIndex
CREATE INDEX "Rnc_responsavelId_idx" ON "Rnc"("responsavelId");

-- CreateIndex
CREATE INDEX "Rnc_emitenteSetorId_idx" ON "Rnc"("emitenteSetorId");

-- CreateIndex
CREATE INDEX "Rnc_responsavelSetorId_idx" ON "Rnc"("responsavelSetorId");

-- CreateIndex
CREATE UNIQUE INDEX "Rnc_ano_sequencial_key" ON "Rnc"("ano", "sequencial");

-- CreateIndex
CREATE INDEX "LogAuditoria_rncId_idx" ON "LogAuditoria"("rncId");

-- CreateIndex
CREATE INDEX "LogAuditoria_usuarioId_idx" ON "LogAuditoria"("usuarioId");

-- AddForeignKey
ALTER TABLE "Usuario" ADD CONSTRAINT "Usuario_setorId_fkey" FOREIGN KEY ("setorId") REFERENCES "Setor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Rnc" ADD CONSTRAINT "Rnc_emitenteId_fkey" FOREIGN KEY ("emitenteId") REFERENCES "Usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Rnc" ADD CONSTRAINT "Rnc_emitenteSetorId_fkey" FOREIGN KEY ("emitenteSetorId") REFERENCES "Setor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Rnc" ADD CONSTRAINT "Rnc_responsavelId_fkey" FOREIGN KEY ("responsavelId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Rnc" ADD CONSTRAINT "Rnc_responsavelSetorId_fkey" FOREIGN KEY ("responsavelSetorId") REFERENCES "Setor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Rnc" ADD CONSTRAINT "Rnc_designadoPorId_fkey" FOREIGN KEY ("designadoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Rnc" ADD CONSTRAINT "Rnc_rgqId_fkey" FOREIGN KEY ("rgqId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LogAuditoria" ADD CONSTRAINT "LogAuditoria_rncId_fkey" FOREIGN KEY ("rncId") REFERENCES "Rnc"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LogAuditoria" ADD CONSTRAINT "LogAuditoria_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
