/**
 * Anrede der Kunden (pro Organisation einstellbar): alle festen Texte, die Kunden
 * und Gäste auf Buchungsseiten, im Chat und in Mails sehen. Ohne Abhängigkeiten,
 * damit auch Client-Komponenten es nutzen können.
 */
export type Anrede = "SIE" | "DU";

export const SALUTATIONS = { SIE: "Sie (förmlich)", DU: "Du (persönlich)" } as const;

const SIE = {
  yourTimeZone: "Zeiten in Ihrer Zeitzone",
  tellUsWhen: "Sagen Sie uns, wann es Ihnen passt",
  intakeIntroDefault: "Unser KI-Assistent klärt kurz ein paar Punkte und bucht dann den Termin für Sie.",
  negotiationIntro: "Schreiben Sie kurz, wann es Ihnen passt. Unser KI-Assistent sucht Alternativen und fragt bei Bedarf beim Gastgeber nach.",
  aiNotice: "Hier antwortet eine KI, kein Mensch. Bitte schreiben Sie nichts Vertrauliches.",
  privacy: "Wie wir mit Ihren Daten umgehen, steht in der",
  yourAnswer: "Ihre Antwort",
  whenSuitsYou: "Wann passt es Ihnen?",
  waitingForHost: "Wir fragen beim Gastgeber nach. Sie bekommen eine E-Mail.",
  waitingForHostError: "Wir warten noch auf die Rückmeldung des Gastgebers. Sie bekommen eine E-Mail.",
  maxTurns: "Die maximale Anzahl Nachrichten ist erreicht. Bitte wenden Sie sich direkt an den Gastgeber.",
  bookedFallback: "Ihr Termin ist gebucht. Die Einladung kommt per E-Mail.",
  retryFallback: "Entschuldigung, das hat gerade nicht geklappt. Möchten Sie es noch einmal versuchen?",
  refusalFallback: "Dabei kann ich leider nicht helfen. Gern suche ich mit Ihnen einen passenden Termin.",
  hello: (name?: string) => (name ? `Guten Tag ${name},` : "Guten Tag,"),
  confirmed: (title: string, host: string, rescheduled: boolean) =>
    `Ihr Termin "${title}" mit ${host} ist ${rescheduled ? "verschoben und neu " : ""}bestätigt.`,
  guestInvited: (booker: string, title: string, host: string, rescheduled: boolean) =>
    `${booker} hat Sie zum Termin "${title}" mit ${host} eingeladen.${rescheduled ? " Der Termin wurde verschoben." : ""}`,
  guestCalendarNote: (booker: string) =>
    `Die Einladung für Ihren Kalender kommt in einer separaten Mail. Verschieben oder absagen kann ${booker}.`,
  tooLateToChange: (deadline: string) => `Verschieben oder absagen war bis ${deadline} möglich. Bitte wenden Sie sich direkt an den Gastgeber:`,
  cancelledByYou: (title: string, host: string) => `Sie haben den Termin "${title}" mit ${host} abgesagt.`,
  cancelledByHost: (title: string, host: string) => `Ihr Termin "${title}" mit ${host} wurde leider abgesagt.`,
  guestCancelled: (title: string, host: string) => `der Termin "${title}" mit ${host}, zu dem Sie eingeladen waren, wurde abgesagt.`,
  guestCannotChange: (booker: string) => `Verschieben oder absagen kann ${booker}. Wenn Sie nicht teilnehmen können, geben Sie bitte dort Bescheid.`,
  reminder: (title: string, org: string) => `wir erinnern Sie an den Termin "${title}" (${org}).`,
  declined: (title: string, when: string) => `die angefragte Zeit für "${title}" (${when}) ist leider nicht möglich.`,
  invitedAlso: (names: string) => `Eine Kalendereinladung ist unterwegs, auch an ${names}.`,
  waitForConfirmation: "Sie bekommen eine E-Mail, sobald der Termin bestätigt ist.",
  requestSent: "Ihre Anfrage ist gesendet. Sie bekommen eine E-Mail, sobald der Termin bestätigt ist.",
  oldTimeStands: "Ihr bisheriger Termin gilt, bis die neue Zeit bestätigt ist.",
  oldTimeRemains: "Ihr bisheriger Termin bleibt bestehen.",
  requestReceived: (title: string, host: string) => `Ihre Anfrage für "${title}" mit ${host} ist angekommen. Sie bekommen eine E-Mail, sobald der Termin bestätigt ist.`,
  requestDeclined: (title: string, host: string) => `${host} kann Ihre Anfrage für "${title}" leider nicht annehmen.`,
  requestExpired: (title: string, host: string) => `Ihre Anfrage für "${title}" mit ${host} wurde leider nicht rechtzeitig bestätigt.`,
  requestWithdrawn: (title: string, host: string) => `Sie haben Ihre Anfrage für "${title}" mit ${host} zurückgezogen.`,
  aiAddress: "Sprich den Kunden mit „Sie“ an (förmlich).",
};

