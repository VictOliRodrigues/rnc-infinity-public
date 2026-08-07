-- AlterTable
ALTER TABLE "LogAuditoria" ADD COLUMN     "racId" TEXT;

-- CreateIndex
CREATE INDEX "LogAuditoria_racId_idx" ON "LogAuditoria"("racId");

-- AddForeignKey
ALTER TABLE "LogAuditoria" ADD CONSTRAINT "LogAuditoria_racId_fkey" FOREIGN KEY ("racId") REFERENCES "Rac"("id") ON DELETE SET NULL ON UPDATE CASCADE;
