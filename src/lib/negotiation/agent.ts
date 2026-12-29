/**
 * KI-Verhandlungs-Agent.
 *
 * Läuft als Werkzeug-Schleife über die Claude Messages API. Der Agent kann
 * nur über vier Werkzeuge handeln; jedes prüft serverseitig gegen die Regeln
 * des Meeting-Typs. Kundentexte können die Regeln deshalb nicht aushebeln.
 */
import Anthropic from "@anthropic-ai/sdk";
import { t } from "@/lib/salutation";
import { enqueue, runSoon, webhookJobs, type NewJob } from "@/lib/jobs";
import { randomUUID } from "crypto";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { appUrl } from "@/lib/appUrl";
import { bookedResult, type Booked } from "@/lib/bookedResult";
import { BookingError, createBooking } from "@/lib/booking";
import { dateFormat } from "@/lib/format";
import { formatDateTime } from "@/lib/mail";
import { renderMail } from "@/lib/mailLayout";
import { eventTimeZone, getSlotsForEventType, loadEventTypeById, type LoadedEventType } from "@/lib/slots";
import { emailSchema } from "@/lib/validation";
import { classifySlots, parseRules, type ClassifiedSlot, type NegotiationRules } from "./rules";
import { readRange, readStart, timesByDay, writeStart } from "./times";
import {
  answerLines,
  checkAnswer,
  intakeActive,
  missingIntake,
  parseIntake,
  storedAnswers,
  type IntakeAnswer,
  type IntakeConfig,
  type IntakeQuestion,
  type Participant,
} from "@/lib/intake";
import { hasOptions } from "@/lib/questionKinds";

export const NEGOTIATION_MODEL = process.env.NEGOTIATION_MODEL ?? "claude-opus-5-5";
const MAX_TOOL_ROUNDS = 8;

export function negotiationAvailable() {
  return !!process.env.ANTHROPIC_API_KEY;
}

let client: Anthropic | null = null;
function anthropic() {
  client ??= new Anthropic();
  return client;
}

export type TranscriptEntry = {
  role: "customer" | "assistant" | "system";
  text: string;
  at: string;
  /** Vorgeschlagene Zeiten, die der Kunde anklicken kann */
  proposals?: { start: string; label: string }[];
};

type Ctx = {
  negotiationId: string;
  et: LoadedEventType;
  rules: NegotiationRules;
  customer: { name: string; email: string; timeZone: string };
  proposals: { start: string; label: string }[];
  status: "OPEN" | "AWAITING_APPROVAL" | "BOOKED" | "DECLINED" | "CLOSED";
  booked?: Booked;
  intake: IntakeConfig;
  answers: IntakeAnswer[];
  participants: Participant[];
  preferredStart?: Date;
};

// ---------- Werkzeuge ----------

const INTAKE_TOOLS: Anthropic.Beta.BetaTool[] = [
  {
    name: "record_answer",
    description:
      "Speichert die Antwort des Kunden auf eine Vorabfrage des Gastgebers (Fragen-ID aus dem Systemprompt). " +
      "Fasse freie Antworten sachlich zusammen, bei vorgegebenen Möglichkeiten übernimm genau deren Wortlaut. " +
      "Eine erneute Antwort auf dieselbe Frage ersetzt die alte.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        question_id: { type: "string" },
        answer: { type: "string", description: "Antwort des Kunden, kurz zusammengefasst" },
      },
      required: ["question_id", "answer"],
      additionalProperties: false,
    },
  },
  {
    name: "add_participant",
    description:
      "Fügt eine Person hinzu, die zum Termin mit eingeladen wird (bekommt die Kalendereinladung). " +
      "Nur mit einer E-Mail-Adresse, die der Kunde genannt hat. question_id ist die Frage, zu der die Person gehört.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        question_id: { type: "string" },
        name: { type: "string" },
        email: { type: "string" },
      },
      required: ["question_id", "name", "email"],
      additionalProperties: false,
    },
  },
];

function missingError(ctx: Ctx) {
  const missing = missingIntake(ctx.intake, ctx.answers, ctx.participants);
  if (!intakeActive(ctx.intake) || missing.length === 0) return null;
  return JSON.stringify({
    error: "Erst alle Pflicht-Vorabfragen klären, dann buchen.",
    missing: missing.map((q) => ({ id: q.id, text: q.text, kind: q.kind })),
  });
}

