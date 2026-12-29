-- Mehrere Kalender pro Person: jedes verbundene Konto mit den Kalendern, die als belegt zählen
ALTER TABLE "Account" ADD COLUMN     "busyCalendars" TEXT[] DEFAULT ARRAY['primary']::TEXT[],
ADD COLUMN     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "email" TEXT,
ADD COLUMN     "problem" TEXT,
ADD COLUMN     "problemMailedAt" TIMESTAMP(3),
ADD COLUMN     "problemSince" TIMESTAMP(3);

ALTER TABLE "User" ADD COLUMN     "targetAccountId" TEXT;

ALTER TABLE "Booking" ADD COLUMN     "calendarAccountId" TEXT;

-- Feiertage einer Region sind automatisch frei
ALTER TABLE "Schedule" ADD COLUMN     "holidays" TEXT;
