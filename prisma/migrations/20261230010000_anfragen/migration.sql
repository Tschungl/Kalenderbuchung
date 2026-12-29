-- Buchungen auf Wunsch erst nach Zusage des Gastgebers
ALTER TYPE "BookingStatus" ADD VALUE 'PENDING';
ALTER TYPE "BookingStatus" ADD VALUE 'DECLINED';
CREATE TYPE "ClosedBy" AS ENUM ('HOST', 'CUSTOMER', 'TIMEOUT');

ALTER TABLE "EventType" ADD COLUMN "requiresConfirmation" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Booking" ADD COLUMN "closedBy" "ClosedBy",
  ADD COLUMN "approvalToken" TEXT,
  ADD COLUMN "requestRemindedAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "Booking_approvalToken_key" ON "Booking"("approvalToken");
