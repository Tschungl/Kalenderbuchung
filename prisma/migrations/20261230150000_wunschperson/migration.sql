-- Kunden suchen sich im Team eine Person aus
ALTER TABLE "EventType" ADD COLUMN "hostChoice" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Booking" ADD COLUMN "hostWished" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Negotiation" ADD COLUMN "wishedHostId" TEXT;
