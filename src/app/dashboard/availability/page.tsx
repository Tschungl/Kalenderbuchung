import { CalendarCard } from "@/components/calendars/CalendarCard";
import { ScheduleEditor } from "@/components/dashboard/ScheduleEditor";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { Switch } from "@/components/ui/Switch";
import { WarmLink } from "@/components/ui/WarmLink";
import { plannedAbsences } from "@/lib/absence";
import { absencePath } from "@/lib/absencePlan";
import type { DateOverride, WeeklyHours } from "@/lib/availability";
import { nowMs } from "@/lib/clock";
import { db } from "@/lib/db";
import { groupOverrides } from "@/lib/schedule";
import { requireMember } from "@/lib/session";
import { dayInZone } from "@/lib/zone";
import { saveNotifications, saveSchedule } from "../actions";

export const metadata = { title: "Verfügbarkeit" };

export default async function AvailabilityPage() {
  const { org, user } = await requireMember();
  const [schedule, absences] = await Promise.all([db.schedule.findUnique({ where: { userId: user.id } }), plannedAbsences(org.id, user.id)]);
  const tz = schedule?.timeZone ?? user.timeZone;
  const today = dayInZone(nowMs(), tz);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-80">
          <h1 className="page-title">Verfügbarkeit</h1>
          <p className="mt-2 max-w-prose text-soft">
            In diesen Zeiten können Kunden buchen. Belegte Zeiten aus deinem Kalender werden automatisch ausgespart.
          </p>
        </div>
        <WarmLink href="/dashboard/abwesenheit" className="btn-secondary">Urlaub oder Krankheit</WarmLink>
      </div>
      <ScheduleEditor
        action={saveSchedule}
        timeZone={tz}
        weekly={(schedule?.weekly ?? {}) as WeeklyHours}
        exceptions={groupOverrides((schedule?.overrides ?? []) as DateOverride[], today)}
        holidays={schedule?.holidays ?? null}
        maxPerDay={schedule?.maxPerDay ?? null}
        today={today}
        version={schedule?.updatedAt.toISOString()}
        appointments={absences.filter((a) => a.open > 0).map((a) => ({ ...a.days, open: a.open, href: absencePath(user.id, a.days) }))}
      />
      <CalendarCard userId={user.id} />
      <ActionForm action={saveNotifications} className="card space-y-4">
        <h2 className="section-title">Benachrichtigungen</h2>
        <Switch
          name="notifyBookings"
          label="E-Mail bei jeder Änderung"
          hint="Wenn ein Termin mit dir gebucht, verschoben oder abgesagt wird. Einladungen im Kalender, Erinnerungen und offene Anfragen kommen immer."
          defaultChecked={user.notifyBookings}
        />
        <SubmitButton className="btn-secondary">Speichern</SubmitButton>
      </ActionForm>
    </div>
  );
}
