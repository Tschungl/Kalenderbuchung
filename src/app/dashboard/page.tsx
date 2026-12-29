import Link from "next/link";
import { BookingRow, groupBookingsByDay } from "@/components/dashboard/BookingRow";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { CopyButton } from "@/components/ui/CopyButton";
import { Icon } from "@/components/ui/Icon";
import { WarmLink } from "@/components/ui/WarmLink";
import { bookingPageUrl } from "@/lib/appUrl";
import { earliestStart } from "@/lib/availability";
import { db } from "@/lib/db";
import { failedJobs } from "@/lib/jobs";
import { mailEnabled } from "@/lib/mail";
import { canManage, requireMember } from "@/lib/session";
import { settleJob, toggleEventType } from "./actions";

export const metadata = { title: "Übersicht" };

const MODE_LABEL = { SINGLE: "Einzeln", COLLECTIVE: "Alle zusammen", ROUND_ROBIN: "Reihum im Team" } as const;

export default async function OverviewPage() {
  const { org, user, membership } = await requireMember();
  const manager = canManage(membership.role);
  const now = new Date();
  const [eventTypes, next, failed] = await Promise.all([
    db.eventType.findMany({
      where: { organizationId: org.id, archivedAt: null },
      include: { hosts: { select: { user: { select: { name: true, email: true } } } } },
      orderBy: { createdAt: "asc" },
    }),
    db.booking.findMany({
      where: {
        organizationId: org.id,
        OR: [{ hostId: user.id }, { coHostIds: { has: user.id } }],
        status: "CONFIRMED",
        startTime: { gte: earliestStart(now) },
        endTime: { gte: now },
      },
      include: { attendees: true, eventType: { select: { title: true } }, host: { select: { name: true, email: true } } },
      orderBy: { startTime: "asc" },
      take: 4,
    }),
    manager ? failedJobs(org.id) : [],
  ]);
  return (
    <div className="space-y-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title">Übersicht</h1>
        <CopyButton value={bookingPageUrl(org)} label="Link zur Buchungsseite kopieren" className="btn-secondary" />
      </div>

      {manager && !mailEnabled() && (
        <p className="rounded-xl bg-warn-wash p-4 text-sm text-warn">
          Auf diesem Server ist kein E-Mail-Versand eingerichtet. Kunden bekommen deshalb keine Bestätigungen und Erinnerungen,
          nur die Einladung aus dem Kalender. Zum Einrichten SMTP_HOST und die zugehörigen Werte setzen.
        </p>
      )}

      {failed.length > 0 && (
        <section className="rounded-2xl bg-warn-wash p-5">
          <h2 className="section-title">Das hat trotz mehrerer Versuche nicht geklappt</h2>
          <ul className="mt-3 divide-y divide-line-strong/50">
            {failed.map((job) => (
              <li key={job.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 text-sm">
                <div className="min-w-56 flex-1">
                  <p className="font-medium break-words">{job.text}</p>
                  {job.error && <p className="text-muted break-words">{job.error}</p>}
                </div>
                <ActionForm action={settleJob} hideMessage className="flex gap-2">
                  <input type="hidden" name="id" value={job.id} />
                  <SubmitButton name="step" value="retry" className="btn-secondary btn-sm">Noch einmal versuchen</SubmitButton>
                  <SubmitButton name="step" value="done" className="btn-secondary btn-sm">Erledigt</SubmitButton>
                </ActionForm>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <div className="mb-3 flex items-baseline justify-between">
          <h2 className="section-title">Deine nächsten Termine</h2>
          <WarmLink href="/dashboard/bookings" className="link text-sm">Alle Buchungen</WarmLink>
        </div>
        <div className="card p-0">
          {groupBookingsByDay(next, user.timeZone).map((g) => (
            <div key={g.day} className="border-line [&+&]:border-t">
              <p className="px-5 pt-4 text-sm font-semibold text-muted">{g.label}</p>
              {g.bookings.map((b) => (
                <BookingRow key={b.id} booking={b} timeZone={user.timeZone} />
              ))}
            </div>
          ))}
          {next.length === 0 && (
            <p className="px-5 py-6 text-soft">Noch keine Termine. Teile den Link zu deiner Buchungsseite, dann können Kunden direkt buchen.</p>
          )}
        </div>
      </section>

      <section>
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="section-title">Meeting-Typen</h2>
          {manager && (
            <Link href="/dashboard/event-types/new" className="btn">
              <Icon name="plus" className="h-4 w-4" />
              Neuer Meeting-Typ
            </Link>
          )}
        </div>
        <ul className="card divide-y divide-line p-0">
          {eventTypes.map((et) => (
            <li key={et.id} className="flex flex-wrap items-center gap-x-5 gap-y-3 px-5 py-4">
              <span className={`grid h-12 w-12 shrink-0 place-content-center rounded-xl text-center ${et.active ? "bg-accent-wash text-accent-text" : "bg-raised text-muted"}`}>
                <span className="font-bold leading-none tabular-nums">{et.durationMin}</span>
                <span className="text-[0.6875rem] font-medium">Min.</span>
              </span>
              <div className="min-w-48 flex-1">
                <p className="font-semibold">
                  {manager ? <WarmLink href={`/dashboard/event-types/${et.id}`} className="hover:underline">{et.title}</WarmLink> : et.title}
                  {!et.active && <span className="badge ml-2 bg-raised text-soft">ausgeblendet</span>}
                </p>
                <p className="text-sm text-muted">
                  {MODE_LABEL[et.mode]} · {et.hosts.map((h) => h.user.name ?? h.user.email).join(", ")}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {et.active && <CopyButton value={bookingPageUrl(org, et.slug)} label="Link kopieren" />}
                {et.active && (
                  <Link href={`/${org.slug}/${et.slug}`} target="_blank" className="btn-secondary btn-sm">Ansehen</Link>
                )}
                {manager && (
                  <>
                    <WarmLink href={`/dashboard/event-types/${et.id}`} className="btn-secondary btn-sm">Bearbeiten</WarmLink>
                    <ActionForm action={toggleEventType.bind(null, et.id)} hideMessage>
                      <SubmitButton className="btn-secondary btn-sm">{et.active ? "Ausblenden" : "Einblenden"}</SubmitButton>
                    </ActionForm>
                  </>
                )}
              </div>
            </li>
          ))}
          {eventTypes.length === 0 && <li className="px-5 py-6 text-soft">Lege deinen ersten Meeting-Typ an, damit Kunden buchen können.</li>}
        </ul>
      </section>
    </div>
  );
}
