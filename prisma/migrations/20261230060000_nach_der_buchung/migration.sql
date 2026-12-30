-- Hinweise, Weiterleitung und Nachricht nach dem Termin je Meeting-Typ, nicht erschienene Kunden
ALTER TABLE "EventType" ADD COLUMN "customerNote" TEXT,
  ADD COLUMN "redirectUrl" TEXT,
  ADD COLUMN "followUp" JSONB;

ALTER TABLE "Booking" ADD COLUMN "followUpAllowed" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "followUpSentAt" TIMESTAMP(3),
  ADD COLUMN "noShowAt" TIMESTAMP(3);

ALTER TABLE "Negotiation" ADD COLUMN "followUpAllowed" BOOLEAN NOT NULL DEFAULT false;
