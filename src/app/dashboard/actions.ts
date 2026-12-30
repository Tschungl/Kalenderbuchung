"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { absentPerson, blockDays, mayBlock, readChoices, releaseDays, settle, todayOf } from "@/lib/absence";
import { periodText, readDays, report } from "@/lib/absencePlan";
import { TYPE_FIELDS, at, changes, note, noteBooking } from "@/lib/activity";
import { renamed } from "@/lib/addresses";
import { readHours } from "@/lib/bookable";
import { db } from "@/lib/db";
import { mergeTranslation, optionalInt, parseEventTypeForm, parseJson } from "@/lib/eventTypeForm";
import { UserError, formAction } from "@/lib/formAction";
import { HOLIDAY_REGIONS } from "@/lib/holidays";
import { cancelBooking } from "@/lib/booking";
import { enterBooking, moveBooking } from "@/lib/entry";
import { findAppointment } from "@/lib/bookingEffects";
import { keepDeclined, keepWithoutEntry, putBack } from "@/lib/calendarSync";
import { readFollowUp } from "@/lib/followUp";
import { groupPath } from "@/lib/group";
import { cancelGroup } from "@/lib/groupActions";
import { handOver } from "@/lib/handover";
import { parseIntake } from "@/lib/intake";
import { retryJob } from "@/lib/jobs";
import { parseRules } from "@/lib/negotiation/rules";
import { setNoShow } from "@/lib/noShow";
import { take } from "@/lib/security/rateLimit";
import { cancelFollowing } from "@/lib/series";
import { accessOf, canManage, mayEdit, requireManager, requireMember } from "@/lib/session";
import { readTranslation } from "@/lib/translation";
import { translateEventType } from "@/lib/translate";
import type { DateOverride, WeeklyHours } from "@/lib/availability";
import { ScheduleError, checkWeekly, expandExceptions } from "@/lib/schedule";
import { both, teamTexts, type Both } from "@/lib/texts/team";

/** Lehnt Personen ab, die nicht (mehr) zur Organisation gehören */
async function checkHosts(orgId: string, hosts: { userId: string }[]) {
  const ids = hosts.map((h) => h.userId);
  const found = await db.membership.count({ where: { organizationId: orgId, userId: { in: ids } } });
  if (found !== new Set(ids).size) throw new UserError("Eine der gewählten Personen ist nicht mehr im Team. Lade die Seite bitte neu.", "One of the people you chose is no longer in the team. Please reload the page.");
}

async function checkSlug(orgId: string, slug: string, ownId?: string) {
  const taken = await db.eventType.findFirst({ where: { organizationId: orgId, slug, id: ownId ? { not: ownId } : undefined }, select: { id: true } });
  if (taken) throw new UserError(`Die Adresse „${slug}“ gehört schon zu einem anderen Meeting-Typ.`, `The address “${slug}” already belongs to another meeting type.`);
}

export const createEventType = formAction(async (formData: FormData) => {
  const { org, user } = await requireManager();
  const { data, hosts } = parseEventTypeForm(formData);
  await checkHosts(org.id, hosts);
  await checkSlug(org.id, data.slug);
  const { id } = await db.eventType.create({ data: { ...data, translation: mergeTranslation(data), organizationId: org.id, hosts: { create: hosts } } });
  await note(org.id, user, { area: "typen", text: both(`hat den Meeting-Typ „${data.title}“ angelegt`, `created the meeting type “${data.title}”`) });
  await translateEventType(id);
  revalidatePath("/dashboard");
  redirect("/dashboard");
});

type Host = { userId: string; required: boolean; weight: number };
const inOrder = (hosts: Host[]) => hosts.map(({ userId, required, weight }) => ({ userId, required, weight })).sort((a, b) => a.userId.localeCompare(b.userId));

