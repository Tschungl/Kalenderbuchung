-- Pflichtangaben, die unter jeder Mail an Kunden stehen, zum Beispiel Rechtsform, Sitz und Registernummer
ALTER TABLE "Organization" ADD COLUMN "mailFooter" TEXT;
