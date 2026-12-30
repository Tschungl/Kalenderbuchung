-- Termine, die Gastgeber direkt in ihrem Kalender verschieben oder löschen
ALTER TABLE "Booking" ADD COLUMN "calendarCheckedAt" TIMESTAMP(3),
  ADD COLUMN "calendarGoneAt" TIMESTAMP(3),
  ADD COLUMN "calendarGoneMailedAt" TIMESTAMP(3);
