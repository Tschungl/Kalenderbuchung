import { z } from "zod";
import { MAX_BUFFER_MIN, MAX_DURATION_MIN } from "@/lib/availability";
import { DEFAULT_HOURS, MAX_DURATIONS, MAX_PERIOD_DAYS, type OwnHours } from "@/lib/bookable";
import { addDays, isDay } from "@/lib/calendarGrid";
import { FOLLOW_UP_DELAYS, NO_FOLLOW_UP, type FollowUp } from "@/lib/followUp";
import { UserError } from "@/lib/formAction";
import { IntakeConfigSchema, IntakeQuestionSchema, type IntakeQuestion } from "@/lib/intake";
import { NegotiationRulesSchema } from "@/lib/negotiation/rules";
import { MAX_QUESTIONS, hasOptions } from "@/lib/questionKinds";
import { ScheduleError, checkWeekly } from "@/lib/schedule";
import { MAX_SEATS } from "@/lib/seats";
import { slugify } from "@/lib/slug";
import { both, type Both } from "@/lib/texts/team";
import { customerTexts, onlyFor, readTranslation, type Translation } from "@/lib/translation";
import { webLinkSchema } from "@/lib/validation";

const int = (min: number, max: number) => z.coerce.number().int().min(min).max(max);
/** Leeres Feld = kein Limit */
export const optionalInt = (min: number, max: number) =>
  z
    .string()
    .default("")
    .transform((value) => (value.trim() ? Number(value) : null))
    .pipe(z.number().int().min(min).max(max).nullable());

const checkbox = z.literal("on").optional().transform((value) => value === "on");

export function parseJson(value: FormDataEntryValue | null): unknown {
  try {
    return JSON.parse(String(value ?? "null"));
  } catch {
    return null;
  }
}

