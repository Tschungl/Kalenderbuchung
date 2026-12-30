-- So viele offene Termine darf eine E-Mail-Adresse selbst buchen. Leer = ohne Obergrenze
ALTER TABLE "Organization" ADD COLUMN "maxOpenPerCustomer" INTEGER DEFAULT 5;
