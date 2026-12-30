-- API-Schlüssel, die nach einer festen Zeit ablaufen. Bestehende gelten unbegrenzt weiter.
ALTER TABLE "ApiKey" ADD COLUMN "expiresAt" TIMESTAMP(3);
ALTER TABLE "ApiKey" ADD COLUMN "expiryMailedAt" TIMESTAMP(3);