const EventTypeForm = z.object({
  title: z.string().trim().min(1).max(120),
  slug: z.string().trim().max(60).optional(),
  description: z.string().max(5000).optional(),
  customerNote: z.string().trim().max(2000).optional().transform((value) => value || null),
  durationMin: int(5, MAX_DURATION_MIN),
  chooseDuration: checkbox,
  bufferBeforeMin: int(0, MAX_BUFFER_MIN),
  bufferAfterMin: int(0, MAX_BUFFER_MIN),
  minNoticeMin: int(0, 60 * 24 * 30),
  maxDaysAhead: int(1, 365),
  slotStepMin: int(5, 120),
  maxPerDay: optionalInt(1, 100),
  maxPerWeek: optionalInt(1, 500),
  changeNoticeMin: int(0, 60 * 24 * 30),
  requiresConfirmation: checkbox,
  hostChoice: checkbox,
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
  if (!questions.success) throw new UserError("Bitte prüfe deine Fragen im Buchungsformular. Eine davon ist zu lang oder unvollständig.", "Please check your questions in the booking form. One of them is too long or incomplete.");
  const incomplete = questions.data.find((q) => hasOptions(q.kind) && q.options.length < 2);
  if (incomplete) throw new UserError(`Gib bei „${incomplete.text}“ mindestens zwei Möglichkeiten zur Auswahl an.`, `Enter at least two options to choose from for “${incomplete.text}”.`);
  return questions.data;
}

/** Weitere Längen neben der üblichen */
function parseDurations(formData: FormData, usual: number) {
  const chosen = z.array(int(5, MAX_DURATION_MIN)).parse(formData.getAll("moreDurations"));
  const more = [...new Set(chosen)].filter((n) => n !== usual).sort((a, b) => a - b);
  if (!more.length) throw new UserError("Wähle mindestens eine weitere Dauer aus oder schalte „Kunden wählen die Dauer selbst“ ab.", "Choose at least one more duration, or switch off “Customers choose the duration themselves”.");
  if (more.length >= MAX_DURATIONS) throw new UserError(`Kunden können unter höchstens ${MAX_DURATIONS} Längen wählen.`, `Customers can choose from at most ${MAX_DURATIONS} lengths.`);
  return more;
}

/** Eigene Tage und Uhrzeiten. Ausgeschaltet bleiben sie gespeichert, geprüft werden sie dann erst beim Einschalten. */
function parseHours(formData: FormData): OwnHours {
  const { enabled, beyond, weekly } = (parseJson(formData.get("hours")) ?? {}) as Partial<OwnHours>;
  const hours = { enabled: enabled === true, beyond: beyond === true };
  try {
    const checked = checkWeekly(weekly);
    if (Object.keys(checked).length) return { ...hours, weekly: checked };
  } catch (err) {
    if (!(err instanceof ScheduleError)) throw err;
    if (hours.enabled) throw new UserError(err.both);
  }
  if (hours.enabled) throw new UserError("Wähle bei „Nur zu bestimmten Zeiten“ mindestens einen Wochentag aus.", "Choose at least one weekday under “Only at certain times”.");
  return { ...hours, weekly: DEFAULT_HOURS.weekly };
}

/** Zusätzliche Zeiten für den KI-Assistenten. Ohne ein einziges Fenster bietet er nur die normalen Zeiten an. */
function parseAssistantHours(formData: FormData, enabled: boolean) {
  const input = parseJson(formData.get("neg_hours"));
  if (!input) return undefined;
  try {
    return checkWeekly(input);
  } catch (err) {
    if (!(err instanceof ScheduleError)) throw err;
    if (enabled) throw new UserError(`KI-Assistent, ${err.both.de}`, `AI assistant, ${err.both.en}`);
    return undefined;
  }
}

function parsePeriod(formData: FormData) {
  if (formData.get("period") !== "fixed") return { bookableFrom: null, bookableUntil: null };
  const [bookableFrom, bookableUntil] = [formData.get("bookableFrom"), formData.get("bookableUntil")];
  if (!isDay(bookableFrom) || !isDay(bookableUntil)) throw new UserError("Gib beim festen Zeitraum den ersten und den letzten Tag an.", "Enter the first and last day of the fixed period.");
  if (bookableUntil < bookableFrom) throw new UserError("Beim festen Zeitraum liegt der letzte Tag vor dem ersten.", "The last day of the fixed period is before the first.");
  if (bookableUntil > addDays(new Date().toISOString().slice(0, 10), MAX_PERIOD_DAYS)) throw new UserError("Der feste Zeitraum darf höchstens zwei Jahre in der Zukunft enden.", "The fixed period can end at most two years in the future.");
  return { bookableFrom, bookableUntil };
}

/** Vollständige Internetadresse aus einem freiwilligen Feld */
function parseLink(value: FormDataEntryValue | null, field: Both) {
  const text = String(value ?? "").trim();
  if (!text) return null;
  const link = webLinkSchema.safeParse(text);
  if (!link.success) throw new UserError(`Gib bei „${field.de}“ die vollständige Adresse an, z.B. https://www.firma.de/danke`, `Enter the full address under “${field.en}”, e.g. https://www.company.com/thanks`);
  return link.data;
}

/** Nachricht nach dem Termin. Ausgeschaltet bleibt sie gespeichert, auch wenn noch etwas fehlt. */
function parseFollowUp(formData: FormData): FollowUp {
  const text = (name: string, max: number) => String(formData.get(`followUp_${name}`) ?? "").trim().slice(0, max);
  const enabled = formData.get("followUp_enabled") === "on";
  const afterMin = Number(formData.get("followUp_afterMin"));
  const followUp = {
    enabled,
    afterMin: FOLLOW_UP_DELAYS.some((d) => d.afterMin === afterMin) ? afterMin : NO_FOLLOW_UP.afterMin,
    subject: text("subject", 150),
    text: text("text", 3000),
    linkLabel: text("linkLabel", 60),
    linkUrl: "",
    askFirst: formData.get("followUp_to") !== "all",
  };
  if (enabled && !(followUp.subject && followUp.text)) throw new UserError("Schreib bei der Nachricht nach dem Termin einen Betreff und einen Text, oder schalte sie aus.", "Write a subject and a text for the message after the appointment, or switch it off.");
  try {
    followUp.linkUrl = parseLink(formData.get("followUp_linkUrl"), both("Link hinter dem Knopf", "Link behind the button")) ?? "";
  } catch (err) {
    if (enabled) throw err;
  }
  if (enabled && !followUp.linkUrl !== !followUp.linkLabel) throw new UserError("Der Knopf in der Nachricht nach dem Termin braucht eine Beschriftung und einen Link.", "The button in the message after the appointment needs a label and a link.");
  return followUp;
}

/** Plätze pro Termin. Einer heißt: Jeder Kunde bekommt seinen eigenen. */
function parseSeats(formData: FormData) {
  if (formData.get("kind") !== "group") return { seats: 1, showSeats: true };
  const seats = int(2, MAX_SEATS).safeParse(formData.get("seats"));
  if (!seats.success) throw new UserError(`Eine Gruppe braucht zwischen 2 und ${MAX_SEATS} Plätze.`, `A group needs between 2 and ${MAX_SEATS} places.`);
  return { seats: seats.data, showSeats: formData.get("showSeats") === "on" };
}

const TranslationForm = z.object({ language: z.enum(["DE", "EN"]), texts: z.record(z.string(), z.string().trim().max(6000)) });

/** Übersetzungen aus dem Formular. Ein leerer Text heißt: Die bisherige soll weg. */
function parseTranslation(formData: FormData): Translation {
  const sent = parseJson(formData.get("translation"));
  const parsed = TranslationForm.safeParse(sent ?? { language: "EN", texts: {} });
  if (!parsed.success) throw new UserError("Eine deiner Übersetzungen ist zu lang.", "One of your translations is too long.");
  return { ...parsed.data, auto: formData.get("translation_auto") === "on" };
}

/** Behält nur, was zu den heutigen Texten gehört. Was das Formular nicht kannte, bleibt stehen, z.B. aus einem anderen Tab. */
export function mergeTranslation(data: Parameters<typeof customerTexts>[0] & { translation: Translation }, stored?: unknown): Translation {
  const before = readTranslation(stored);
  const { language, texts, auto } = data.translation;
  const known = before.language === language ? before.texts : {};
  return { auto, language, texts: onlyFor(customerTexts(data, { all: true }), { ...known, ...texts }) };
}

/** Prüft das Formular eines Meeting-Typs. Alles darin kommt vom Browser. */
export function parseEventTypeForm(formData: FormData) {
  const { visibility, chooseDuration, ...fields } = EventTypeForm.parse(Object.fromEntries(formData));
  const places = parseSeats(formData);
  // Bei Gruppen gilt für alle dasselbe, deshalb verhandelt und bestätigt niemand einzeln
  const group = places.seats > 1;
  const data = {
    ...fields,
    ...places,
    requiresConfirmation: fields.requiresConfirmation && !group,
    // Aussuchen lässt sich nur jemand, wenn sonst reihum eine Person dran ist
    hostChoice: fields.hostChoice && !group && fields.mode === "ROUND_ROBIN",
    maxGuests: group ? Math.min(fields.maxGuests, places.seats - 1) : fields.maxGuests,
    moreDurations: chooseDuration && !group ? parseDurations(formData, fields.durationMin) : [],
    hours: parseHours(formData),
    ...parsePeriod(formData),
    redirectUrl: parseLink(formData.get("redirectUrl"), both("Danach weiterleiten", "Then redirect to")),
    followUp: parseFollowUp(formData),
    active: visibility !== "off",
    // Pausiert bleibt gespeichert, ob der Meeting-Typ vorher auf der Buchungsseite stand
    listed: visibility === "off" ? undefined : visibility === "public",
  };
  if (data.locationType === "CUSTOM_LINK" && !/^https?:\/\/[^\s]+$/i.test(data.locationValue ?? "")) {
    throw new UserError("Bitte beim Ort den vollständigen Link angeben, z.B. https://meet.firma.de/raum", "Please enter the full link under location, e.g. https://meet.company.com/room");
  }
  const picked = formData.getAll("hostIds").map(String);
  const hosts = (data.mode === "SINGLE" ? picked.slice(0, 1) : picked).map((userId) => ({
    userId,
    required: formData.get(`optional_${userId}`) !== "on",
    weight: Math.min(10, Math.max(1, Math.round(Number(formData.get(`weight_${userId}`))) || 1)),
  }));
  if (!hosts.length) throw new UserError("Wähle mindestens eine Person als Gastgeber.", "Choose at least one person as host.");
  if (data.mode === "COLLECTIVE" && hosts.every((h) => !h.required)) throw new UserError("Mindestens eine Person muss bei den Terminen dabei sein.", "At least one person must be at the appointments.");
  const negotiation = NegotiationRulesSchema.parse({
    enabled: formData.get("neg_enabled") === "on" && !group,
    hours: parseAssistantHours(formData, formData.get("neg_enabled") === "on" && !group),
    minNoticeMin: Number(formData.get("neg_minNoticeMin") ?? 120),
    approval: formData.get("neg_approval") || undefined,
    maxTurns: Number(formData.get("neg_maxTurns") ?? 12),
    instructions: String(formData.get("neg_instructions") ?? "").slice(0, 2000),
  });
  const intake = IntakeConfigSchema.parse({
    enabled: formData.get("intake_enabled") === "on",
    mode: formData.get("intake_mode") === "chat" && !group ? "chat" : "form",
    intro: String(formData.get("intake_intro") ?? "").slice(0, 500),
    questions: parseQuestions(formData.get("intake_questions")),
  });
  if (intake.enabled && !intake.questions.length) throw new UserError("Trage im Buchungsformular mindestens eine Frage ein oder schalte die eigenen Fragen aus.", "Enter at least one question in the booking form or switch off your own questions.");
  return { data: { ...data, negotiation, intake, translation: parseTranslation(formData), slug: slugify(data.slug || data.title) }, hosts };
}
