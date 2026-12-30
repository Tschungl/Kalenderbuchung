-- API-Schlüssel, die nur lesen dürfen. Bestehende behalten alle Rechte.
ALTER TABLE "ApiKey" ADD COLUMN "readOnly" BOOLEAN NOT NULL DEFAULT false;
