-- Gruppentermine: Meeting-Typen mit mehreren Plätzen
ALTER TABLE "EventType" ADD COLUMN "seats" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN "showSeats" BOOLEAN NOT NULL DEFAULT true;

-- Buchungen desselben Gruppentermins gehören zusammen
ALTER TABLE "Booking" ADD COLUMN "groupId" TEXT,
ADD COLUMN "calendarBusyUntil" TIMESTAMP(3);

CREATE INDEX "Booking_groupId_idx" ON "Booking"("groupId");
