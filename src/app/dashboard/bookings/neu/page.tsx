import Link from "next/link";
import { EntryForm } from "@/components/entry/EntryForm";
import { WhenField } from "@/components/entry/WhenField";
import { Icon } from "@/components/ui/Icon";
import { WarmLink } from "@/components/ui/WarmLink";
import { durationsOf } from "@/lib/bookable";
import { nowMs } from "@/lib/clock";
import { ANYONE, asksLanguage, enterableTypes, findContact, hostsFor, offeredBy, suggestedTimes } from "@/lib/entry";
import { askedQuestions } from "@/lib/intake";
import { getT, pageTitle } from "@/lib/teamLanguage";
import type { T } from "@/lib/texts/team";
import { instantSchema } from "@/lib/validation";
import { storable } from "@/lib/security/input";
import { accessOf, canManage, requireMember } from "@/lib/session";
import { initialStartTimes, loadEventTypeForTeam } from "@/lib/slots";

export const generateMetadata = pageTitle("Termin eintragen", "Add appointment");

type Search = { /** Kürzel des Meeting-Typs */ typ?: string | string[]; /** Gewählter Gastgeber */ bei?: string | string[]; /** Eintrag eines Kunden, der schon einmal da war */ kunde?: string | string[]; /** Schon gewählte Zeit, z.B. eines Gruppentermins */ start?: string | string[] };
const first = (value?: string | string[]) => storable([value].flat()[0] ?? "");

export default async function EntryPage({ searchParams }: { searchParams: Promise<Search> }) {
  const t = await getT();
  const ctx = await requireMember();
  const { org, user, membership } = ctx;
  const { typ, bei, kunde, start } = await searchParams;
  const [types, contact] = await Promise.all([enterableTypes(org.id, user.id, membership.role), first(kunde) ? findContact(accessOf(ctx), first(kunde)) : null]);
  // Wer schon da war, kommt meistens für dasselbe. Aus dem Stundenplan einer Person heraus geht es um etwas, das sie anbietet.
  const chosen = [first(typ), contact?.booking.eventType.slug].flatMap((slug) => types.find((t) => t.slug === slug) ?? [])[0] ?? types.find((t) => offeredBy(t, first(bei))) ?? types[0];
  const et = chosen && (await loadEventTypeForTeam(org.id, chosen.slug));
  const allowed = et ? hostsFor(et, user.id, membership.role) : [];
  const hosts = et?.mode === "ROUND_ROBIN" && allowed.length > 1 ? et.hosts : [];
  const host = hosts.find((h) => h.userId === first(bei))?.userId;
  const times = et && suggestedTimes(et, allowed, host);
  const now = nowMs();
  const wanted = instantSchema.safeParse(first(start)).data;
  const picked = wanted && wanted.getTime() > now ? wanted : undefined;
  return (
    <div className="space-y-8">
      <div>
        <WarmLink href="/dashboard/bookings" className="link inline-flex items-center gap-1 text-sm">
          <Icon name="left" className="h-4 w-4" />
          {t("Alle Buchungen", "All bookings")}
        </WarmLink>
        <h1 className="page-title mt-3">{t("Termin eintragen", "Add appointment")}</h1>
        <p className="mt-1 text-soft [overflow-wrap:anywhere]">{contact ? t(`Für ${contact.name}`, `For ${contact.name}`) : t("Für Kunden, die anrufen oder vorbeikommen.", "For customers who call or drop by.")}</p>
      </div>
      {et && times ? (
        <EntryForm
          types={types.map(({ slug, active, title }) => ({ slug, title: active ? title : t(`${title} (pausiert)`, `${title} (paused)`) }))}
          choice={{ typ: et.slug, bei: host ?? "" }}
          start={picked?.toISOString()}
          hosts={hosts.map(({ userId, user: { name, email } }) => ({ id: userId, name: userId === user.id ? t(`${name ?? email} (du)`, `${name ?? email} (you)`) : (name ?? email ?? t("Ohne Namen", "No name")) }))}
          withWhom={withWhom(times.hosts.map((h) => h.user), user.id, et.mode === "ROUND_ROBIN", t)}
          contact={contact ? { id: first(kunde), name: contact.name, email: contact.email, company: contact.company, phone: contact.phone } : undefined}
          questions={askedQuestions(et.intake).map((q) => ({ ...q, required: false }))}
          language={asksLanguage(et) ? (contact?.booking.language ?? "DE") : undefined}
        >
          <WhenField
            key={`${et.slug} ${host ?? ""}`}
            query={{ org: org.slug, event: et.slug, team: host ?? ANYONE }}
            durations={durationsOf(et)}
            durationMin={et.durationMin}
            initial={initialStartTimes(times)}
            picked={picked?.getTime()}
            rendered={{ now, timeZone: user.timeZone }}
            repeat={hosts.length && !host ? "hostOpen" : "possible"}
          />
        </EntryForm>
      ) : (
        <div className="card text-soft">
          {canManage(membership.role) ? (
            <p>{t("Zuerst braucht es einen Meeting-Typ mit mindestens einem Gastgeber. ", "First you need a meeting type with at least one host. ")}<Link href="/dashboard/event-types/new" className="link">{t("Meeting-Typ anlegen", "Create meeting type")}</Link></p>
          ) : (
            <p>{t("Du bist noch bei keinem Meeting-Typ als Gastgeber eingetragen. Das können die Admins eurer Organisation ändern.", "You are not a host for any meeting type yet. The admins of your organisation can change that.")}</p>
          )}
        </div>
      )}
    </div>
  );
}

type Person = { id: string; name: string | null; email: string | null };

/** „bei dir“, „bei dir und Ben Koch“ oder „bei Ben Koch oder Clara Voss“ */
function withWhom(people: Person[], ownId: string, anyOfThem: boolean, t: T) {
  const names = people.map((p) => (p.id === ownId ? t("dir", "you") : (p.name ?? p.email ?? t("einem Gastgeber", "a host"))));
  if (names.length > 4) return anyOfThem ? t(`bei einer von ${names.length} Personen im Team`, `with one of ${names.length} people in the team`) : t(`mit ${names.length} Personen aus dem Team`, `with ${names.length} people from the team`);
  return t(`bei ${[names.slice(0, -1).join(", "), names.at(-1)].filter(Boolean).join(anyOfThem ? " oder " : " und ")}`, `with ${[names.slice(0, -1).join(", "), names.at(-1)].filter(Boolean).join(anyOfThem ? " or " : " and ")}`);
}
