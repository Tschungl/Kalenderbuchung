-- Protokoll: wer in der Organisation was geändert hat
CREATE TABLE "Activity" (
    "id" SERIAL NOT NULL,
    "organizationId" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "area" TEXT NOT NULL,
    "userId" TEXT,
    "actor" TEXT,
    "text" TEXT NOT NULL,
    "people" TEXT[],
    "bookingId" TEXT,

    CONSTRAINT "Activity_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Activity_organizationId_id_idx" ON "Activity"("organizationId", "id");
CREATE INDEX "Activity_bookingId_idx" ON "Activity"("bookingId");

ALTER TABLE "Activity" ADD CONSTRAINT "Activity_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