export const updateEventType = formAction(async (id: string, formData: FormData) => {
  const { org, user } = await requireManager();
  const existing = await db.eventType.findFirst({ where: { id, organizationId: org.id, archivedAt: null }, include: { hosts: true } });
  if (!existing) throw new UserError("Diesen Meeting-Typ gibt es nicht mehr.", "This meeting type no longer exists.");
  const { data: sent, hosts } = parseEventTypeForm(formData);
  const data = { ...sent, translation: mergeTranslation(sent, existing.translation) };
  await checkHosts(org.id, hosts);
  await checkSlug(org.id, data.slug, id);
  await db.$transaction([
    db.eventType.update({ where: { id }, data: { ...data, ...renamed(existing, data.slug) } }),
    db.eventTypeHost.deleteMany({ where: { eventTypeId: id, userId: { notIn: hosts.map((h) => h.userId) } } }),
    ...hosts.map((host) =>
      db.eventTypeHost.upsert({
        where: { eventTypeId_userId: { eventTypeId: id, userId: host.userId } },
        create: { eventTypeId: id, ...host },
        update: host,
      }),
    ),
  ]);
  const { hours, intake, negotiation, followUp, translation } = existing;
  const before = { ...existing, hosts: inOrder(existing.hosts), hours: readHours(hours), intake: parseIntake(intake), negotiation: parseRules(negotiation), followUp: readFollowUp(followUp), translation: readTranslation(translation) };
  const changed = changes(TYPE_FIELDS, before, { ...data, hosts: inOrder(hosts) });
  if (changed) await note(org.id, user, { area: "typen", text: both(`hat den Meeting-Typ „${data.title}“ geändert: ${changed.de}`, `changed the meeting type “${data.title}”: ${changed.en}`) });
  const translated = await translateEventType(id);
  revalidatePath("/dashboard", "layout");
  if (translated === "failed") return both("Gespeichert, aber die Übersetzung hat nicht geklappt. Speichere später noch einmal.", "Saved, but the translation didn’t work. Save again later.");
  return translated === "done" ? both("Gespeichert und übersetzt", "Saved and translated") : both("Gespeichert", "Saved");
});

/** Legt eine pausierte Kopie an und öffnet sie zum Bearbeiten */
export const duplicateEventType = formAction(async (id: string, _formData: FormData) => {
  const { org, user } = await requireManager();
  const original = await db.eventType.findFirst({
    where: { id, organizationId: org.id, archivedAt: null },
    omit: { id: true, createdAt: true, archivedAt: true, oldSlugs: true },
    include: { hosts: { orderBy: { id: "asc" }, select: { userId: true, required: true, weight: true } } },
  });
  if (!original) throw new UserError("Diesen Meeting-Typ gibt es nicht mehr.", "This meeting type no longer exists.");
  const t = teamTexts(user.language);
  const slugs = new Set((await db.eventType.findMany({ where: { organizationId: org.id }, select: { slug: true } })).map((e) => e.slug));
  const base = `${original.slug.slice(0, 32)}-${t("kopie", "copy")}`;
  let slug = base;
  for (let n = 2; slugs.has(slug); n++) slug = `${base}-${n}`;
  const copy = await db.eventType.create({
    data: {
      ...original,
      title: `${original.title.slice(0, 110)} (${t("Kopie", "copy")})`,
      slug,
      active: false,
      hours: original.hours ?? undefined,
      negotiation: original.negotiation ?? undefined,
      intake: original.intake ?? undefined,
      followUp: original.followUp ?? undefined,
      translation: original.translation ?? undefined,
      hosts: { create: original.hosts },
    },
  });
  await note(org.id, user, { area: "typen", text: both(`hat den Meeting-Typ „${original.title}“ kopiert`, `copied the meeting type “${original.title}”`) });
  revalidatePath("/dashboard");
  redirect(`/dashboard/event-types/${copy.id}`);
});

