import { Suspense, type CSSProperties } from "react";
import { Avatar } from "@/components/ui/Avatar";
import { Icon } from "@/components/ui/Icon";
import { WarmLink } from "@/components/ui/WarmLink";
import { mergeSpans, workingSpans } from "@/lib/availability";
import { absencePath } from "@/lib/absencePlan";
import type { Access } from "@/lib/bookingFilter";
import { getBusyCached } from "@/lib/busyCache";
import { CONNECTION, connectionOf } from "@/lib/calendarAccounts";
import { addDays, formatDay, formatPeriod, shortWeekday, weekNumber } from "@/lib/calendarGrid";
import { nowMs } from "@/lib/clock";
import { db } from "@/lib/db";
import { cutOut } from "@/lib/ignoredEvent";
import { workingHours } from "@/lib/slots";
import { getT } from "@/lib/teamLanguage";
import { both, type Both, type T } from "@/lib/texts/team";
import { appointmentsBetween, dayOff, type WeekAppointment } from "@/lib/week";
import { hoursFor, partOfDay, readWeek, sideBySide, type Block, type Placed } from "@/lib/weekLayout";
import { dayInZone, formatTime, instantInZone } from "@/lib/zone";
import { FreeSpace } from "./FreeSpace";
import { FromToday } from "./FromToday";
import { NowLine } from "./NowLine";

const style = (values: Record<`--${string}`, number | string> & CSSProperties) => values as CSSProperties;

/** Wie viel Text in den Stundenplan passt, hängt von der Länge des Termins ab */
const roomFor = (minutes: number) => (minutes < 40 ? "is-tiny" : minutes < 60 ? "is-short" : "");
/** So viele Termine stehen in der Teamansicht pro Person und Tag */
const PER_CELL = 4;
/** Lange Arbeitszeiten machen den Stundenplan nicht unnötig hoch. Termine sind immer zu sehen. */
const [EARLY, LATE] = [6 * 60, 22 * 60];

type Period = { days: string[]; from: Date; to: Date; timeZone: string; today: string; now: number };

