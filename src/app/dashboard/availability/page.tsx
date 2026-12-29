import { ScheduleEditor } from "@/components/dashboard/ScheduleEditor";
import type { DateOverride, WeeklyHours } from "@/lib/availability";
import { dayInZone } from "@/lib/calendarGrid";
import { nowMs } from "@/lib/clock";
import { db } from "@/lib/db";
import { groupOverrides } from "@/lib/schedule";
import { requireMember } from "@/lib/session";
import { saveSchedule } from "../actions";

export const metadata = { title: "Verfügbarkeit" };

const TIME_ZONES = ["Europe/Berlin", "Europe/Vienna", "Europe/Zurich", "Europe/London", "America/New_York", "UTC"];

export default async function AvailabilityPage() {
  const { user } = await requireMember();
  const schedule = await db.schedule.findUnique({ where: { userId: user.id } });
  const tz = schedule?.timeZone ?? user.timeZone;
  const today = dayInZone(nowMs(), tz);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">Verfügbarkeit</h1>
        <p className="mt-2 max-w-prose text-soft">
          In diesen Zeiten können Kunden buchen. Belegte Zeiten aus deinem Kalender werden automatisch ausgespart.
        </p>
      </div>
      <ScheduleEditor
        action={saveSchedule}
        timeZone={tz}
        timeZones={TIME_ZONES.includes(tz) ? TIME_ZONES : [tz, ...TIME_ZONES]}
        weekly={(schedule?.weekly ?? {}) as WeeklyHours}
        exceptions={groupOverrides((schedule?.overrides ?? []) as DateOverride[], today)}
        today={today}
      />
    </div>
  );
}