/** Löscht einen Meeting-Typ. Gibt es schon Buchungen, wird er nur unsichtbar, damit Übersicht und Statistik vollständig bleiben. */
export const deleteEventType = formAction(async (id: string, _formData: FormData) => {
  const { org, user } = await requireManager();
  const mine = { id, organizationId: org.id, archivedAt: null };
  const et = await db.eventType.findFirst({ where: mine, select: { slug: true, title: true } });
  if (et) {
    const { count } = await db.eventType.deleteMany({ where: { ...mine, bookings: { none: {} } } });
    // Das Kürzel wird frei für einen neuen Meeting-Typ
    if (!count) await db.eventType.updateMany({ where: mine, data: { active: false, archivedAt: new Date(), slug: `${et.slug}-${id}` } });
    await note(org.id, user, { area: "typen", text: both(`hat den Meeting-Typ „${et.title}“ gelöscht`, `deleted the meeting type “${et.title}”`) });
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
    if (err instanceof ScheduleError) throw err;
    if (err instanceof RangeError) throw new UserError("Diese Zeitzone ist unbekannt.", "This time zone is unknown.");
    throw err;
  }
  const data = { timeZone, weekly, overrides, maxPerDay, holidays };
  // Trägt jemand inzwischen eine Abwesenheit ein, soll ein altes Fenster sie nicht wieder löschen
  const version = String(formData.get("version") ?? "");
  await db.$transaction(async (tx) => {
    const { count } = await tx.schedule.updateMany({ where: { userId: user.id, ...(version && { updatedAt: new Date(version) }) }, data });
    if (!count) {
      if (await tx.schedule.count({ where: { userId: user.id } })) throw new UserError("Deine Verfügbarkeit wurde inzwischen an anderer Stelle geändert. Lade die Seite bitte neu.", "Your availability has been changed elsewhere in the meantime. Please reload the page.");
      await tx.schedule.create({ data: { userId: user.id, ...data } });
    }
    await tx.user.update({ where: { id: user.id }, data: { timeZone } });
  });
  revalidatePath("/dashboard/availability");
  return both("Verfügbarkeit gespeichert", "Availability saved");
});

/** Buchungen für einen Meeting-Typ pausieren oder wieder zulassen */
export const toggleEventType = formAction(async (id: string, _formData: FormData) => {
  const { org, user } = await requireManager();
  const existing = await db.eventType.findFirst({ where: { id, organizationId: org.id, archivedAt: null }, select: { active: true, title: true } });
  if (!existing) throw new UserError("Diesen Meeting-Typ gibt es nicht mehr.", "This meeting type no longer exists.");
  await db.eventType.update({ where: { id }, data: { active: !existing.active } });
  await note(org.id, user, { area: "typen", text: both(`hat den Meeting-Typ „${existing.title}“ ${existing.active ? "pausiert" : "wieder freigegeben"}`, `${existing.active ? "paused" : "reactivated"} the meeting type “${existing.title}”`) });
  revalidatePath("/dashboard");
});

/** Trägt einen Termin für jemanden ein, der anruft oder vorbeikommt */
export const enterBookingFromDashboard = formAction(async (formData: FormData) => {
  const ctx = await requireMember();
  const { org, user, membership } = ctx;
  if (!take("entry", user.id).ok) throw new UserError("Das waren sehr viele Termine in kurzer Zeit. Bitte warte ein paar Minuten.", "That was a lot of appointments in a short time. Please wait a few minutes.");
  const by = { userId: user.id, name: user.name ?? user.email ?? org.name };
  const { booking, missing } = await enterBooking(formData, { organizationId: org.id, role: membership.role, timeZone: user.timeZone, by, access: accessOf(ctx) });
  revalidatePath("/dashboard", "layout");
  // Die Termine einer Serie stehen verteilt, auch wenn es Gruppentermine sind
  redirect(booking.seriesId ? `/dashboard/bookings?eingetragen=${booking.id}${missing.length ? `&fehlen=${missing.map((start) => start.toISOString()).join()}` : ""}` : shown(booking, "eingetragen"));
});

/** Die Liste, in der ein Termin danach steht: bei Gruppen die der Teilnehmer */
const shown = ({ id, groupId }: { id: string; groupId: string | null }, change: "eingetragen" | "verschoben") => `${groupId ? groupPath(groupId) : "/dashboard/bookings"}?${change}=${id}`;

/** Der Termin aus dem Formular, wenn die angemeldete Person ihn ändern darf. `whole`: ein ganzer Gruppentermin */
async function editableBooking(formData: FormData) {
  const { org, user, membership } = await requireMember();
  const found = await findAppointment(org.id, String(formData.get("id")));
  if (!found) throw new UserError("Diesen Termin gibt es nicht mehr.", "This appointment no longer exists.");
  if (!mayEdit(found.booking, user.id, membership.role)) throw new UserError("Dafür fehlt dir die Berechtigung.", "You don’t have permission to do this.");
  return { ...found, by: { userId: user.id, name: user.name ?? user.email ?? org.name }, role: membership.role };
}