const loadPeople = (organizationId: string, only?: string[]) =>
  db.user.findMany({
    where: { ...(only ? { id: { in: only } } : { memberships: { some: { organizationId } } }) },
    select: { id: true, name: true, email: true, timeZone: true, schedule: true, ...CONNECTION },
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
type Person = Awaited<ReturnType<typeof loadPeople>>[number];
const nameOf = (person: { name: string | null; email: string | null }) => person.name ?? person.email ?? "–";

type Props = {
  access: Access;
  /** Nur diese Person, sonst das ganze Team */
  host?: string;
  /** Aus der Adresszeile: irgendein Tag der gewünschten Woche */
  day: unknown;
  viewer: { id: string; timeZone: string };
  /** Darf auch sehen, wann andere im Kalender belegt sind */
  manager: boolean;
  link: (change: { ab?: string; host?: string }) => string;
};

/** Termine einer Woche, für eine Person als Stundenplan und fürs Team als Tafel */
export async function Week({ access, host, day, viewer, manager, link }: Props) {
  const t = await getT();
  const { timeZone } = viewer;
  const now = nowMs();
  const today = dayInZone(now, timeZone);
  const monday = readWeek(day, today);
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const [from, to] = [new Date(instantInZone(monday, "00:00", timeZone)), new Date(instantInZone(addDays(monday, 7), "00:00", timeZone))];
  const [appointments, members] = await Promise.all([appointmentsBetween(access, host, from, to, t), loadPeople(access.organizationId, host ? [host] : undefined)]);
  const period: Period = { days, from, to, timeZone, today, now };
  const thisWeek = days.includes(today);
  const sunday = days[6];
  return (
    <div className="space-y-4">
      <nav aria-label={t("Woche", "Week")} className="flex flex-wrap items-center gap-2">
        <WarmLink href={link({ ab: addDays(monday, -7) })} className="btn-secondary px-2.5" aria-label={t("Woche davor", "Previous week")} title={t("Woche davor", "Previous week")}><Icon name="left" /></WarmLink>
        <WarmLink href={link({ ab: undefined })} aria-current={thisWeek ? "date" : undefined} className="btn-secondary">{t("Heute", "Today")}</WarmLink>
        <WarmLink href={link({ ab: addDays(monday, 7) })} className="btn-secondary px-2.5" aria-label={t("Woche danach", "Next week")} title={t("Woche danach", "Next week")}><Icon name="right" /></WarmLink>
        <h2 className="section-title ml-1">
          {formatPeriod(monday, sunday, t.locale)}{sunday.slice(0, 4) === monday.slice(0, 4) && ` ${monday.slice(0, 4)}`}
          <span className="ml-2 text-sm font-medium text-muted">{t("KW ", "Week ")}{weekNumber(monday)}</span>
        </h2>
        {sunday >= today && (manager || !host || host === viewer.id) && (
          <WarmLink href={host ? absencePath(host, { from: monday < today ? today : monday, to: days[4] < today ? sunday : days[4] }) : "/dashboard/abwesenheit"} className="btn-secondary ml-auto">
            {host === viewer.id ? t("Nicht da?", "Away?") : t("Jemand nicht da?", "Someone away?")}
          </WarmLink>
        )}
      </nav>
      {host ? (
        members[0] && <PersonWeek person={members[0]} appointments={appointments} period={period} insight={manager || host === viewer.id} />
      ) : (
        <TeamWeek people={await withFormer(members, appointments)} appointments={appointments} period={period} link={link} />
      )}
    </div>
  );
}

/** Wer nicht mehr im Team ist, aber noch Termine hat, steht auch auf der Tafel. Sonst fehlten sie dort. */
async function withFormer(people: Person[], appointments: WeekAppointment[]) {
  const known = new Set(people.map((p) => p.id));
  const others = [...new Set(appointments.flatMap((a) => a.hostIds))].filter((id) => !known.has(id));
  return others.length ? [...people, ...(await loadPeople("", others))] : people;
}

/** Schon vorbei, solange die laufende Woche zu sehen ist */
const isPast = (day: string, { days, today }: Period) => day < today && days.includes(today);

/** Samstag und Sonntag nehmen nur Platz weg, wenn dort nichts ist */
const withoutQuietWeekend = (days: string[], busy: (day: string) => boolean) => days.slice(0, busy(days[6]) ? 7 : busy(days[5]) ? 6 : 5);

async function DayTitle({ day, today, note, className = "lg:min-h-13", style }: { day: string; today: string; note?: string | null; className?: string; style?: CSSProperties }) {
  const t = await getT();
  const isToday = day === today;
  return (
    <h3 style={style} aria-current={isToday ? "date" : undefined} className={`flex items-baseline gap-x-2 px-5 pt-3 font-semibold lg:sticky lg:top-0 lg:z-10 lg:flex-col lg:items-center lg:border-b lg:border-line lg:bg-surface lg:px-1 lg:pt-2 ${isToday ? "text-accent-text" : ""} ${className}`}>
      <span className="lg:sr-only">{isToday && t("Heute, ", "Today, ")}{formatDay(day, t.locale)}</span>
      <span aria-hidden className={`max-lg:hidden ${isToday ? "rounded-full bg-accent px-2.5 text-on-accent" : ""}`}>{shortWeekday(day, t.locale)} {Number(day.slice(8))}{t(".", "")}</span>
      {note && <span className="max-w-full truncate text-xs font-medium text-muted" title={note}>{note}</span>}
    </h3>
  );
}

const STATE_LABEL: Record<WeekAppointment["state"], Both | undefined> = { fest: undefined, angefragt: both("noch nicht bestätigt", "not confirmed yet"), geloescht: both("im Kalender gelöscht", "deleted in the calendar"), abgelehnt: both("vom Kunden im Kalender abgesagt", "cancelled by the customer in their calendar") };
const stateOf = (a: WeekAppointment, now: number) => (a.end <= now && a.state === "fest" ? "vorbei" : a.state);
const timesOf = ({ start, end }: Block, timeZone: string) => `${formatTime(start, timeZone)} – ${formatTime(end, timeZone)}`;

// ---------- Eine Person ----------

/** `insight`: Wer die Woche ansieht, darf für diese Person Termine eintragen und sehen, wann sie sonst noch belegt ist. */
async function PersonWeek({ person, appointments, period, insight }: { person: Person; appointments: WeekAppointment[]; period: Period; insight: boolean }) {
  const t = await getT();
  const { from, to, timeZone, today, now } = period;
  const working = mergeSpans(workingSpans(workingHours(person, from, to), from.getTime(), to.getTime()));
  const all = period.days.map((day) => ({
    day,
    note: dayOff(person.schedule, day),
    open: working.flatMap(([start, end]) => partOfDay({ start, end }, day, timeZone) ?? []),
    entries: sideBySide(appointments.flatMap((appointment) => ({ appointment, ...(partOfDay(appointment, day, timeZone) ?? { start: -1, end: -1 }) })).filter((e) => e.start >= 0)),
  }));
  const shown = withoutQuietWeekend(period.days, (day) => day === today || all.some((d) => d.day === day && (d.entries.length > 0 || d.open.length > 0)));
  const plan = all.filter((d) => shown.includes(d.day));
  const hours = hoursFor(plan.flatMap((d) => [...d.entries, ...d.open.map((o) => ({ start: Math.max(EARLY, o.start), end: Math.min(LATE, o.end) })).filter((o) => o.end > o.start)]));
  const busy = insight && connectionOf(person).state === "ok" ? otherBusy(person.id, period, appointments) : null;
  return (
    <>
      <div className="card overflow-clip p-0">
        <FromToday hasPast={isPast(plan[0].day, period)} className="week max-lg:divide-y max-lg:divide-line" style={style({ "--days": plan.length, "--from": hours.from, "--hours": hours.to - hours.from })}>
          <div aria-hidden className="relative mt-13 max-lg:hidden">
            {Array.from({ length: hours.to - hours.from - 1 }, (_, i) => hours.from + i + 1).map((hour) => (
              <span key={hour} className="week-hour right-2 -translate-y-1/2 text-xs tabular-nums text-muted" style={style({ "--start": hour * 60 })}>{String(hour).padStart(2, "0")}:00</span>
            ))}
          </div>
          {plan.map(({ day, note, open, entries }) => (
            <section key={day} data-past={isPast(day, period) || undefined} className="max-lg:pb-3 lg:border-l lg:border-line">
              <DayTitle day={day} today={today} note={t(note ?? undefined)} />
              {entries.length === 0 && <p className="px-5 text-sm text-muted lg:sr-only">{t("Keine Termine", "No appointments")}</p>}
              <ol className="week-plan">
                {open.map((o) => (
                  <li key={o.start} aria-hidden className="week-open max-lg:hidden" style={style({ "--start": o.start, "--end": o.end })} />
                ))}
                {insight && day >= today && <FreeSpace day={day} from={hours.from} hours={hours.to - hours.from} timeZone={timeZone} now={now} host={person.id} />}
                {entries.map(({ appointment, ...place }) => <Entry key={appointment.id} t={t} appointment={appointment} place={place} timeZone={timeZone} now={now} />)}
                {busy && <Suspense fallback={null}><BusyOnDay busy={busy} day={day} timeZone={timeZone} /></Suspense>}
                {day === today && <NowLine now={now} timeZone={timeZone} />}
              </ol>
            </section>
          ))}
        </FromToday>
      </div>
      {busy && <Suspense fallback={null}><BusyLegend busy={busy} /></Suspense>}
    </>
  );
}

function Entry({ t, appointment: a, place, timeZone, now }: { t: T; appointment: WeekAppointment; place: Block & Placed; timeZone: string; now: number }) {
  const label = t(STATE_LABEL[a.state]);
  const time = timesOf(a, timeZone);
  return (
    <li style={style({ "--start": place.start, "--end": place.end, "--lane": place.lane, "--lanes": place.lanes })}>
      <WarmLink href={a.href} className={`week-entry ${roomFor(place.end - place.start)}`} data-state={stateOf(a, now)} title={[time, a.name, a.about, label].filter(Boolean).join(", ")}>
        <span className="week-time">{formatTime(a.start, timeZone)}<span className="week-end"> – {formatTime(a.end, timeZone)}</span></span>{" "}
        <strong>{a.name}</strong>{" "}
        <span className="week-about">{a.about}{label && <span className="font-medium text-warn"> · {label}</span>}</span>
      </WarmLink>
    </li>
  );
}

type Busy = Promise<Block[] | null>;

/** Wann die Person sonst noch belegt ist, ohne die Termine, die schon dastehen. `null`: Der Kalender antwortet nicht. */
async function otherBusy(userId: string, { from, to }: Period, appointments: WeekAppointment[]): Busy {
  try {
    const busy = appointments.reduce((rest, a) => cutOut(rest, { start: new Date(a.start), end: new Date(a.end) }), await getBusyCached(userId, from, to));
    return mergeSpans(busy.map((b) => [b.start.getTime(), b.end.getTime()])).map(([start, end]) => ({ start, end }));
  } catch (err) {
    console.error(`[woche] Kalender-Abfrage für ${userId} fehlgeschlagen`, err);
    return null;
  }
}

async function BusyOnDay({ busy, day, timeZone }: { busy: Busy; day: string; timeZone: string }) {
  const t = await getT();
  return (await busy)?.flatMap((b) => {
    const block = partOfDay(b, day, timeZone);
    if (!block) return [];
    const time = timesOf(b, timeZone);
    return (
      <li key={b.start} className="week-busy" style={style({ "--start": block.start, "--end": block.end, "--lane": 0, "--lanes": 1 })}>
        <span className="week-entry" title={t(`${time}, im Kalender belegt`, `${time}, busy in the calendar`)}>
          <span className="week-time lg:sr-only">{time}</span>
          <span className="text-muted lg:sr-only">{t("Im Kalender belegt", "Busy in the calendar")}</span>
        </span>
      </li>
    );
  });
}

async function BusyLegend({ busy }: { busy: Busy }) {
  const t = await getT();
  const found = await busy;
  if (!found) return <p className="hint">{t("Der Kalender antwortet gerade nicht. Andere Termine daraus fehlen hier.", "The calendar is not responding at the moment. Other appointments from it are missing here.")}</p>;
  return found.length > 0 && <p className="hint max-lg:hidden">{t("Schraffiert ist, was sonst noch im Kalender steht. Zu diesen Zeiten kann niemand buchen.", "The hatched areas show what else is in the calendar. No one can book at these times.")}</p>;
}

// ---------- Das ganze Team ----------

async function TeamWeek({ people, appointments, period, link }: { people: Person[]; appointments: WeekAppointment[]; period: Period; link: Props["link"] }) {
  const t = await getT();
  const { timeZone, today, now } = period;
  const cells = new Map<string, WeekAppointment[]>();
  const onDay = (a: WeekAppointment) => period.days.filter((day) => partOfDay(a, day, timeZone));
  for (const a of appointments) for (const day of onDay(a)) for (const id of a.hostIds) cells.set(`${id} ${day}`, [...(cells.get(`${id} ${day}`) ?? []), a]);
  const shown = withoutQuietWeekend(period.days, (day) => day === today || people.some((p) => cells.has(`${p.id} ${day}`)));
  return (
    <div className="card overflow-clip p-0">
      <FromToday hasPast={isPast(shown[0], period)} className="team-week max-lg:divide-y max-lg:divide-line" style={style({ "--days": shown.length })}>
        <div aria-hidden className="max-lg:hidden" />
        {people.map((p, row) => (
          <WarmLink key={p.id} href={link({ host: p.id, ab: period.days[0] })} style={{ gridRow: row + 2, gridColumn: 1 }} className="flex items-center gap-2 border-t border-line px-3 py-2 text-sm font-semibold hover:bg-accent-wash max-lg:hidden" title={t(`Woche von ${nameOf(p)}`, `Week of ${nameOf(p)}`)}>
            <Avatar name={nameOf(p)} />
            <span className="line-clamp-2 min-w-0 [overflow-wrap:anywhere]">{nameOf(p)}</span>
          </WarmLink>
        ))}
        {shown.map((day, column) => (
          <section key={day} data-past={isPast(day, period) || undefined} className="max-lg:pb-3 lg:contents">
            <DayTitle day={day} today={today} className="lg:min-h-10" style={{ gridRow: 1, gridColumn: column + 2 }} />
            {!people.some((p) => cells.has(`${p.id} ${day}`)) && <p className="px-5 text-sm text-muted lg:sr-only">{t("Keine Termine", "No appointments")}</p>}
            {people.map((p, row) => {
              const own = cells.get(`${p.id} ${day}`) ?? [];
              const note = dayOff(p.schedule, day);
              return (
                <div key={p.id} style={{ gridRow: row + 2, gridColumn: column + 2 }} className={`min-w-0 space-y-1 max-lg:px-5 max-lg:pt-2 lg:border-l lg:border-t lg:border-line lg:p-1.5 ${day === today ? "lg:bg-accent-wash/40" : ""} ${own.length || note ? "" : "max-lg:hidden"}`}>
                  <p className="text-sm lg:sr-only">
                    <WarmLink href={link({ host: p.id, ab: period.days[0] })} className="font-semibold hover:underline">{nameOf(p)}</WarmLink>
                  </p>
                  {note && <p className="text-xs font-medium text-muted lg:px-1">{t(note)}</p>}
                  {own.slice(0, own.length > PER_CELL ? PER_CELL - 1 : PER_CELL).map((a) => <Chip key={a.id} t={t} appointment={a} timeZone={timeZone} now={now} />)}
                  {own.length > PER_CELL && (
                    <WarmLink href={link({ host: p.id, ab: period.days[0] })} className="link block px-1 text-xs">
                      {own.length - PER_CELL + 1}{t(" weitere", " more")}
                    </WarmLink>
                  )}
                </div>
              );
            })}
          </section>
        ))}
      </FromToday>
    </div>
  );
}

function Chip({ t, appointment: a, timeZone, now }: { t: T; appointment: WeekAppointment; timeZone: string; now: number }) {
  const label = t(STATE_LABEL[a.state]);
  return (
    <WarmLink href={a.href} className="week-chip" data-state={stateOf(a, now)} title={[timesOf(a, timeZone), a.name, a.about, label].filter(Boolean).join(", ")}>
      <span className="tabular-nums">{formatTime(a.start, timeZone)}</span> <strong className="font-semibold">{a.name}</strong>
      {label && <span className="sr-only">, {label}</span>}
    </WarmLink>
  );
}
