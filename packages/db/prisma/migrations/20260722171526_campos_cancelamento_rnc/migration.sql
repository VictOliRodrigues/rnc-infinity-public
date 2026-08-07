-- AlterTable
ALTER TABLE "Rnc" ADD COLUMN     "canceladoEm" TIMESTAMP(3),
ADD COLUMN     "canceladoPorId" TEXT,
ADD COLUMN     "justificativaCancelamento" TEXT;

-- AddForeignKey
ALTER TABLE "Rnc" ADD CONSTRAINT "Rnc_canceladoPorId_fkey" FOREIGN KEY ("canceladoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