export const cancelBookingFromDashboard = formAction(async (formData: FormData) => {
  const { booking, whole, by } = await editableBooking(formData);
  const reason = String(formData.get("reason") ?? "").slice(0, 500);
  await (whole ? cancelGroup(booking, { by, reason }) : cancelBooking(booking.manageToken, { by, reason }));
  revalidatePath("/dashboard", "layout");
  return both("Termin abgesagt", "Appointment cancelled");
});

/** Sagt einen Termin und alle späteren derselben Serie ab */
export const cancelSeriesFromDashboard = formAction(async (formData: FormData) => {
  const { booking, whole, by, role } = await editableBooking(formData);
  if (whole) throw new UserError("Wähle aus, wessen Serie du absagen willst.", "Choose whose series you want to cancel.");
  const count = await cancelFollowing(booking, { by, role, reason: String(formData.get("reason") ?? "").slice(0, 500) });
  revalidatePath("/dashboard", "layout");
  return count === 1 ? both("Termin abgesagt", "Appointment cancelled") : count ? both(`${count} Termine abgesagt`, `${count} appointments cancelled`) : both("Diese Termine sind schon abgesagt", "These appointments have already been cancelled");
});

/** Verschiebt einen Termin auf eine beliebige freie Zeit */
export const moveBookingFromDashboard = formAction(async (formData: FormData) => {
  const { by, whole, ...appointment } = await editableBooking(formData);
  const booking = await moveBooking({ booking: appointment.booking, whole }, formData.get("start"), by);
  revalidatePath("/dashboard", "layout");
  redirect(shown(whole ? { ...booking, id: booking.groupId! } : booking, "verschoben"));
});

/** Vermerkt, dass der Kunde nicht gekommen ist, oder nimmt es zurück */
export const markNoShow = formAction(async (formData: FormData) => {
  const { booking, whole, by } = await editableBooking(formData);
  if (whole) throw new UserError("Wähle aus, wer nicht gekommen ist.", "Choose who didn’t show up.");
  await setNoShow(booking, formData.get("missed") === "1", { by });
  revalidatePath("/dashboard", "layout");
});

/** Übergibt einen Termin an jemand anderen aus dem Team */
export const handOverBooking = formAction(async (formData: FormData) => {
  const { booking, whole, by } = await editableBooking(formData);
  if (booking.groupId && !whole) throw new UserError("Ein Gruppentermin lässt sich nur mit allen Teilnehmern übergeben.", "A group appointment can only be handed over with all its participants.");
  await handOver(booking, String(formData.get("to") ?? ""), by, String(formData.get("note") ?? "").trim().slice(0, 500) || undefined);
  revalidatePath("/dashboard", "layout");
  redirect("/dashboard/bookings?uebergeben=1");
});

/** Trägt einen Termin wieder ein, der im Kalender gelöscht wurde */
export const restoreBooking = formAction(async (formData: FormData) => {
  const { booking, by } = await editableBooking(formData);
  await putBack(booking);
  await noteBooking(booking, by, both(`hat den Termin am ${at(booking.startTime)} wieder in den Kalender eingetragen`, `put the appointment on ${at(booking.startTime)} back into the calendar`));
  revalidatePath("/dashboard", "layout");
  return both("Wieder eingetragen", "Back in the calendar");
});

/** Der Termin findet statt, auch wenn er nicht mehr im Kalender steht */
export const keepBooking = formAction(async (formData: FormData) => {
  const { booking, by } = await editableBooking(formData);
  await keepWithoutEntry(booking);
  await noteBooking(booking, by, both(`hat festgelegt, dass der Termin am ${at(booking.startTime)} auch ohne Eintrag im Kalender stattfindet`, `decided that the appointment on ${at(booking.startTime)} will take place even without a calendar entry`));
  revalidatePath("/dashboard", "layout");
  return both("Der Termin findet statt", "The appointment is going ahead");
});

