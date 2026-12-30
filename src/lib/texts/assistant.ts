import type { Voice } from "./voice";

/** Was der KI-Assistent über die Ansprache wissen muss, und Sätze für den Fall, dass er selbst nichts Brauchbares schreibt */
const SIE = {
  address: "Der Kunde sieht die Buchungsseite auf Deutsch. Sprich ihn mit „Sie“ an (förmlich), in anderen Sprachen in der passenden höflichen Form.",
  booked: "Ihr Termin ist gebucht. Die Einladung kommt per E-Mail.",
  retry: "Entschuldigung, das hat gerade nicht geklappt. Möchten Sie es noch einmal versuchen?",
  refusal: "Dabei kann ich leider nicht helfen. Gern suche ich mit Ihnen einen passenden Termin.",
  /** Notizen im Gespräch, nachdem der Gastgeber über eine Zeit entschieden hat */
  timeApproved: (when: string) => `Der Gastgeber hat ${when} freigegeben. Der Termin ist gebucht.`,
  timeDeclined: (when: string) => `Die Zeit ${when} ist leider nicht möglich.`,
  timesDeclined: (times: string) => `Diese Zeiten sind leider nicht möglich: ${times}.`,
};

type AssistantTexts = typeof SIE;

const DU: AssistantTexts = {
  ...SIE,
  address: "Der Kunde sieht die Buchungsseite auf Deutsch. Duze ihn (persönlich, aber höflich), in anderen Sprachen in der passenden höflichen Form.",
  booked: "Dein Termin ist gebucht. Die Einladung kommt per E-Mail.",
  retry: "Entschuldige, das hat gerade nicht geklappt. Magst du es noch einmal versuchen?",
  refusal: "Dabei kann ich leider nicht helfen. Lass uns gern einen passenden Termin suchen.",
};

const EN: AssistantTexts = {
  address: "Der Kunde sieht die Buchungsseite auf Englisch. Schreib Englisch, auch in der ersten Nachricht. Wechselt er die Sprache, wechselst du mit.",
  booked: "Your appointment is booked. The invitation will arrive by email.",
  retry: "Sorry, that didn’t work just now. Would you like to try again?",
  refusal: "I’m afraid I can’t help with that. I’m happy to help you find a suitable time, though.",
  timeApproved: (when) => `The host has approved ${when}. The appointment is booked.`,
  timeDeclined: (when) => `Unfortunately, ${when} is not possible.`,
  timesDeclined: (times) => `Unfortunately, these times are not possible: ${times}.`,
};

const TEXTS: Record<Voice, AssistantTexts> = { SIE, DU, EN };

export const assistantTexts = (voice: Voice) => TEXTS[voice];
