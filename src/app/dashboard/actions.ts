"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/db";
import { UserError, formAction } from "@/lib/formAction";
import { HOLIDAY_REGIONS } from "@/lib/holidays";
import { cancelBooking } from "@/lib/booking";
import { BOOKING_DETAILS } from "@/lib/bookingEffects";
import { keepWithoutEntry, putBack } from "@/lib/calendarSync";
import { handOver } from "@/lib/handover";
import { retryJob } from "@/lib/jobs";
import { slugify } from "@/lib/slug";
import { mayEdit, requireManager, requireMember } from "@/lib/session";
import { MAX_BUFFER_MIN, MAX_DURATION_MIN, type DateOverride, type WeeklyHours } from "@/lib/availability";
import { ScheduleError, checkWeekly, expandExceptions } from "@/lib/schedule";
import { NegotiationRulesSchema } from "@/lib/negotiation/rules";
import { IntakeConfigSchema, IntakeQuestionSchema, type IntakeQuestion } from "@/lib/intake";
import { MAX_QUESTIONS, hasOptions } from "@/lib/questionKinds";

const int = (min: number, max: number) => z.coerce.number().int().min(min).max(max);
/** Leeres Feld = kein Limit */
const optionalInt = (min: number, max: number) =>
  z
    .string()
    .default("")
    .transform((value) => (value.trim() ? Number(value) : null))
    .pipe(z.number().int().min(min).max(max).nullable());

const checkbox = z.literal("on").optional().transform((value) => value === "on");

const EventTypeForm = z.object({
  title: z.string().trim().min(1).max(120),
  slug: z.string().trim().max(60).optional(),
  description: z.string().max(5000).optional(),
  durationMin: int(5, MAX_DURATION_MIN),
  bufferBeforeMin: int(0, MAX_BUFFER_MIN),
  bufferAfterMin: int(0, MAX_BUFFER_MIN),
  minNoticeMin: int(0, 60 * 24 * 30),
  maxDaysAhead: int(1, 365),
  slotStepMin: int(5, 120),
  maxPerDay: optionalInt(1, 100),
  maxPerWeek: optionalInt(1, 500),
  changeNoticeMin: int(0, 60 * 24 * 30),
  requiresConfirmation: checkbox,
  mode: z.enum(["SINGLE", "COLLECTIVE", "ROUND_ROBIN"]),
  locationType: z.enum(["GOOGLE_MEET", "MS_TEAMS", "ZOOM", "PHONE", "IN_PERSON", "CUSTOM_LINK"]),
  locationValue: z.string().trim().max(500).optional().transform((value) => value || null),
  maxGuests: int(0, 20),
  /** Leer = wie in der Gestaltung */
  language: z.enum(["", "DE", "EN"]).default("").transform((value) => value || null),
  visibility: z.enum(["public", "link", "off"]),
});

function parseQuestions(value: FormDataEntryValue | null): IntakeQuestion[] {
  const questions = z.array(IntakeQuestionSchema).max(MAX_QUESTIONS).safeParse(parseJson(value) ?? []);
  if (!questions.success) throw new UserError("Bitte prüfe deine Fragen im Buchungsformular. Eine davon ist zu lang oder unvollständig.");
  const incomplete = questions.data.find((q) => hasOptions(q.kind) && q.options.length < 2);
  if (incomplete) throw new UserError(`Gib bei „${incomplete.text}“ mindestens zwei Möglichkeiten zur Auswahl an.`);
  return questions.data;
}

function parseEventTypeForm(formData: FormData) {
  const { visibility, ...fields } = EventTypeForm.parse(Object.fromEntries(formData));
  // Pausiert bleibt gespeichert, ob der Meeting-Typ vorher auf der Buchungsseite stand
  const data = { ...fields, active: visibility !== "off", listed: visibility === "off" ? undefined : visibility === "public" };
  if (data.locationType === "CUSTOM_LINK" && !/^https?:\/\/[^\s]+$/i.test(data.locationValue ?? "")) {
    throw new UserError("Bitte beim Ort den vollständigen Link angeben, z.B. https://meet.firma.de/raum");
  }
  const picked = formData.getAll("hostIds").map(String);
  const hosts = (data.mode === "SINGLE" ? picked.slice(0, 1) : picked).map((userId) => ({
    userId,
    required: formData.get(`optional_${userId}`) !== "on",
    weight: Math.min(10, Math.max(1, Math.round(Number(formData.get(`weight_${userId}`))) || 1)),
  }));
  if (!hosts.length) throw new UserError("Wähle mindestens eine Person als Gastgeber.");
  if (data.mode === "COLLECTIVE" && hosts.every((h) => !h.required)) throw new UserError("Mindestens eine Person muss bei den Terminen dabei sein.");
  const negotiation = NegotiationRulesSchema.parse({
    enabled: formData.get("neg_enabled") === "on",
    extendedStart: formData.get("neg_extendedStart") || undefined,
    extendedEnd: formData.get("neg_extendedEnd") || undefined,
    allowWeekends: formData.get("neg_allowWeekends") === "on",
    minNoticeMin: Number(formData.get("neg_minNoticeMin") ?? 120),
    autoBookExtended: formData.get("neg_autoBook") === "on",
    maxTurns: Number(formData.get("neg_maxTurns") ?? 12),
    instructions: String(formData.get("neg_instructions") ?? "").slice(0, 2000),
  });
  if (negotiation.enabled && negotiation.extendedStart >= negotiation.extendedEnd) {
    throw new UserError("Beim Aushandeln muss das späteste Ende nach dem frühesten Beginn liegen.");
  }
  const intake = IntakeConfigSchema.parse({
    enabled: formData.get("intake_enabled") === "on",
    mode: formData.get("intake_mode") === "chat" ? "chat" : "form",
    intro: String(formData.get("intake_intro") ?? "").slice(0, 500),
    questions: parseQuestions(formData.get("intake_questions")),
  });
  if (intake.enabled && !intake.questions.length) throw new UserError("Trage im Buchungsformular mindestens eine Frage ein oder schalte die eigenen Fragen aus.");
  return { data: { ...data, negotiation, intake, slug: slugify(data.slug || data.title) }, hosts };
}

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
      negotiation: original.negotiation ?? undefined,
      intake: original.intake ?? undefined,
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

function parseJson(value: FormDataEntryValue | null): unknown {
  try {
    return JSON.parse(String(value ?? "null"));
  } catch {
    return null;
  }
}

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

/** Der Termin aus dem Formular, wenn die angemeldete Person ihn ändern darf */
async function editableBooking(formData: FormData) {
  const { org, user, membership } = await requireMember();
  const booking = await db.booking.findFirst({ where: { id: String(formData.get("id")), organizationId: org.id }, include: BOOKING_DETAILS });
  if (!booking) throw new UserError("Diesen Termin gibt es nicht mehr.");
  if (!mayEdit(booking, user.id, membership.role)) throw new UserError("Dafür fehlt dir die Berechtigung.");
  return { booking, by: { userId: user.id, name: user.name ?? user.email ?? org.name } };
}

export const cancelBookingFromDashboard = formAction(async (formData: FormData) => {
  const { booking, by } = await editableBooking(formData);
  await cancelBooking(booking.manageToken, { by, reason: String(formData.get("reason") ?? "").slice(0, 500) });
  revalidatePath("/dashboard", "layout");
  return "Termin abgesagt";
});

/** Übergibt einen Termin an jemand anderen aus dem Team */
export const handOverBooking = formAction(async (formData: FormData) => {
  const { booking, by } = await editableBooking(formData);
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
