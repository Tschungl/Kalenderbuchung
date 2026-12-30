import { Suspense } from "react";
import { microsoftEnabled } from "@/auth";
import { calendarOverview } from "@/lib/calendar";
import { demoCalendar } from "@/lib/calendarAccounts";
import { getT } from "@/lib/teamLanguage";
import type { T } from "@/lib/texts/team";
import { CalendarForm } from "./CalendarForm";

/** Verbundene Kalender auf der Verfügbarkeits-Seite. Die Liste kommt live von Google und Outlook und wird nachgereicht. */
export async function CalendarCard({ userId }: { userId: string }) {
  const t = await getT();
  return (
    <section id="kalender" aria-labelledby="kalender-titel" className="card scroll-mt-6 space-y-5">
      <div>
        <h2 id="kalender-titel" className="section-title">{t("Kalender", "Calendars")}</h2>
        <p className="mt-1 max-w-prose text-sm text-soft">{t("Was in den angehakten Kalendern steht, gilt als belegt. Zu diesen Zeiten kann dich niemand buchen.", "Anything in the ticked calendars counts as busy. No one can book you at these times.")}</p>
      </div>
      {demoCalendar() ? (
        <p className="text-sm text-muted">{t("Im Demo-Modus gibt es keine echten Kalender. Belegte Zeiten sind Beispiele.", "There are no real calendars in demo mode. Busy times are examples.")}</p>
      ) : (
        <Suspense fallback={<Loading t={t} />}>
          <Calendars userId={userId} />
        </Suspense>
      )}
    </section>
  );
}

async function Calendars({ userId }: { userId: string }) {
  const { accounts, target } = await calendarOverview(userId);
  // Kommt ein Konto dazu oder fällt eins weg, beginnt das Formular mit dem neuen Stand
  return <CalendarForm key={accounts.map((a) => a.id).join()} accounts={accounts} target={target} microsoft={microsoftEnabled} />;
}

const Loading = ({ t }: { t: T }) => (
  <div className="space-y-3">
    <p className="sr-only">{t("Kalender werden geladen", "Loading calendars")}</p>
    <div className="skeleton h-5 w-56" />
    <div className="skeleton h-10" />
    <div className="skeleton h-10" />
  </div>
);
