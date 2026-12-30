-- Frühere Adressen einer Organisation oder eines Meeting-Typs: Links darauf führen weiter zur Buchungsseite
ALTER TABLE "Organization" ADD COLUMN "oldSlugs" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "EventType" ADD COLUMN "oldSlugs" TEXT[] DEFAULT ARRAY[]::TEXT[];
