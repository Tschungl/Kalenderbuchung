-- Serientermine: mehrere Termine, die das Team auf einmal für denselben Kunden eingetragen hat
ALTER TABLE "Booking" ADD COLUMN "seriesId" TEXT;

CREATE INDEX "Booking_seriesId_idx" ON "Booking"("seriesId");
