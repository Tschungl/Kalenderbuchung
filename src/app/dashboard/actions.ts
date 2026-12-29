"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/db";
import { UserError, formAction } from "@/lib/formAction";
import { cancelBooking } from "@/lib/booking";
import { retryJob } from "@/lib/jobs";
import { slugify } from "@/lib/org";
import { canManage, requireManager, requireMember } from "@/lib/session";
import { MAX_BUFFER_MIN, MAX_DURATION_MIN, type DateOverride, type WeeklyHours } from "@/lib/availability";
import { ScheduleError, checkWeekly, expandExceptions } from "@/lib/schedule";
import { NegotiationRulesSchema } from "@/lib/negotiation/rules";
import { IntakeConfigSchema, IntakeQuestionSchema } from "@/lib/negotiation/intake";

const int = (min: number, max: number) => z.coerce.number().int().min(min).max(max);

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
  mode: z.enum(["SINGLE", "COLLECTIVE", "ROUND_ROBIN"]),
  locationType: z.enum(["GOOGLE_MEET", "MS_TEAMS", "ZOOM", "PHONE", "IN_PERSON", "CUSTOM_LINK"]),
  locationValue: z.string().max(500).optional(),
  maxGuests: int(0, 20),
  active: z.coerce.boolean().default(false),
});

function parseEventTypeForm(formData: FormData) {
  const raw = Object.fromEntries(formData);
  const data = EventTypeForm.parse({ ...raw, active: raw.active === "on" });
  if (data.locationType === "CUSTOM_LINK" && !/^https?:\/\/[^\s]+$/i.test(data.locationValue?.trim() ?? "")) {
    throw new UserError("Bitte beim Ort den vollständigen Link angeben, z.B. https://meet.firma.de/raum");
  }
  const hostIds = formData.getAll("hostIds").map(String);
  const hostSettings = Object.fromEntries(
    hostIds.map((id) => [
      id,
      {
        required: formData.get(`optional_${id}`) !== "on",
        weight: Math.min(10, Math.max(1, Number(formData.get(`weight_${id}`)) || 1)),
      },
    ]),
  );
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
  let questions: unknown = [];
  try {
    questions = JSON.parse(String(formData.get("intake_questions") ?? "[]"));
  } catch {
    questions = [];
  }
  const intake = IntakeConfigSchema.parse({
    enabled: formData.get("intake_enabled") === "on",
    intro: String(formData.get("intake_intro") ?? "").slice(0, 500),
    questions: (Array.isArray(questions) ? questions : [])
      .map((q) => IntakeQuestionSchema.safeParse(q))
      .filter((r) => r.success)
      .map((r) => r.data)
      .slice(0, 10),
  });
  return { data: { ...data, negotiation, intake, slug: slugify(data.slug || data.title) }, hostIds, hostSettings };
}

async function validHostIds(orgId: string, hostIds: string[], fallback: string) {
  const members = await db.membership.findMany({ where: { organizationId: orgId, userId: { in: hostIds } } });
  const ids = members.map((m) => m.userId);
  return ids.length > 0 ? ids : [fallback];
}

export const createEventType = formAction(async (formData: FormData) => {
  const { org, user } = await requireManager();
  const { data, hostIds, hostSettings } = parseEventTypeForm(formData);
  const hosts = await validHostIds(org.id, hostIds, user.id);
  if (await db.eventType.findFirst({ where: { organizationId: org.id, slug: data.slug } })) {
    throw new UserError(`Das URL-Kürzel "${data.slug}" ist schon vergeben.`);
  }
  await db.eventType.create({
    data: {
      ...data,
      organizationId: org.id,
      hosts: { create: hosts.map((userId) => ({ userId, ...(hostSettings[userId] ?? {}) })) },
    },
  });
  revalidatePath("/dashboard");
  redirect("/dashboard");
});

export const updateEventType = formAction(async (id: string, formData: FormData) => {
  const { org, user } = await requireManager();
  const existing = await db.eventType.findFirst({ where: { id, organizationId: org.id, archivedAt: null } });
  if (!existing) throw new UserError("Diesen Meeting-Typ gibt es nicht mehr.");
  const { data, hostIds, hostSettings } = parseEventTypeForm(formData);
  const hosts = await validHostIds(org.id, hostIds, user.id);
  const taken = await db.eventType.findFirst({ where: { organizationId: org.id, slug: data.slug, id: { not: id } }, select: { id: true } });
  if (taken) throw new UserError(`Das URL-Kürzel "${data.slug}" ist schon vergeben.`);
  await db.$transaction([
    db.eventType.update({ where: { id }, data }),
    db.eventTypeHost.deleteMany({ where: { eventTypeId: id, userId: { notIn: hosts } } }),
    ...hosts.map((userId) =>
      db.eventTypeHost.upsert({
        where: { eventTypeId_userId: { eventTypeId: id, userId } },
        create: { eventTypeId: id, userId, ...(hostSettings[userId] ?? {}) },
        update: { ...(hostSettings[userId] ?? {}) },
      }),
    ),
  ]);
  revalidatePath("/dashboard");
  redirect("/dashboard");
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
      create: { userId: user.id, timeZone, weekly, overrides },
      update: { timeZone, weekly, overrides },
    }),
    db.user.update({ where: { id: user.id }, data: { timeZone } }),
  ]);
  revalidatePath("/dashboard/availability");
  return "Verfügbarkeit gespeichert";
});

/** Meeting-Typ auf der Buchungsseite ein- oder ausblenden */
export const toggleEventType = formAction(async (id: string, _formData: FormData) => {
  const { org } = await requireManager();
  const existing = await db.eventType.findFirst({ where: { id, organizationId: org.id, archivedAt: null }, select: { active: true } });
  if (!existing) throw new UserError("Diesen Meeting-Typ gibt es nicht mehr.");
  await db.eventType.update({ where: { id }, data: { active: !existing.active } });
  revalidatePath("/dashboard");
});

export const cancelBookingFromDashboard = formAction(async (formData: FormData) => {
  const { org, user, membership } = await requireMember();
  const booking = await db.booking.findFirst({ where: { id: String(formData.get("id")), organizationId: org.id } });
  if (!booking) throw new UserError("Diesen Termin gibt es nicht mehr.");
  if (![booking.hostId, ...booking.coHostIds].includes(user.id) && !canManage(membership.role)) throw new UserError("Dafür fehlt dir die Berechtigung.");
  const reason = String(formData.get("reason") ?? "").slice(0, 500);
  await cancelBooking(booking.manageToken, { by: { userId: user.id, name: user.name ?? user.email ?? org.name }, reason });
  revalidatePath("/dashboard/bookings");
  return "Termin abgesagt";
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
