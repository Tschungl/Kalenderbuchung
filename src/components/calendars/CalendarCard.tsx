import { Suspense } from "react";
import { microsoftEnabled } from "@/auth";
import { calendarOverview } from "@/lib/calendar";
import { demoCalendar } from "@/lib/calendarAccounts";
import { CalendarForm } from "./CalendarForm";

/** Verbundene Kalender auf der Verfügbarkeits-Seite. Die Liste kommt live von Google und Outlook und wird nachgereicht. */
export function CalendarCard({ userId }: { userId: string }) {
  return (
    <section id="kalender" aria-labelledby="kalender-titel" className="card scroll-mt-6 space-y-5">
      <div>
        <h2 id="kalender-titel" className="section-title">Kalender</h2>
        <p className="mt-1 max-w-prose text-sm text-soft">Was in den angehakten Kalendern steht, gilt als belegt. Zu diesen Zeiten kann dich niemand buchen.</p>
      </div>
      {demoCalendar() ? (
        <p className="text-sm text-muted">Im Demo-Modus gibt es keine echten Kalender. Belegte Zeiten sind Beispiele.</p>
      ) : (
        <Suspense fallback={<Loading />}>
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

const Loading = () => (
  <div className="space-y-3">
    <p className="sr-only">Kalender werden geladen</p>
    <div className="skeleton h-5 w-56" />
    <div className="skeleton h-10" />
    <div className="skeleton h-10" />
  </div>
);
