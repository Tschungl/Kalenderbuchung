-- Der Kunde hat die Einladung in seinem eigenen Kalender abgesagt
ALTER TABLE "Booking"
  ADD COLUMN "calendarDeclinedAt" TIMESTAMP(3),
  ADD COLUMN "calendarDeclineMailedAt" TIMESTAMP(3),
  ADD COLUMN "calendarDeclineKept" BOOLEAN NOT NULL DEFAULT false;
