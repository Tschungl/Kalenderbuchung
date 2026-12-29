-- Sprache für Kunden: pro Organisation (null = nach ihrem Browser), pro Meeting-Typ und an jeder Buchung
CREATE TYPE "Language" AS ENUM ('DE', 'EN');

ALTER TABLE "Organization" ADD COLUMN "language" "Language" DEFAULT 'DE';
ALTER TABLE "EventType" ADD COLUMN "language" "Language";
ALTER TABLE "Booking" ADD COLUMN "language" "Language" NOT NULL DEFAULT 'DE';
ALTER TABLE "Negotiation" ADD COLUMN "language" "Language" NOT NULL DEFAULT 'DE';
