"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { optionalInt, parseEventTypeForm, parseJson } from "@/lib/eventTypeForm";
import { UserError, formAction } from "@/lib/formAction";
import { HOLIDAY_REGIONS } from "@/lib/holidays";
import { cancelBooking } from "@/lib/booking";
import { enterBooking, moveBooking } from "@/lib/entry";
import { findAppointment } from "@/lib/bookingEffects";
import { keepWithoutEntry, putBack } from "@/lib/calendarSync";
import { groupPath } from "@/lib/group";
import { cancelGroup } from "@/lib/groupActions";
import { handOver } from "@/lib/handover";
import { retryJob } from "@/lib/jobs";
import { setNoShow } from "@/lib/noShow";
import { take } from "@/lib/security/rateLimit";
import { accessOf, mayEdit, requireManager, requireMember } from "@/lib/session";
import type { DateOverride, WeeklyHours } from "@/lib/availability";
import { ScheduleError, checkWeekly, expandExceptions } from "@/lib/schedule";

/** Lehnt Personen ab, die nicht (mehr) zur Organisation gehören */
async function checkHosts(orgId: string, hosts: { userId: string }[]) {
  const ids = hosts.map((h) => h.userId);
  const found = await db.membership.count({ where: { organizationId: orgId, userId: { in: ids } } });
  if (found !== new Set(ids).size) throw new UserError("Eine der gewählten Personen ist nicht mehr im Team. Lade die Seite bitte neu.");
}

async function checkSlug(orgId: string, slug: string, ownId?: string) {
  const taken = await db.eventType.findFirst({ where: { organizationId: orgId, slug, id: ownId ? { not: ownId } : undefined }, select: { id: true } });
  if (taken) throw new UserError(`Die Adresse „${slug}“ gehört schon zu einem anderen Meeting-Typ.`);
}

export const createEventType = formAction(async (formData: FormData) => {
  const { org } = await requireManager();
  const { data, hosts } = parseEventTypeForm(formData);
  await checkHosts(org.id, hosts);
  await checkSlug(org.id, data.slug);
  await db.eventType.create({ data: { ...data, organizationId: org.id, hosts: { create: hosts } } });
  revalidatePath("/dashboard");
  redirect("/dashboard");
});

export const updateEventType = formAction(async (id: string, formData: FormData) => {
  const { org } = await requireManager();
  const existing = await db.eventType.findFirst({ where: { id, organizationId: org.id, archivedAt: null }, select: { id: true } });
  if (!existing) throw new UserError("Diesen Meeting-Typ gibt es nicht mehr.");
  const { data, hosts } = parseEventTypeForm(formData);
  await checkHosts(org.id, hosts);
  await checkSlug(org.id, data.slug, id);
  await db.$transaction([
    db.eventType.update({ where: { id }, data }),
    db.eventTypeHost.deleteMany({ where: { eventTypeId: id, userId: { notIn: hosts.map((h) => h.userId) } } }),
    ...hosts.map((host) =>
      db.eventTypeHost.upsert({
        where: { eventTypeId_userId: { eventTypeId: id, userId: host.userId } },
        create: { eventTypeId: id, ...host },
        update: host,
      }),
    ),
  ]);
  revalidatePath("/dashboard", "layout");
  return "Gespeichert";
});

/** Legt eine pausierte Kopie an und öffnet sie zum Bearbeiten */
export const duplicateEventType = formAction(async (id: string, _formData: FormData) => {
  const { org } = await requireManager();
  const original = await db.eventType.findFirst({
    where: { id, organizationId: org.id, archivedAt: null },
    omit: { id: true, createdAt: true, archivedAt: true },
    include: { hosts: { orderBy: { id: "asc" }, select: { userId: true, required: true, weight: true } } },
  });
  if (!original) throw new UserError("Diesen Meeting-Typ gibt es nicht mehr.");
  const slugs = new Set((await db.eventType.findMany({ where: { organizationId: org.id }, select: { slug: true } })).map((e) => e.slug));
  const base = `${original.slug.slice(0, 32)}-kopie`;
  let slug = base;
  for (let n = 2; slugs.has(slug); n++) slug = `${base}-${n}`;
  const copy = await db.eventType.create({
    data: {
      ...original,
      title: `${original.title.slice(0, 110)} (Kopie)`,
      slug,
      active: false,
      hours: original.hours ?? undefined,
      negotiation: original.negotiation ?? undefined,
      intake: original.intake ?? undefined,
      followUp: original.followUp ?? undefined,
      hosts: { create: original.hosts },
    },
  });
  revalidatePath("/dashboard");
  redirect(`/dashboard/event-types/${copy.id}`);
});

