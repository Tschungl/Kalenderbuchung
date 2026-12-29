-- Buchungen: weitere Gastgeber, genauer Ort im Kalender, Angaben zur Absage
ALTER TABLE "Booking" ADD COLUMN     "calendarId" TEXT NOT NULL DEFAULT 'primary',
ADD COLUMN     "calendarUid" TEXT,
ADD COLUMN     "cancelReason" TEXT,
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "coHostIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- Bisher galten bei Kollektiv-Terminen alle Gastgeber des Meeting-Typs als beteiligt
UPDATE "Booking" b
SET "coHostIds" = ARRAY(
  SELECT h."userId" FROM "EventTypeHost" h WHERE h."eventTypeId" = b."eventTypeId" AND h."userId" <> b."hostId"
)
FROM "EventType" e
WHERE e."id" = b."eventTypeId" AND e."mode" = 'COLLECTIVE';

CREATE INDEX "Booking_coHostIds_idx" ON "Booking" USING GIN ("coHostIds");

ALTER TABLE "EventType" ADD COLUMN     "archivedAt" TIMESTAMP(3);

ALTER TABLE "EventTypeHost" ADD COLUMN     "turn" DOUBLE PRECISION NOT NULL DEFAULT 0;

ALTER TABLE "Negotiation" ADD COLUMN     "busyUntil" TIMESTAMP(3);

ALTER TABLE "User" ADD COLUMN     "notifyBookings" BOOLEAN NOT NULL DEFAULT true;

-- Mails, Webhooks und Kalender-Aufräumen, die erst nach einem Erfolg verschwinden
CREATE TABLE "Job" (
    "id" SERIAL NOT NULL,
    "organizationId" TEXT,
    "kind" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "runAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "failedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Job_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Job_failedAt_runAt_idx" ON "Job"("failedAt", "runAt");

CREATE INDEX "Job_organizationId_failedAt_idx" ON "Job"("organizationId", "failedAt");
