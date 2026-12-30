-- Termine, die das Team selbst einträgt: Die E-Mail-Adresse ist freiwillig, dazu kommt eine Telefonnummer
ALTER TABLE "Attendee" ALTER COLUMN "email" DROP NOT NULL,
ADD COLUMN     "phone" TEXT,
ADD COLUMN     "phoneKey" TEXT;

-- Wer aus dem Team ihn eingetragen hat
ALTER TABLE "Booking" ADD COLUMN     "enteredById" TEXT;

-- CreateIndex
CREATE INDEX "Attendee_phoneKey_idx" ON "Attendee"("phoneKey");

-- Die Suche nach Kunden liest damit nicht mehr alle Einträge. Die Erweiterung gehört zu PostgreSQL.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX "Attendee_search_idx" ON "Attendee" USING GIN ("name" gin_trgm_ops, "email" gin_trgm_ops, "phoneKey" gin_trgm_ops);

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_enteredById_fkey" FOREIGN KEY ("enteredById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
