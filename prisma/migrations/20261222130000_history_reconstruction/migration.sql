CREATE TABLE "HistoryReconstruction" (
    "membershipId" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "HistoryReconstruction_pkey" PRIMARY KEY ("membershipId"),
    CONSTRAINT "HistoryReconstruction_membershipId_fkey"
        FOREIGN KEY ("membershipId") REFERENCES "OrganizationUser"("id")
        ON DELETE CASCADE ON UPDATE CASCADE
);
