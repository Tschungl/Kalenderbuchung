-- Aufbewahrungsfrist für Kundendaten und eingeschränkte Sicht für Mitglieder
ALTER TABLE "Organization" ADD COLUMN "retentionMonths" INTEGER,
ADD COLUMN "retentionSetAt" TIMESTAMP(3),
ADD COLUMN "membersSeeAll" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "Booking" ADD COLUMN "anonymizedAt" TIMESTAMP(3);
ALTER TABLE "Negotiation" ADD COLUMN "anonymizedAt" TIMESTAMP(3);

-- Adressen stehen ab jetzt klein geschrieben da, damit alle Termine einer Person zusammenfinden
UPDATE "Attendee" SET "email" = lower("email") WHERE "email" <> lower("email");
UPDATE "Negotiation" SET "customerEmail" = lower("customerEmail") WHERE "customerEmail" <> lower("customerEmail");
CREATE INDEX "Attendee_email_idx" ON "Attendee"("email");