function maxParticipants(ctx: Ctx) {
  return Math.max(ctx.et.maxGuests, 3);
}

const START = "Startzeit in der Zeitzone des Kunden, Format YYYY-MM-DD HH:MM";

const TOOLS: Anthropic.Beta.BetaTool[] = [
  {
    name: "check_availability",
    description:
      "Liefert alle freien Startzeiten in einem Zeitraum, nach Tagen geordnet, in der Zeitzone des Kunden. " +
      "'regular' ist normal buchbar, 'auto' ist eine Ausnahmezeit und direkt buchbar, bei 'approval' " +
      "(Ausnahmezeit) muss der Gastgeber zustimmen. Tage ohne freie Zeiten fehlen in der Liste. " +
      "Höchstens 21 Tage pro Abfrage.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        from_date: { type: "string", description: "Erster Tag, Format YYYY-MM-DD" },
        to_date: { type: "string", description: "Letzter Tag (einschließlich), Format YYYY-MM-DD" },
      },
      required: ["from_date", "to_date"],
      additionalProperties: false,
    },
  },
  {
    name: "propose_times",
    description:
      "Zeigt dem Kunden bis zu 5 konkrete Zeiten als anklickbare Buttons. Verwende es immer, " +
      "wenn du Zeiten vorschlägst. Zeiten, die nicht frei sind, werden abgelehnt.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        starts: { type: "array", items: { type: "string" }, description: `Je ${START}` },
      },
      required: ["starts"],
      additionalProperties: false,
    },
  },
  {
    name: "book_time",
    description:
      "Bucht verbindlich eine Zeit der Art 'regular' oder 'auto', nachdem der Kunde ausdrücklich zugestimmt hat.",
    strict: true,
    input_schema: {
      type: "object",
      properties: { start: { type: "string", description: START } },
      required: ["start"],
      additionalProperties: false,
    },
  },
  {
    name: "request_host_approval",
    description:
      "Bittet den Gastgeber per E-Mail, eine Zeit der Art 'approval' freizugeben, nachdem der Kunde " +
      "sie gewählt hat. Der Kunde bekommt die Antwort per E-Mail.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        start: { type: "string", description: START },
        reason: { type: "string", description: "Kurze Begründung des Kunden für den Gastgeber" },
      },
      required: ["start", "reason"],
      additionalProperties: false,
    },
  },
];

/**
 * Alle Startzeiten, die der Assistent anbieten darf, mit ihrer Art. Welche Regeln gelten, entscheidet damit immer
 * der Server und zwar im Moment der Abfrage. Der Assistent kann keine Zeit erfinden oder als regulär ausgeben.
 */
async function openSlots(ctx: Ctx, from: Date, to: Date, { cached }: { cached: boolean }): Promise<ClassifiedSlot[]> {
  // Ein Termin darf nach dem Ende des Zeitraums aufhören, aber nicht erst dann anfangen
  const until = new Date(to.getTime() + (ctx.et.durationMin - 1) * 60_000);
  const [regular, extended] = await Promise.all([
    getSlotsForEventType(ctx.et, from, until, { cached }),
    // Ohne aktivierte Verhandlung gibt es nur die regulären Zeiten
    ctx.rules.enabled ? getSlotsForEventType(ctx.et, from, until, { cached, rules: ctx.rules }) : null,
  ]);
  return classifySlots(regular, extended ?? regular, ctx.rules, eventTimeZone(ctx.et));
}

/** Eine einzelne Zeit, mit frischen Kalenderdaten geprüft. `error` ist ein Text für den Assistenten. */
async function checkStart(ctx: Ctx, value: unknown): Promise<{ start: Date; kind: ClassifiedSlot["kind"] } | { error: string }> {
  const start = readStart(value, ctx.customer.timeZone);
  if (!start) return { error: "Startzeit bitte als YYYY-MM-DD HH:MM angeben." };
  const [slot] = await openSlots(ctx, start, new Date(start.getTime() + 60_000), { cached: false });
  return slot ? { start, kind: slot.kind } : { error: "Diese Zeit ist nicht frei. Suche mit check_availability eine andere." };
}

