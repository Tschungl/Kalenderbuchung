import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AbsencePeriod } from "@/components/dashboard/AbsencePeriod";
import { AbsencePlan } from "@/components/dashboard/AbsencePlan";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { Avatar } from "@/components/ui/Avatar";
import { Icon } from "@/components/ui/Icon";
import { WarmLink } from "@/components/ui/WarmLink";
import { absentPerson, casesDuring, isBlocked, isBookable, mayBlock, nameOf, plannedAbsences, todayOf, type Person } from "@/lib/absence";
import { absencePath, periodText, readDays, type Days } from "@/lib/absencePlan";
import { formatDay, formatPeriod } from "@/lib/calendarGrid";
import { db } from "@/lib/db";
import { storable } from "@/lib/security/input";
import { canManage, requireMember } from "@/lib/session";
import { dayInZone, formatTime } from "@/lib/zone";
import { endAbsence, saveAbsence } from "../actions";

export const metadata = { title: "Urlaub und Krankheit" };

type Search = { person?: string; von?: string; bis?: string; sperren?: string };

/** Alle Termine einer Zeit, in der jemand nicht da ist, auf einmal regeln. Die Links dorthin baut absencePath. */
export default async function AbsencePage({ searchParams }: { searchParams: Promise<Search> }) {
  const { org, user, membership } = await requireMember();
  const manager = canManage(membership.role);
  const params = await searchParams;
  const [person, team, planned] = await Promise.all([
    absentPerson({ organizationId: org.id, userId: user.id, manager }, storable(String(params.person ?? ""))),
    manager ? db.user.findMany({ where: { memberships: { some: { organizationId: org.id } } }, select: { id: true, name: true, email: true }, orderBy: { name: "asc" } }) : [],
    plannedAbsences(org.id, manager ? undefined : user.id),
  ]);
  if (!person) notFound();
  const today = todayOf(person);
  const days = readDays(params.von, params.bis, today);
  const self = person.id === user.id;
  const others = planned.filter((a) => !(a.person.id === person.id && a.days.from === days?.from && a.days.to === days.to));
  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="page-title">Urlaub und Krankheit</h1>
        <p className="mt-2 max-w-prose text-soft">
          {manager ? "Ist jemand nicht da, regelst du hier alle Termine dieser Zeit auf einmal" : "Bist du nicht da, regelst du hier alle Termine dieser Zeit auf einmal"} und verhinderst neue Buchungen.
        </p>
      </div>
      <AbsencePeriod key={`${person.id} ${days?.from} ${days?.to}`} people={team.length > 1 ? team.map((p) => ({ id: p.id, name: nameOf(p) })) : []} person={person.id} from={days?.from ?? today} to={days?.to ?? today} today={today} />
      {!days && (params.von || params.bis) && <p role="alert" className="text-sm font-medium text-bad">Bitte wähle einen Zeitraum ab heute, höchstens ein Jahr.</p>}
      {days && (
        <section className="space-y-6">
          <h2 className="section-title">{self ? "Deine Termine" : `Termine von ${nameOf(person)}`} {periodText(days)}</h2>
          {isBlocked(person, days) && <Blocked person={person} days={days} self={self} mayEnd={mayBlock(person, user.id)} />}
          <Suspense key={`${person.id} ${days.from} ${days.to}`} fallback={<p className="card text-soft">Einen Moment, die Kalender im Team werden abgefragt…</p>}>
            <Plan organizationId={org.id} person={person} days={days} viewer={user} blockFirst={params.sperren !== "nein"} />
          </Suspense>
        </section>
      )}
      {others.length > 0 && (
        <section className="space-y-3">
          <h2 className="section-title">Schon eingetragen</h2>
          <ul className="card divide-y divide-line p-0">
            {others.map((a) => (
              <li key={`${a.person.id} ${a.days.from}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 text-sm">
                {manager && <Avatar name={a.person.name} />}
                <p className="min-w-0 flex-1 basis-48 [overflow-wrap:anywhere]">
                  {manager && <span className="block font-semibold">{a.person.name}</span>}
                  <span className={manager ? "text-soft" : "font-semibold"}>{formatPeriod(a.days.from, a.days.to)}</span>
                </p>
                <WarmLink href={absencePath(a.person.id, a.days)} className="link">{a.open === 0 ? "Ansehen" : a.open === 1 ? "Ein Termin offen" : `${a.open} Termine offen`}</WarmLink>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Blocked({ person, days, self, mayEnd }: { person: Person; days: Days; self: boolean; mayEnd: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-2xl bg-good-wash p-5 text-sm">
      <p className="flex min-w-56 flex-1 items-start gap-2 font-medium">
        <Icon name="check" className="h-5 w-5 text-good" />
        Neue Buchungen {self ? "mit dir" : `mit ${nameOf(person)}`} sind in dieser Zeit gesperrt.
      </p>
      {mayEnd && (
        <ActionForm action={endAbsence}>
          <input type="hidden" name="person" value={person.id} />
          <input type="hidden" name="von" value={days.from} />
          <input type="hidden" name="bis" value={days.to} />
          <SubmitButton className="btn-secondary btn-sm" busy="Einen Moment…">Wieder freigeben</SubmitButton>
        </ActionForm>
      )}
    </div>
  );
}

async function Plan({ organizationId, person, days, viewer, blockFirst }: { organizationId: string; person: Person; days: Days; viewer: { id: string; timeZone: string }; blockFirst: boolean }) {
  const { cases, total } = await casesDuring(organizationId, person, days);
  const { timeZone } = viewer;
  const self = person.id === viewer.id;
  const byDay = Map.groupBy(cases, (c) => dayInZone(c.start, timeZone));
  const open = isBookable(person) && !isBlocked(person, days);
  const block = open && mayBlock(person, viewer.id) ? { checked: blockFirst, hint: `Kunden sehen dann keine freien Zeiten mit ${self ? "dir" : nameOf(person)}.` } : undefined;
  return (
    <>
      {total === 0 && <p className="card text-soft">In dieser Zeit {self ? "hast du" : `hat ${nameOf(person)}`} keine Termine.</p>}
      {total > cases.length && <p className="text-sm text-soft">Hier stehen die nächsten {cases.length} von {total} Terminen. Die übrigen kommen danach dran.</p>}
      {open && !block && <p className="text-sm text-soft">Neue Buchungen in dieser Zeit kann nur {nameOf(person)} selbst sperren, unter Verfügbarkeit.</p>}
      <AbsencePlan
        action={saveAbsence}
        person={person.id}
        days={days}
        block={block}
        plan={[...byDay].map(([day, cases]) => ({ day, title: formatDay(day), cases: cases.map((c) => ({ ...c, time: `${formatTime(c.start, timeZone)} – ${formatTime(c.end, timeZone)}` })) }))}
      />
    </>
  );
}