/** Löscht einen Meeting-Typ. Gibt es schon Buchungen, wird er nur unsichtbar, damit Übersicht und Statistik vollständig bleiben. */
export const deleteEventType = formAction(async (id: string, _formData: FormData) => {
  const { org } = await requireManager();
  const mine = { id, organizationId: org.id, archivedAt: null };
  const { count } = await db.eventType.deleteMany({ where: { ...mine, bookings: { none: {} } } });
  if (!count) {
    const et = await db.eventType.findFirst({ where: mine, select: { slug: true } });
    // Das Kürzel wird frei für einen neuen Meeting-Typ
    if (et) await db.eventType.update({ where: { id }, data: { active: false, archivedAt: new Date(), slug: `${et.slug}-${id}` } });
  }
  revalidatePath("/dashboard");
  redirect("/dashboard");
});

export const saveSchedule = formAction(async (formData: FormData) => {
  const { user } = await requireMember();
  const timeZone = String(formData.get("timeZone") ?? "");
  const maxPerDay = optionalInt(1, 100).parse(String(formData.get("maxPerDay") ?? ""));
  const region = String(formData.get("holidays") ?? "");
  const holidays = Object.hasOwn(HOLIDAY_REGIONS, region) ? region : null;
  let weekly: WeeklyHours;
  let overrides: DateOverride[];
  try {
    new Intl.DateTimeFormat("de-DE", { timeZone: timeZone || "ungültig" });
    weekly = checkWeekly(parseJson(formData.get("weekly")));
    overrides = expandExceptions(parseJson(formData.get("exceptions")));
  } catch (err) {
    if (err instanceof ScheduleError) throw new UserError(err.message);
    if (err instanceof RangeError) throw new UserError("Diese Zeitzone ist unbekannt.");
    throw err;
  }
  await db.$transaction([
    db.schedule.upsert({
      where: { userId: user.id },
      create: { userId: user.id, timeZone, weekly, overrides, maxPerDay, holidays },
      update: { timeZone, weekly, overrides, maxPerDay, holidays },
    }),
    db.user.update({ where: { id: user.id }, data: { timeZone } }),
  ]);
  revalidatePath("/dashboard/availability");
  return "Verfügbarkeit gespeichert";
});

/** Buchungen für einen Meeting-Typ pausieren oder wieder zulassen */
export const toggleEventType = formAction(async (id: string, _formData: FormData) => {
  const { org } = await requireManager();
  const existing = await db.eventType.findFirst({ where: { id, organizationId: org.id, archivedAt: null }, select: { active: true } });
  if (!existing) throw new UserError("Diesen Meeting-Typ gibt es nicht mehr.");
  await db.eventType.update({ where: { id }, data: { active: !existing.active } });
  revalidatePath("/dashboard");
});

/** Trägt einen Termin für jemanden ein, der anruft oder vorbeikommt */
export const enterBookingFromDashboard = formAction(async (formData: FormData) => {
  const ctx = await requireMember();
  const { org, user, membership } = ctx;
  if (!take("entry", user.id).ok) throw new UserError("Das waren sehr viele Termine in kurzer Zeit. Bitte warte ein paar Minuten.");
  const by = { userId: user.id, name: user.name ?? user.email ?? org.name };
  const booking = await enterBooking(formData, { organizationId: org.id, role: membership.role, timeZone: user.timeZone, by, access: accessOf(ctx) });
  revalidatePath("/dashboard", "layout");
  redirect(shown(booking, "eingetragen"));
});