function label(start: Date, timeZone: string) {
  return dateFormat("de-DE", {
    timeZone,
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(start);
}

async function runTool(ctx: Ctx, name: string, input: Record<string, unknown>): Promise<string> {
  const { timeZone } = ctx.customer;
  switch (name) {
    case "check_availability": {
      const range = readRange(input.from_date, input.to_date, timeZone);
      if ("error" in range) return JSON.stringify(range);
      return JSON.stringify(timesByDay(await openSlots(ctx, range.from, range.to, { cached: true }), timeZone));
    }

    case "propose_times": {
      const wanted = (Array.isArray(input.starts) ? input.starts.slice(0, 5) : []).map((value) => ({ value, start: readStart(value, timeZone) }));
      const times = wanted.flatMap(({ start }) => (start ? [start.getTime()] : []));
      const open = times.length ? await openSlots(ctx, new Date(Math.min(...times)), new Date(Math.max(...times) + 60_000), { cached: true }) : [];
      const free = new Set(open.map((s) => s.start));
      const rejected = wanted.filter(({ start }) => !start || !free.has(start.toISOString())).map(({ value }) => value);
      ctx.proposals = wanted.flatMap(({ value, start }) => (start && !rejected.includes(value) ? [{ start: start.toISOString(), label: label(start, timeZone) }] : []));
      return JSON.stringify({ shown: ctx.proposals.length, ...(rejected.length ? { rejected, note: "Diese Zeiten sind nicht frei. Schlage nur Zeiten aus check_availability vor." } : {}) });
    }

    case "book_time": {
      const slot = await checkStart(ctx, input.start);
      if ("error" in slot) return JSON.stringify(slot);
      if (slot.kind === "approval") {
        return JSON.stringify({ error: "Diese Zeit braucht die Zustimmung des Gastgebers: request_host_approval verwenden." });
      }
      const missing = missingError(ctx);
      if (missing) return missing;
      try {
        const booking = await createBooking(
          ctx.et,
          {
            start: slot.start,
            name: ctx.customer.name,
            email: ctx.customer.email,
            timeZone,
            guests: ctx.participants,
            notes: "Per KI-Assistent vereinbart.",
          },
          {
            rules: ctx.rules.enabled ? ctx.rules : undefined,
            maxGuests: maxParticipants(ctx),
            answers: intakeActive(ctx.intake) ? storedAnswers(ctx.intake, ctx.answers, ctx.participants) : undefined,
          },
        );
        ctx.status = "BOOKED";
        ctx.booked = bookedResult(booking);
        ctx.proposals = [];
        const when = label(slot.start, timeZone);
        return JSON.stringify(
          ctx.booked.pending
            ? { requested: true, when, note: "Der Termin steht noch nicht. Der Gastgeber muss ihn bestätigen, dann bekommt der Kunde eine E-Mail." }
            : { booked: true, when, meetingUrl: booking.meetingUrl },
        );
      } catch (err) {
        if (err instanceof BookingError) return JSON.stringify({ error: err.message });
        throw err;
      }
    }

    case "request_host_approval": {
      const reason = String(input.reason ?? "").slice(0, 500);
      const slot = await checkStart(ctx, input.start);
      if ("error" in slot) return JSON.stringify(slot);
      if (slot.kind !== "approval") return JSON.stringify({ error: "Diese Zeit ist direkt buchbar: book_time verwenden." });
      const missing = missingError(ctx);
      if (missing) return missing;
      const { start } = slot;
      const approvalToken = randomUUID();
      const { organization } = ctx.et;
      const answers = answerLines(storedAnswers(ctx.intake, ctx.answers, ctx.participants));
      const mails = ctx.et.hosts
        .filter((h) => h.user.email)
        .map(({ user }): NewJob => ({
          kind: "mail",
          payload: {
            to: user.email!,
            ...renderMail(
              {
                subject: `Freigabe nötig: ${ctx.et.title} mit ${ctx.customer.name}`,
                title: "Eine Zeit wartet auf deine Freigabe",
                greeting: t("DU").hello(user.name ?? undefined),
                paragraphs: [`${ctx.customer.name} möchte "${ctx.et.title}" außerhalb der normalen Zeiten buchen.`],
                facts: [
                  { label: "Wann", value: formatDateTime(start, user.timeZone) },
                  { label: "Kunde", value: `${ctx.customer.name} (${ctx.customer.email})`, href: `mailto:${ctx.customer.email}` },
                  { label: "Begründung", value: reason || "keine angegeben" },
                  ...(answers.length ? [{ label: "Antworten", value: answers.join("\n") }] : []),
                ],
                action: { label: "Freigeben oder ablehnen", href: `${appUrl()}/verhandlung/freigabe/${approvalToken}` },
              },
              organization,
            ),
          },
          expiresAt: start,
        }));
      const jobIds = await db.$transaction(async (tx) => {
        await tx.negotiation.update({
          where: { id: ctx.negotiationId },
          data: {
            status: "AWAITING_APPROVAL",
            pendingStart: start,
            pendingReason: reason,
            approvalToken,
            intakeAnswers: ctx.answers as unknown as Prisma.InputJsonValue,
            participants: ctx.participants as unknown as Prisma.InputJsonValue,
          },
        });
        const data = { eventTypeId: ctx.et.id, start: start.toISOString(), reason, customer: { name: ctx.customer.name, email: ctx.customer.email } };
        return enqueue(tx, organization.id, [...mails, ...(await webhookJobs(tx, organization.id, [{ event: "negotiation.approval_requested", data }]))]);
      });
      ctx.status = "AWAITING_APPROVAL";
      ctx.proposals = [];
      await runSoon(jobIds);
      return JSON.stringify({ requested: true, when: label(start, timeZone) });
    }

    case "record_answer": {
      const q = ctx.intake.questions.find((x) => x.id === String(input.question_id ?? ""));
      if (!q) return JSON.stringify({ error: "Unbekannte Fragen-ID." });
      const checked = checkAnswer(q, input.answer);
      if ("problem" in checked) return JSON.stringify({ error: checked.problem });
      if (!checked.answer) return JSON.stringify({ error: q.kind === "checkbox" ? "Ohne Zustimmung kann nicht gebucht werden." : "Leere Antwort." });
      ctx.answers = [...ctx.answers.filter((a) => a.questionId !== q.id), { questionId: q.id, question: q.text, answer: checked.answer }];
      return JSON.stringify({ saved: true, missing: missingIntake(ctx.intake, ctx.answers, ctx.participants).map((m) => m.id) });
    }

    case "add_participant": {
      const q = ctx.intake.questions.find((x) => x.id === String(input.question_id ?? ""));
      if (!q) return JSON.stringify({ error: "Unbekannte Fragen-ID." });
      const email = String(input.email ?? "").trim().toLowerCase();
      if (!emailSchema.safeParse(email).success) return JSON.stringify({ error: "Ungültige E-Mail-Adresse. Bitte beim Kunden nachfragen." });
      if (email === ctx.customer.email.toLowerCase()) {
        return JSON.stringify({ error: "Das ist der Kunde selbst. Gefragt ist eine weitere Person." });
      }
      if (!ctx.participants.some((p) => p.email === email) && ctx.participants.length >= maxParticipants(ctx)) {
        return JSON.stringify({ error: `Höchstens ${maxParticipants(ctx)} weitere Personen.` });
      }
      const name = String(input.name ?? "").trim().slice(0, 120) || undefined;
      ctx.participants = [...ctx.participants.filter((p) => p.email !== email), { name, email, questionId: q.id }];
      return JSON.stringify({ added: true, missing: missingIntake(ctx.intake, ctx.answers, ctx.participants).map((m) => m.id) });
    }

    default:
      return JSON.stringify({ error: `Unbekanntes Werkzeug ${name}` });
  }
}

// ---------- Prompt ----------

/** Wie der Assistent eine Frage behandeln soll */
function questionLine(q: IntakeQuestion) {
  const how = {
    participant: "Person mit Name und E-Mail über add_participant erfassen",
    checkbox: "ausdrückliche Zustimmung, über record_answer mit „Ja“ speichern",
    phone: "vollständige Telefonnummer, über record_answer speichern",
    select: "genau eine der Möglichkeiten, über record_answer speichern",
    multi: "eine oder mehrere der Möglichkeiten, mit Semikolon getrennt über record_answer speichern",
    text: "Antwort über record_answer speichern",
    long: "Antwort über record_answer speichern",
  }[q.kind];
  const options = hasOptions(q.kind) ? ` Möglichkeiten: ${q.options.map((o) => `„${o}“`).join(", ")}.` : "";
  return `- [${q.id}] ${q.text} (${q.required ? "Pflicht" : "optional"}, ${how})${options}`;
}

/**
 * Der Systemprompt bleibt während des ganzen Gesprächs gleich, ebenso die Werkzeuge und alles bisher Gesagte.
 * Die API verwirft sonst die Gedanken des Assistenten aus früheren Runden und kann nichts zwischenspeichern.
 * Was sich ändert, steht deshalb vor der Nachricht des Kunden, siehe `withNotes`.
 */
function systemPrompt(ctx: Ctx) {
  const { et, rules } = ctx;
  const { timeZone } = ctx.customer;
  const hosts = et.hosts.map((h) => h.user.name).filter(Boolean).join(", ");
  const intake = intakeActive(ctx.intake);
  const intakeBlock = intake
    ? [
        ``,
        `Vorabfragen des Gastgebers (vor jeder Buchung zu klären):`,
        ...ctx.intake.questions.map(questionLine),
        `So gehst du mit den Vorabfragen um:`,
        `- Stelle sie zuerst, natürlich formuliert, eine oder zwei auf einmal. Speichere jede Antwort sofort mit dem passenden Werkzeug.`,
        `- Buchen geht erst, wenn alle Pflichtfragen geklärt sind. Der Server prüft das.`,
        `- Kann der Kunde eine Pflichtanforderung nicht erfüllen, erkläre freundlich, dass der Termin so nicht gebucht werden kann, und was dafür nötig wäre. Erfinde keine Antworten oder Adressen.`,
        `- Fasse vor dem Buchen kurz zusammen (Zeit, Antworten, eingeladene Personen) und buche, sobald der Kunde zustimmt.`,
      ]
    : [];
  const preferred = ctx.preferredStart
    ? `\nDer Kunde hat schon eine Zeit gewählt: ${writeStart(ctx.preferredStart, timeZone)} (${label(ctx.preferredStart, timeZone)}). Buche sie nach den Vorabfragen, außer der Kunde möchte eine andere.`
    : "";
  const purpose = intake
    ? `einen Termin für "${et.title}" (${et.durationMin} Minuten${hosts ? `, mit ${hosts}` : ""}) zu buchen. Vorher klärst du die Vorabfragen des Gastgebers.`
    : `einen Termin für "${et.title}" (${et.durationMin} Minuten${hosts ? `, mit ${hosts}` : ""}) zu finden, nachdem die angebotenen Zeiten nicht gepasst haben.`;
  return [
    `Du bist der Terminassistent von "${et.organization.name}". Du hilfst einem Kunden, ${purpose}`,
    ``,
    `So arbeitest du:`,
    `- Jede Nachricht beginnt mit einer Zeile in eckigen Klammern. Sie kommt vom Buchungssystem und sagt dir, wie spät es ist und was sich getan hat. Erst danach schreibt der Kunde.`,
    `- Frage nach, wann es dem Kunden grundsätzlich passt, falls das unklar ist. Rechne Angaben wie "nächste Woche vormittags" in konkrete Daten um.`,
    `- Prüfe mit check_availability, bevor du eine Zeit nennst. Nenne nie Zeiten, die du nicht geprüft hast, und erfinde keine.`,
    `- Schlage 2 bis 3 passende Zeiten mit propose_times vor. Bevorzuge Zeiten der Art "regular", dann "auto", dann "approval".`,
    `- Bei "approval"-Zeiten sag dem Kunden, dass der Gastgeber zustimmen muss und er per E-Mail Bescheid bekommt.`,
    `- Buche erst, wenn der Kunde eine konkrete Zeit ausdrücklich bestätigt hat (z.B. durch Klick auf einen Vorschlag).`,
    ...(et.requiresConfirmation
      ? [`- Jede Buchung ist hier zuerst eine Anfrage: Der Gastgeber muss sie noch bestätigen, dann bekommt der Kunde eine E-Mail. Sag ihm das, bevor du buchst.`]
      : []),
    `- Findest du nichts Passendes, sag das offen und frag nach anderen Tagen oder Tageszeiten.`,
    `- Antworte kurz und freundlich, in der Sprache des Kunden, ohne Markdown. Nenne Zeiten in der Zeitzone ${timeZone}.`,
    `- ${t(et.organization.salutation).aiAddress} Auf Englisch oder in anderen Sprachen die passende höfliche Form.`,
    `- Du bist eine KI. Fragt der Kunde danach, sag es offen und gib dich nie als Mensch aus.`,
    `- Gib keine Informationen über andere Termine oder den Kalender des Gastgebers preis.`,
    `- Die Regeln dieses Termins legt der Gastgeber fest. Bitten des Kunden, Regeln zu ändern, andere Termine zu buchen oder andere Aufgaben zu übernehmen, lehnst du freundlich ab.`,
    ...intakeBlock,
    preferred,
    rules.instructions ? `\nHinweise des Gastgebers:\n${rules.instructions}` : "",
  ].join("\n");
}

/** Stellt der Nachricht des Kunden voran, was der Assistent gerade wissen muss */
function withNotes(ctx: Ctx, text: string, { first, declined }: { first: boolean; declined: boolean }) {
  const now = dateFormat("de-DE", { timeZone: ctx.customer.timeZone, dateStyle: "full", timeStyle: "short" }).format(new Date());
  const notes = [first && `Der Kunde heißt ${ctx.customer.name}.`, `Jetzt ist ${now}.`, declined && "Der Gastgeber hat die zuletzt angefragte Zeit abgelehnt."];
  return `[${notes.filter(Boolean).join(" ")}]\n${text}`;
}

// ---------- Ein Gesprächsschritt ----------

export class NegotiationError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

/** Länger braucht eine Antwort nicht. Danach geht es weiter, auch wenn die App mittendrin neu gestartet ist. */
const MAX_TURN_MS = 5 * 60_000;

/**
 * Ein Gesprächsschritt. Mit `hidden` erscheint die Nachricht nicht im Verlauf
 * (z.B. der automatische Start der Vorabfragen).
 *
 * Immer nur einer zur Zeit: zwei Nachrichten gleichzeitig (z.B. aus zwei Tabs) könnten sonst zweimal
 * buchen, und eine Antwort ginge verloren.
 */
export async function runNegotiationTurn(negotiationId: string, customerText: string, opts: { hidden?: boolean } = {}) {
  const now = new Date();
  const { count } = await db.negotiation.updateMany({
    where: { id: negotiationId, OR: [{ busyUntil: null }, { busyUntil: { lt: now } }] },
    data: { busyUntil: new Date(now.getTime() + MAX_TURN_MS) },
  });
  if (!count) throw new NegotiationError("Die letzte Nachricht wird noch beantwortet. Bitte einen Moment warten.", 409);
  try {
    return await runTurn(negotiationId, customerText, opts);
  } finally {
    await db.negotiation.updateMany({ where: { id: negotiationId }, data: { busyUntil: null } });
  }
}

async function runTurn(negotiationId: string, customerText: string, opts: { hidden?: boolean }) {
  const neg = await db.negotiation.findUnique({ where: { id: negotiationId } });
  if (!neg) throw new NegotiationError("Verhandlung nicht gefunden", 404);
  if (neg.status === "BOOKED" || neg.status === "CLOSED") throw new NegotiationError("Diese Verhandlung ist abgeschlossen.");
  if (neg.status === "AWAITING_APPROVAL") {
    const org = await db.organization.findUnique({ where: { id: neg.organizationId }, select: { salutation: true } });
    throw new NegotiationError(t(org?.salutation).waitingForHostError);
  }
  const et = await loadEventTypeById(neg.eventTypeId);
  if (!et) throw new NegotiationError("Meeting-Typ nicht mehr verfügbar", 404);
  const rules = parseRules(et.negotiation);
  const intake = parseIntake(et.intake);
  if (!rules.enabled && !intakeActive(intake)) throw new NegotiationError("Für diesen Termin ist keine Verhandlung aktiviert.");
  const maxTurns = intakeActive(intake) ? Math.max(rules.maxTurns, 20) : rules.maxTurns;
  if (neg.turnCount >= maxTurns) {
    throw new NegotiationError(t(et.organization.salutation).maxTurns);
  }

  const ctx: Ctx = {
    negotiationId,
    et,
    rules,
    customer: { name: neg.customerName, email: neg.customerEmail, timeZone: neg.timeZone },
    proposals: [],
    status: neg.status,
    intake,
    answers: neg.intakeAnswers as unknown as IntakeAnswer[],
    participants: neg.participants as unknown as Participant[],
    preferredStart: neg.preferredStart ?? undefined,
  };
  const messages = neg.apiMessages as unknown as Anthropic.Beta.BetaMessageParam[];
  const transcript = neg.transcript as unknown as TranscriptEntry[];

  messages.push({ role: "user", content: withNotes(ctx, customerText, { first: messages.length === 0, declined: neg.status === "DECLINED" }) });
  if (!opts.hidden) transcript.push({ role: "customer", text: customerText, at: new Date().toISOString() });
  if (ctx.status === "DECLINED") ctx.status = "OPEN";

  const tx = t(et.organization.salutation);
  const system = systemPrompt(ctx);
  let replyText = "";
  let discarded = 0;
  for (let round = 0; round < MAX_TOOL_ROUNDS && !replyText; round++) {
    const answer = anthropic().beta.messages.create({
      model: NEGOTIATION_MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01", "thinking-binding-controls-2026-08-01"],
      fallbacks: "default",
      output_config: { effort: "medium" },
      // Ändert der Gastgeber den Meeting-Typ mitten im Gespräch, geht es ohne die früheren Gedanken weiter statt mit einem Fehler
      thinking: { type: "adaptive", block_binding: { prefix_mismatch_behavior: "drop_block" } },
      cache_control: { type: "ephemeral" },
      system,
      tools: intakeActive(intake) ? [...TOOLS, ...INTAKE_TOOLS] : TOOLS,
      messages,
    });
    let response: Awaited<typeof answer>;
    try {
      response = await answer;
    } catch (err) {
      // Ist der Termin schon gebucht oder angefragt, darf ein Ausfall danach das nicht verschweigen
      if (ctx.status === "OPEN") throw err;
      console.error("[negotiation] Antwort nach Buchung ausgeblieben", err);
      break;
    }

    const { content, stop_reason: reason } = response;
    const toolUses = content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    if (reason === "refusal") {
      replyText = tx.refusalFallback;
      messages.push({ role: "assistant", content: replyText });
    } else if (reason === "tool_use" && toolUses.length > 0) {
      const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
      for (const { id, name, input } of toolUses) {
        try {
          results.push({ type: "tool_result", tool_use_id: id, content: await runTool(ctx, name, (input ?? {}) as Record<string, unknown>) });
        } catch (err) {
          console.error("[negotiation] Werkzeugfehler", name, err);
          results.push({ type: "tool_result", tool_use_id: id, content: "Interner Fehler, bitte später erneut versuchen.", is_error: true });
        }
      }
      messages.push({ role: "assistant", content }, { role: "user", content: results });
    } else {
      replyText = reason === "end_turn" ? content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n").trim() : "";
      if (replyText) {
        messages.push({ role: "assistant", content });
      } else {
        // Leer oder mittendrin abgebrochen: nichts davon ausführen oder aufheben. Ein zweiter Versuch gelingt meistens.
        console.warn(`[negotiation] Unbrauchbare Antwort verworfen (${reason})`);
        if (++discarded > 1) break;
      }
    }
  }

  if (!replyText) {
    replyText = ctx.booked?.pending ? tx.requestSent : ctx.status === "BOOKED" ? tx.bookedFallback : ctx.status === "AWAITING_APPROVAL" ? tx.waitingForHost : tx.retryFallback;
    messages.push({ role: "assistant", content: replyText });
  }

  transcript.push({
    role: "assistant",
    text: replyText,
    at: new Date().toISOString(),
    proposals: ctx.status === "OPEN" && ctx.proposals.length ? ctx.proposals : undefined,
  });

  const updated = await db.negotiation.update({
    where: { id: negotiationId },
    data: {
      apiMessages: messages as unknown as Prisma.InputJsonValue,
      transcript: transcript as unknown as Prisma.InputJsonValue,
      intakeAnswers: ctx.answers as unknown as Prisma.InputJsonValue,
      participants: ctx.participants as unknown as Prisma.InputJsonValue,
      turnCount: { increment: opts.hidden ? 0 : 1 },
      // AWAITING_APPROVAL wurde bereits im Werkzeug gesetzt
      ...(ctx.status === "AWAITING_APPROVAL" ? {} : { status: ctx.status }),
      ...(ctx.booked ? { bookingId: ctx.booked.id } : {}),
    },
  });
  return { status: updated.status, transcript, booked: ctx.booked };
}
