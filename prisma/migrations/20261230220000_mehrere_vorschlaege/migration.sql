-- Kunden können dem Gastgeber im Chat bis zu drei Zeiten vorschlagen
ALTER TABLE "Negotiation" ADD COLUMN "pendingStarts" TIMESTAMP(3)[] DEFAULT ARRAY[]::TIMESTAMP(3)[];