/** Die Liste, in der ein Termin danach steht: bei Gruppen die der Teilnehmer */
const shown = ({ id, groupId }: { id: string; groupId: string | null }, change: "eingetragen" | "verschoben") => `${groupId ? groupPath(groupId) : "/dashboard/bookings"}?${change}=${id}`;

/** Der Termin aus dem Formular, wenn die angemeldete Person ihn ändern darf. `whole`: ein ganzer Gruppentermin */
async function editableBooking(formData: FormData) {
  const { org, user, membership } = await requireMember();
  const found = await findAppointment(org.id, String(formData.get("id")));
  if (!found) throw new UserError("Diesen Termin gibt es nicht mehr.");
  if (!mayEdit(found.booking, user.id, membership.role)) throw new UserError("Dafür fehlt dir die Berechtigung.");
  return { ...found, by: { userId: user.id, name: user.name ?? user.email ?? org.name } };
}

export const cancelBookingFromDashboard = formAction(async (formData: FormData) => {
  const { booking, whole, by } = await editableBooking(formData);
  const reason = String(formData.get("reason") ?? "").slice(0, 500);
  await (whole ? cancelGroup(booking, { by, reason }) : cancelBooking(booking.manageToken, { by, reason }));
  revalidatePath("/dashboard", "layout");
  return "Termin abgesagt";
});

/** Verschiebt einen Termin auf eine beliebige freie Zeit */
export const moveBookingFromDashboard = formAction(async (formData: FormData) => {
  const { by, ...appointment } = await editableBooking(formData);
  const booking = await moveBooking(appointment, formData.get("start"), by);
  revalidatePath("/dashboard", "layout");
  redirect(shown(appointment.whole ? { ...booking, id: booking.groupId! } : booking, "verschoben"));
});

/** Vermerkt, dass der Kunde nicht gekommen ist, oder nimmt es zurück */
export const markNoShow = formAction(async (formData: FormData) => {
  const { booking, whole } = await editableBooking(formData);
  if (whole) throw new UserError("Wähle aus, wer nicht gekommen ist.");
  await setNoShow(booking, formData.get("missed") === "1");
  revalidatePath("/dashboard", "layout");
});

/** Übergibt einen Termin an jemand anderen aus dem Team */
export const handOverBooking = formAction(async (formData: FormData) => {
  const { booking, whole, by } = await editableBooking(formData);
  if (booking.groupId && !whole) throw new UserError("Ein Gruppentermin lässt sich nur mit allen Teilnehmern übergeben.");
  await handOver(booking, String(formData.get("to") ?? ""), by, String(formData.get("note") ?? "").trim().slice(0, 500) || undefined);
  revalidatePath("/dashboard", "layout");
  redirect("/dashboard/bookings?uebergeben=1");
});

/** Trägt einen Termin wieder ein, der im Kalender gelöscht wurde */
export const restoreBooking = formAction(async (formData: FormData) => {
  await putBack((await editableBooking(formData)).booking);
  revalidatePath("/dashboard", "layout");
  return "Wieder eingetragen";
});

/** Der Termin findet statt, auch wenn er nicht mehr im Kalender steht */
export const keepBooking = formAction(async (formData: FormData) => {
  await keepWithoutEntry((await editableBooking(formData)).booking);
  revalidatePath("/dashboard", "layout");
  return "Der Termin findet statt";
});

/** Nacharbeiten, die nicht geklappt haben: noch einmal versuchen oder den Hinweis entfernen */
export const settleJob = formAction(async (formData: FormData) => {
  const { org } = await requireManager();
  const id = Number(formData.get("id"));
  if (!Number.isInteger(id)) throw new UserError("Diesen Eintrag gibt es nicht mehr.");
  if (formData.get("step") === "retry") await retryJob(org.id, id);
  else await db.job.deleteMany({ where: { id, organizationId: org.id, failedAt: { not: null } } });
  revalidatePath("/dashboard");
});

/** Mails zu Terminen für die eigene Person an- oder abschalten */
export const saveNotifications = formAction(async (formData: FormData) => {
  const { user } = await requireMember();
  await db.user.update({ where: { id: user.id }, data: { notifyBookings: formData.get("notifyBookings") === "on" } });
  revalidatePath("/dashboard/availability");
});