/** Der Termin findet statt, auch wenn ihn der Kunde in seinem Kalender abgesagt hat */
export const keepDeclinedBooking = formAction(async (formData: FormData) => {
  const { booking, by } = await editableBooking(formData);
  await keepDeclined(booking);
  await noteBooking(booking, by, both(`hat festgelegt, dass der Termin am ${at(booking.startTime)} trotz der Absage im Kalender des Kunden stattfindet`, `decided that the appointment on ${at(booking.startTime)} will take place although the customer cancelled it in their calendar`));
  revalidatePath("/dashboard", "layout");
  return both("Der Termin findet statt", "The appointment is going ahead");
});

/** Nacharbeiten, die nicht geklappt haben: noch einmal versuchen oder den Hinweis entfernen */
export const settleJob = formAction(async (formData: FormData) => {
  const { org } = await requireManager();
  const id = Number(formData.get("id"));
  if (!Number.isInteger(id)) throw new UserError("Diesen Eintrag gibt es nicht mehr.", "This entry no longer exists.");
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

/** Wer wann nicht da ist, wenn die angemeldete Person das regeln darf */
async function absenceFrom(formData: FormData) {
  const { org, user, membership } = await requireMember();
  const person = await absentPerson({ organizationId: org.id, userId: user.id, manager: canManage(membership.role) }, String(formData.get("person") ?? ""));
  if (!person) throw new UserError("Dafür fehlt dir die Berechtigung.", "You don’t have permission to do this.");
  const days = readDays(formData.get("von"), formData.get("bis"), todayOf(person));
  if (!days) throw new UserError("Bitte wähle einen Zeitraum ab heute, höchstens ein Jahr.", "Please choose a period starting today or later, one year at most.");
  const checkDays = () => {
    if (!mayBlock(person, user.id)) throw new UserError("Diese Zeiten kann nur die Person selbst ändern, unter Verfügbarkeit.", "Only the person themselves can change these times, under Availability.");
  };
  // Die eigenen Tage gehen niemanden etwas an, und warum jemand fehlt, steht nirgends
  const noteDays = async (what: Both) => {
    if (person.id !== user.id) await note(org.id, user, { area: "team", text: both(`hat Buchungen bei {0} ${periodText(days).de} ${what.de}`, `${what.en} bookings with {0} ${periodText(days).en}`), people: [person.id] });
  };
  return { org, user, person, days, checkDays, noteDays };
}

/** Urlaub oder Krankheit: sperrt auf Wunsch neue Buchungen und übergibt oder sagt ab, was gewählt wurde */
export const saveAbsence = formAction(async (formData: FormData) => {
  const { org, user, person, days, checkDays, noteDays } = await absenceFrom(formData);
  const blocked = formData.get("sperren") === "on";
  const choices = readChoices(formData);
  if (!blocked && !choices.length) throw new UserError("Wähle aus, was mit den Terminen passieren soll.", "Choose what should happen to the appointments.");
  // Zuerst, damit währenddessen nichts Neues dazukommt
  if (blocked) {
    checkDays();
    await blockDays(person, days);
    await noteDays(both("gesperrt", "blocked"));
  }
  const text = (name: string) => String(formData.get(name) ?? "").trim().slice(0, 500);
  const by = { userId: user.id, name: user.name ?? user.email ?? org.name };
  const outcome = await settle(org.id, person, choices, { by, note: text("note"), reason: text("reason"), timeZone: user.timeZone });
  revalidatePath("/dashboard", "layout");
  const message = report({ blocked, ...outcome });
  if (outcome.failed.length) throw new UserError(message);
  return message;
});

/** Doch da: In dieser Zeit gelten wieder die Wochenzeiten. Übergebene Termine bleiben, wo sie sind. */
export const endAbsence = formAction(async (formData: FormData) => {
  const { person, days, checkDays, noteDays } = await absenceFrom(formData);
  checkDays();
  await releaseDays(person, days);
  await noteDays(both("wieder freigegeben", "reopened"));
  revalidatePath("/dashboard", "layout");
  return both("Neue Buchungen sind wieder möglich.", "New bookings are possible again.");
});
