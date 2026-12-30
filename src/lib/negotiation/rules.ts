/**
 * Regeln für die KI-Verhandlung. Sie legen fest, wie weit der Agent über die
 * normalen Buchungszeiten hinausgehen darf. Alles, was der Agent anbietet oder
 * bucht, wird serverseitig gegen diese Regeln geprüft.
 */
import { z } from "zod";
import type { Slot, TimeRange, WeeklyHours } from "@/lib/availability";

const time = z.string().regex(/^\d{2}:\d{2}$/);
const WORKDAYS = ["1", "2", "3", "4", "5"];
/** Diese Tage gibt der Gastgeber immer selbst frei */
const WEEKEND = ["6", "7"];
const onDays = (days: string[], range: TimeRange): WeeklyHours => Object.fromEntries(days.map((day) => [day, [range]]));

export const NegotiationRulesSchema = z.object({
  enabled: z.boolean().default(false),
  /** Was der Assistent je Wochentag zusätzlich zu den regulären Zeiten anbieten darf, z.B. früher, später oder am Samstag */
  hours: z.record(z.string(), z.array(z.object({ start: time, end: time }))).default(onDays(WORKDAYS, { start: "08:00", end: "19:00" })),
  /** Kürzere Vorlaufzeit als regulär, in Minuten */
  minNoticeMin: z.number().int().min(0).default(120),
  /** Was der Gastgeber freigibt: jeden Termin des Assistenten, nur Zeiten außerhalb der regulären oder nichts (außer am Wochenende) */
  approval: z.enum(["always", "outside", "never"]).default("always"),
  /** Maximale Anzahl Kundennachrichten pro Verhandlung */
  maxTurns: z.number().int().min(1).max(50).default(12),
  /** Zusätzliche Hinweise für den Agenten (Ton, Besonderheiten) */
  instructions: z.string().max(2000).default(""),
});

export type NegotiationRules = z.infer<typeof NegotiationRulesSchema>;

export const DEFAULT_RULES: NegotiationRules = NegotiationRulesSchema.parse({});

/** So sah es früher aus: eine Spanne für alle Tage. „Erst freigeben“ verstanden Gastgeber so, dass es für jeden Termin gilt. */
type OldRules = { extendedStart?: string; extendedEnd?: string; allowWeekends?: boolean; autoBookExtended?: boolean };

function upgrade(value: OldRules & Partial<NegotiationRules>) {
  const { extendedStart: start = "08:00", extendedEnd: end = "19:00", allowWeekends, autoBookExtended, ...rules } = value;
  return {
    ...rules,
    hours: rules.hours ?? onDays(allowWeekends ? [...WORKDAYS, ...WEEKEND] : WORKDAYS, { start, end }),
    approval: rules.approval ?? (autoBookExtended ? "never" : "always"),
  };
}

export function parseRules(value: unknown): NegotiationRules {
  const parsed = NegotiationRulesSchema.safeParse(upgrade(value ?? {}));
  return parsed.success ? parsed.data : DEFAULT_RULES;
}

/** So viele Zeiten kann ein Kunde dem Gastgeber auf einmal vorschlagen */
export const MAX_SUGGESTIONS = 3;

/** Ist jeder Termin, den der Assistent vereinbart, zuerst nur eine Anfrage? */
export const assistantAsksFirst = (et: { requiresConfirmation: boolean }, rules: NegotiationRules) =>
  et.requiresConfirmation || (rules.enabled && rules.approval === "always");

/**
 * Erweitert die Wochenzeiten eines Gastgebers um die erlaubten Verhandlungszeiten. Die regulären Fenster
 * bleiben einzeln stehen, weil das Zeitraster mit jedem Fenster beginnt: so sind alle regulär buchbaren
 * Zeiten auch unter den erweiterten.
 */
export function extendWeekly(weekly: WeeklyHours, rules: NegotiationRules): WeeklyHours {
  const result: WeeklyHours = { ...weekly };
  const byStart = (x: TimeRange, y: TimeRange) => x.start.localeCompare(y.start);
  for (const [day, extra] of Object.entries(rules.hours)) {
    const regular = [...(weekly[day as keyof WeeklyHours] ?? [])].sort(byStart);
    const windows = [...regular];
    for (const { start, end } of extra) {
      // Nur was außerhalb der regulären Fenster liegt, kommt dazu
      let at = start;
      for (const r of regular) {
        if (r.start > at) windows.push({ start: at, end: r.start < end ? r.start : end });
        if (r.end > at) at = r.end;
        if (at >= end) break;
      }
      if (end > at) windows.push({ start: at, end });
    }
    if (windows.length) result[day as keyof WeeklyHours] = windows.sort(byStart);
  }
  return result;
}

export type SlotKind = "regular" | "auto" | "approval";
export type ClassifiedSlot = { start: string; end: string; kind: SlotKind };

function isWeekend(date: Date, timeZone: string) {
  const day = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" }).format(date);
  return day === "Sat" || day === "Sun";
}

/**
 * Ordnet erweiterte Slots ein:
 * - regular: auch regulär buchbar
 * - auto: Ausnahmezeit, die ohne Rückfrage gebucht werden darf
 * - approval: Ausnahmezeit, die der Gastgeber freigeben muss
 */
export function classifySlots(
  regular: Slot[],
  extended: Slot[],
  rules: NegotiationRules,
  timeZone: string,
): ClassifiedSlot[] {
  const regularStarts = new Set(regular.map((s) => s.start.getTime()));
  return extended.map((s) => {
    let kind: SlotKind = "approval";
    if (regularStarts.has(s.start.getTime())) kind = "regular";
    else if (rules.approval === "never" && !isWeekend(s.start, timeZone)) kind = "auto";
    return { start: s.start.toISOString(), end: s.end.toISOString(), kind };
  });
}
