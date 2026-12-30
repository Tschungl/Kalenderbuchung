import type { Language } from "@prisma/client";
import { mentionsLink } from "@/lib/links";
import { pageTexts } from "@/lib/texts/page";
import { voiceOf } from "@/lib/texts/voice";
import { inLanguage } from "@/lib/translation";

type Titled = {
  groupId: string | null;
  language: Language;
  /** Gesetzt, wenn das Team den Termin eingetragen hat */
  enteredById?: string | null;
  eventType: { title: string; translation?: unknown };
  organization: { name: string; companyName: string | null; salutation: string };
  attendees: { name: string; company: string | null; isGuest: boolean }[];
};

/** Outlook nimmt höchstens 255 Zeichen an */
const MAX_LENGTH = 250;

/** So heißt die eigene Firma im Betreff */
export const ownCompany = (org: { name: string; companyName: string | null }) => org.companyName || org.name;

/** „Kim Muster (Muster GmbH)“, ohne Firma nur der Name */
export const withCompany = ({ name, company }: { name: string; company: string | null }) => (company ? `${name} (${company})` : name);

/**
 * Betreff eines Termins im Kalender und bei Zoom, mit beiden Firmen: „Beratung: Asimily und Muster GmbH (Kim Muster) (DE)“.
 * Der Titel steht dort in der Sprache des Kunden. Hat er keine Firma angegeben, steht dort sein Name. Am Ende steht die Sprache, in der gebucht wurde.
 * Bei Gruppen erfährt niemand, wer sonst noch kommt.
 */
export function appointmentSubject({ groupId, language, enteredById, eventType, organization, attendees }: Titled) {
  const { title } = inLanguage(eventType, language);
  const own = ownCompany(organization);
  const customer = attendees.find((a) => !a.isGuest) ?? attendees[0];
  if (groupId || !customer) return `${title} (${own})`;
  // Die Einladung geht an jede Adresse aus dem Formular. Sieht die Firma aus wie eine Webseite, bliebe sonst Platz für Werbung.
  const company = customer.company && (enteredById || !mentionsLink(customer.company)) ? customer.company : null;
  const { and } = pageTexts(voiceOf(language, organization.salutation));
  const subject = `${title}: ${own} ${and} ${company ? `${company} (${customer.name})` : customer.name}`;
  const spoken = ` (${language})`;
  const room = MAX_LENGTH - spoken.length;
  return `${subject.length > room ? `${subject.slice(0, room - 1).trimEnd()}…` : subject}${spoken}`;
}
