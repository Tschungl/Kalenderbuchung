-- Firma des Kunden, freiwillig bei jeder Buchung
ALTER TABLE "Attendee" ADD COLUMN "company" TEXT;
ALTER TABLE "Negotiation" ADD COLUMN "customerCompany" TEXT;

-- Für die Suche nach einem Teil des Firmennamens
CREATE INDEX "Attendee_company_idx" ON "Attendee" USING GIN ("company" gin_trgm_ops);
