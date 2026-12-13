BEGIN;

ALTER TABLE "StockAdjustment"
  ADD COLUMN "clientRequestId" TEXT,
  ADD COLUMN "requestHash" TEXT;

CREATE UNIQUE INDEX "StockAdjustment_organizationId_clientRequestId_key"
  ON "StockAdjustment"("organizationId", "clientRequestId");

COMMIT;
