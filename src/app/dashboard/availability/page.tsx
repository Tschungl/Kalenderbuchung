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
import { getT, pageTitle } from "@/lib/teamLanguage";
import { dayInZone } from "@/lib/zone";
import { saveNotifications, saveSchedule } from "../actions";

export const generateMetadata = pageTitle("Verfügbarkeit", "Availability");

export default async function AvailabilityPage() {
  const t = await getT();
  const { org, user } = await requireMember();
  const [schedule, absences] = await Promise.all([db.schedule.findUnique({ where: { userId: user.id } }), plannedAbsences(org.id, user.id)]);
  const tz = schedule?.timeZone ?? user.timeZone;
  const today = dayInZone(nowMs(), tz);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-80">
          <h1 className="page-title">{t("Verfügbarkeit", "Availability")}</h1>
          <p className="mt-2 max-w-prose text-soft">
            {t("In diesen Zeiten können Kunden buchen. Belegte Zeiten aus deinem Kalender werden automatisch ausgespart.", "Customers can book during these times. Busy times from your calendar are left out automatically.")}
          </p>
        </div>
        <WarmLink href="/dashboard/abwesenheit" className="btn-secondary">{t("Urlaub oder Krankheit", "Holiday or sick leave")}</WarmLink>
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
        <h2 className="section-title">{t("Benachrichtigungen", "Notifications")}</h2>
        <Switch
          name="notifyBookings"
          label={t("E-Mail bei jeder Änderung", "Email for every change")}
          hint={t("Wenn ein Termin mit dir gebucht, verschoben oder abgesagt wird. Einladungen im Kalender, Erinnerungen und offene Anfragen kommen immer.", "When an appointment with you is booked, rescheduled or cancelled. Calendar invitations, reminders and open requests are always sent.")}
          defaultChecked={user.notifyBookings}
        />
        <SubmitButton className="btn-secondary">{t("Speichern", "Save")}</SubmitButton>
      </ActionForm>
    </div>
  );
}