type Texts = typeof SIE;

const DU: Texts = {
  yourTimeZone: "Zeiten in deiner Zeitzone",
  tellUsWhen: "Sag uns, wann es dir passt",
  intakeIntroDefault: "Unser KI-Assistent klärt kurz ein paar Punkte und bucht dann den Termin für dich.",
  negotiationIntro: "Schreib kurz, wann es dir passt. Unser KI-Assistent sucht Alternativen und fragt bei Bedarf beim Gastgeber nach.",
  aiNotice: "Hier antwortet eine KI, kein Mensch. Bitte schreib nichts Vertrauliches.",
  privacy: "Wie wir mit deinen Daten umgehen, steht in der",
  yourAnswer: "Deine Antwort",
  whenSuitsYou: "Wann passt es dir?",
  waitingForHost: "Wir fragen beim Gastgeber nach. Du bekommst eine E-Mail.",
  waitingForHostError: "Wir warten noch auf die Rückmeldung des Gastgebers. Du bekommst eine E-Mail.",
  maxTurns: "Die maximale Anzahl Nachrichten ist erreicht. Bitte wende dich direkt an den Gastgeber.",
  bookedFallback: "Dein Termin ist gebucht. Die Einladung kommt per E-Mail.",
  retryFallback: "Entschuldige, das hat gerade nicht geklappt. Magst du es noch einmal versuchen?",
  refusalFallback: "Dabei kann ich leider nicht helfen. Lass uns gern einen passenden Termin suchen.",
  hello: (name?: string) => (name ? `Hallo ${name},` : "Hallo,"),
  confirmed: (title, host, rescheduled) => `dein Termin "${title}" mit ${host} ist ${rescheduled ? "verschoben und neu " : ""}bestätigt.`,
  guestInvited: (booker, title, host, rescheduled) =>
    `${booker} hat dich zum Termin "${title}" mit ${host} eingeladen.${rescheduled ? " Der Termin wurde verschoben." : ""}`,
  guestCalendarNote: (booker) => `Die Einladung für deinen Kalender kommt in einer separaten Mail. Verschieben oder absagen kann ${booker}.`,
  tooLateToChange: (deadline) => `Verschieben oder absagen war bis ${deadline} möglich. Bitte wende dich direkt an den Gastgeber:`,
  cancelledByYou: (title, host) => `du hast den Termin "${title}" mit ${host} abgesagt.`,
  cancelledByHost: (title, host) => `dein Termin "${title}" mit ${host} wurde leider abgesagt.`,
  guestCancelled: (title, host) => `der Termin "${title}" mit ${host}, zu dem du eingeladen warst, wurde abgesagt.`,
  guestCannotChange: (booker) => `Verschieben oder absagen kann ${booker}. Wenn du nicht teilnehmen kannst, gib bitte dort Bescheid.`,
  reminder: (title, org) => `kurze Erinnerung an den Termin "${title}" (${org}).`,
  declined: (title, when) => `die angefragte Zeit für "${title}" (${when}) ist leider nicht möglich.`,
  invitedAlso: (names) => `Eine Kalendereinladung ist unterwegs, auch an ${names}.`,
  waitForConfirmation: "Du bekommst eine E-Mail, sobald der Termin bestätigt ist.",
  requestSent: "Deine Anfrage ist gesendet. Du bekommst eine E-Mail, sobald der Termin bestätigt ist.",
  oldTimeStands: "Dein bisheriger Termin gilt, bis die neue Zeit bestätigt ist.",
  oldTimeRemains: "Dein bisheriger Termin bleibt bestehen.",
  requestReceived: (title, host) => `deine Anfrage für "${title}" mit ${host} ist angekommen. Du bekommst eine E-Mail, sobald der Termin bestätigt ist.`,
  requestDeclined: (title, host) => `${host} kann deine Anfrage für "${title}" leider nicht annehmen.`,
  requestExpired: (title, host) => `deine Anfrage für "${title}" mit ${host} wurde leider nicht rechtzeitig bestätigt.`,
  requestWithdrawn: (title, host) => `du hast deine Anfrage für "${title}" mit ${host} zurückgezogen.`,
  aiAddress: "Duze den Kunden (persönlich, aber höflich).",
};

export function t(anrede: string | null | undefined): Texts {
  return anrede === "DU" ? DU : SIE;
}
