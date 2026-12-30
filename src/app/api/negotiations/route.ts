import { randomUUID } from "node:crypto";
import { z } from "zod";
import { withDuration } from "@/lib/bookable";
import { customerRoute } from "@/lib/customerRoute";
import { checkOpenLimit } from "@/lib/customerLimit";
import { db } from "@/lib/db";
import { intakeActive, parseIntake } from "@/lib/intake";
import { negotiationAvailable, runNegotiationTurn } from "@/lib/negotiation/agent";
import { parseRules } from "@/lib/negotiation/rules";
import { checkSolution } from "@/lib/security/botCheck";
import { pageLanguage, readJson } from "@/lib/security/http";
import { getSlotsForEventType, loadEventType, onlyAt } from "@/lib/slots";
import { CustomerError } from "@/lib/texts/errors";
import { companySchema, durationSchema, emailSchema, instantSchema, issueText, nameSchema, proofSchema, timeZoneSchema } from "@/lib/validation";
import { readWish } from "@/lib/wish";

/** Obergrenze pro Organisation und Tag, damit niemand die KI-Kosten hochtreiben kann */
const DAILY_LIMIT = Number(process.env.NEGOTIATION_DAILY_LIMIT) || 200;

const Body = z.object({
  org: z.string().min(1).max(80),
  event: z.string().min(1).max(80),
  name: nameSchema,
  email: emailSchema,
  company: companySchema,
  timeZone: timeZoneSchema,
  /** Erste Nachricht; fehlt sie, beginnt der Assistent mit den Vorabfragen */
  message: z.string().trim().min(1).max(1000).optional(),
  /** Vorab gewählte Zeit (bei Vorabfragen) */
  start: instantSchema.optional(),
  duration: durationSchema.optional(),
  /** Vom Kunden ausgesuchte Person */
  host: z.string().max(100).optional(),
  followUpAllowed: z.boolean().default(false),
  proof: proofSchema,
});

/** POST /api/negotiations?lang=de  ->  Gespräch mit dem Assistenten beginnen (erste Kundennachricht) */
export const POST = customerRoute("negotiation", async (req) => {
  if (!negotiationAvailable()) throw new CustomerError((tx) => tx.assistantOff, 503);
  const parsed = Body.safeParse(await readJson(req));
  if (!parsed.success) throw new CustomerError(issueText(parsed.error));
  const { org, event, name, email, company, timeZone, message, start, duration, host, followUpAllowed, proof } = parsed.data;
  checkSolution(proof, randomUUID());

  const found = await loadEventType(org, event);
  const intake = intakeActive(parseIntake(found?.intake));
  if (!found || (!parseRules(found.negotiation).enabled && !intake)) throw new CustomerError((tx) => tx.assistantOff, 404);
  const et = withDuration(found, duration);
  if (!et) throw new CustomerError((tx) => tx.durationGone);
  if (!message && !intake) throw new CustomerError((tx) => tx.messageMissing);
  const { onlyHosts } = readWish(et, host);

  // Vorab gewählte Zeit prüfen; nur eine freie reguläre Zeit wird übernommen
  const preferred = intake ? start : undefined;
  if (preferred) {
    const [slot] = await getSlotsForEventType(onlyAt(et, onlyHosts), preferred, new Date(preferred.getTime() + et.durationMin * 60_000));
    if (!slot) throw new CustomerError((tx) => tx.taken, 409);
  }
  // Sonst erführe der Kunde erst am Ende des Gesprächs, dass er nicht buchen kann
  await checkOpenLimit(db, et, email);
  // Höchstens 5 Gespräche pro E-Mail und Tag, dazu eine Obergrenze für die ganze Organisation
  const createdAt = { gt: new Date(Date.now() - 86400_000) };
  const [recent, today] = await Promise.all([
    db.negotiation.count({ where: { customerEmail: email, createdAt } }),
    db.negotiation.count({ where: { organizationId: et.organizationId, createdAt } }),
  ]);
  if (recent >= 5 || today >= DAILY_LIMIT) {
    if (today >= DAILY_LIMIT) console.warn(`[negotiation] Tageslimit für Organisation ${et.organizationId} erreicht (${DAILY_LIMIT})`);
    throw new CustomerError((tx) => tx.assistantLimit, 429);
  }

  const neg = await db.negotiation.create({
    data: {
      organizationId: et.organizationId,
      eventTypeId: et.id,
      customerName: name,
      customerEmail: email,
      customerCompany: company || null,
      timeZone,
      language: pageLanguage(req, et),
      preferredStart: preferred,
      durationMin: et.durationMin,
      wishedHostId: onlyHosts?.[0],
      followUpAllowed,
    },
  });
  try {
    const result = message
      ? await runNegotiationTurn(neg.id, message)
      : await runNegotiationTurn(neg.id, "[Der Kunde hat Name und E-Mail angegeben und möchte buchen. Begrüße ihn kurz und beginne mit den Vorabfragen.]", { hidden: true });
    return { token: neg.token, ...result };
  } catch (err) {
    // Ohne erste Antwort gibt es kein Gespräch. Der nächste Versuch beginnt neu und zählt nicht doppelt.
    await db.negotiation.deleteMany({ where: { id: neg.id, status: "OPEN" } });
    throw err;
  }
});
