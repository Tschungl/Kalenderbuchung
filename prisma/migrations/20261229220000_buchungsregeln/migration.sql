-- AlterTable
ALTER TABLE "EventType" ADD COLUMN     "changeNoticeMin" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "listed" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "maxPerDay" INTEGER,
ADD COLUMN     "maxPerWeek" INTEGER;

-- AlterTable
ALTER TABLE "Schedule" ADD COLUMN     "maxPerDay" INTEGER;
