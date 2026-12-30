-- Kunden wählen die Länge, eigene buchbare Zeiten und ein fester Zeitraum je Meeting-Typ
ALTER TABLE "EventType" ADD COLUMN "moreDurations" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
  ADD COLUMN "bookableFrom" TEXT,
  ADD COLUMN "bookableUntil" TEXT,
  ADD COLUMN "hours" JSONB;

ALTER TABLE "Negotiation" ADD COLUMN "durationMin" INTEGER;
