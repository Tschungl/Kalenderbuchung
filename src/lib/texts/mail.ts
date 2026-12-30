import type { ClosedBy } from "@prisma/client";
import type { Locale, Voice } from "./voice";

/** Mails an Kunden und ihre Gäste. Mails an Gastgeber stehen in src/lib/bookingMails.ts, in der Sprache, die jede Person unter „Mein Konto“ gewählt hat. */
const DE = {
  locale: "de-DE" as Locale,
  at: (title: string, when: string) => `${title} am ${when}`,
  offset(min: number) {
    if (min % 1440 === 0) return min === 1440 ? "morgen" : `in ${min / 1440} Tagen`;
    if (min % 60 === 0) return min === 60 ? "in einer Stunde" : `in ${min / 60} Stunden`;
    return `in ${min} Minuten`;
  },
  before(min: number) {
    if (min % 1440 === 0) return min === 1440 ? "einen Tag vorher" : `${min / 1440} Tage vorher`;
    if (min % 60 === 0) return min === 60 ? "eine Stunde vorher" : `${min / 60} Stunden vorher`;
    return `${min} Minuten vorher`;
  },
  facts: { when: "Wann", previous: "Bisher", current: "Bisheriger Termin", duration: "Dauer", video: "Video", place: "Ort", reason: "Grund" },
  minutes: (n: number) => `${n} Minuten`,
  change: "Verschieben oder absagen",
  changeUntil: (when: string) => `Verschieben oder absagen ist bis ${when} möglich.`,
  joinVideo: "An der Videokonferenz teilnehmen",
  addToCalendar: "In den eigenen Kalender eintragen",
  calendarFile: "Für Apple und andere Kalender liegt eine Datei bei.",

  requested: { subject: "Anfrage erhalten", title: "Die Anfrage ist da", newTime: "Neue Zeit angefragt", change: "Anfrage ändern oder zurückziehen" },
  declined: { subject: "Leider nicht möglich", title: "Der Termin kommt leider nicht zustande", again: "Andere Zeit wählen" },
  withdrawn: { subject: "Anfrage zurückgezogen", title: "Die Anfrage ist zurückgezogen" },
  created: { subject: "Bestätigt", title: "Der Termin steht" },
  restored: { subject: "Findet statt", title: "Der Termin findet statt" },
  moved: { subject: "Verschoben", title: "Der Termin ist verschoben" },
  handedOver: { subject: "Neue Ansprechperson", title: "Neue Ansprechperson für den Termin" },
  invited: { subject: "Einladung", title: (title: string) => `Einladung zu „${title}“` },
  cancelled: { subject: "Abgesagt", title: "Der Termin ist abgesagt", again: "Neuen Termin buchen" },
  reminded: { subject: "Erinnerung" },
  /** Mehrere Termine auf einmal, sie stehen gleich darunter */
  series: {
    created: { subject: "Bestätigt", title: "Die Termine stehen" },
    cancelled: { subject: "Abgesagt", title: "Die Termine sind abgesagt" },
    from: (title: string, count: number, day: string) => `${title}, ${count} Termine ab ${day}`,
    cancelledText: (title: string, host: string) => `folgende Termine „${title}“ mit ${host} wurden leider abgesagt:`,
  },
  takenOver: (title: string, host: string, previous: string) => `der Termin „${title}“ findet zur vereinbarten Zeit statt. ${host} übernimmt ihn für ${previous}.`,
  newVideoLink: "Der Link zur Videokonferenz hat sich geändert.",
  newInvitation: "Im Kalender ersetzt eine neue Einladung die bisherige.",
  /** Im Kalender-Eintrag, wenn der Kunde Internetadressen angegeben hat */
  linksHidden: "Links aus diesen Angaben sieht zum Schutz vor Missbrauch nur der Gastgeber, und zwar im Dashboard.",
  /** Der Gastgeber hat eine Zeit abgelehnt, die der KI-Assistent angefragt hat */
  timeDeclined: { subject: (when: string) => `Termin am ${when} leider nicht möglich`, title: "Diese Zeit geht leider nicht", again: "Andere Zeit finden" },
  timesDeclined: { subject: "Vorgeschlagene Zeiten leider nicht möglich", title: "Diese Zeiten gehen leider nicht" },
  requestedTimesDeclined: (title: string, times: string) => `die vorgeschlagenen Zeiten für „${title}“ sind leider nicht möglich: ${times}.`,
};

const SIE = {
  ...DE,
  hello: (name?: string) => (name ? `Guten Tag ${name},` : "Guten Tag,"),
  requestReceived: (title: string, host: string) => `Ihre Anfrage für „${title}“ mit ${host} ist angekommen. Sie bekommen eine E-Mail, sobald der Termin bestätigt ist.`,
  requestClosed: {
    HOST: (title, host) => `${host} kann Ihre Anfrage für „${title}“ leider nicht annehmen.`,
    CUSTOMER: (title, host) => `Sie haben Ihre Anfrage für „${title}“ mit ${host} zurückgezogen.`,
    TIMEOUT: (title, host) => `Ihre Anfrage für „${title}“ mit ${host} wurde leider nicht rechtzeitig bestätigt.`,
  } as Record<ClosedBy, (title: string, host: string) => string>,
  oldTimeStands: "Ihr bisheriger Termin gilt, bis die neue Zeit bestätigt ist.",
  oldTimeRemains: "Ihr bisheriger Termin bleibt bestehen.",
  confirmed: (title: string, host: string, moved: boolean) => `Ihr Termin „${title}“ mit ${host} ist ${moved ? "verschoben und neu " : ""}bestätigt.`,
  takesPlace: (title: string, host: string) => `der Termin „${title}“ mit ${host} findet wie geplant statt. Falls Sie inzwischen eine Absage aus dem Kalender bekommen haben, war das ein Versehen.`,
  cancelledByYou: (title: string, host: string) => `Sie haben den Termin „${title}“ mit ${host} abgesagt.`,
  cancelledByHost: (title: string, host: string) => `Ihr Termin „${title}“ mit ${host} wurde leider abgesagt.`,
  reminder: (title: string, org: string) => `wir erinnern Sie an den Termin „${title}“ (${org}).`,
  /** Eine Videokonferenz ohne Link, zum Beispiel weil Zoom gerade gestört war */
  linkFrom: (host: string) => `Den Link bekommen Sie von ${host}.`,
  requestedTimeDeclined: (title: string, when: string) => `die angefragte Zeit für „${title}“ (${when}) ist leider nicht möglich.`,
  followUpAgreed: "Sie bekommen diese Nachricht einmalig, weil Sie ihr bei der Buchung zugestimmt haben.",
  seriesConfirmed: (count: number, title: string, host: string) => `Ihre ${count} Termine „${title}“ mit ${host} sind bestätigt:`,
  seriesNote: (before?: string) => `Jeden Termin können Sie über seinen Link einzeln verschieben oder absagen${before ? `, und zwar bis ${before}` : ""}. Für Ihren Kalender liegen alle Termine als Datei bei.`,
  seriesStillInCalendar: "Stehen die Termine noch in Ihrem Kalender, löschen Sie sie dort bitte selbst.",

  guestInvited: (booker: string, title: string, host: string, moved: boolean) =>
    `${booker} hat Sie zum Termin „${title}“ mit ${host} eingeladen.${moved ? " Der Termin wurde verschoben." : ""}`,
  guestInvitedToSeries: (booker: string, count: number, title: string, host: string) => `${booker} hat Sie zu ${count} Terminen „${title}“ mit ${host} eingeladen:`,
  guestCalendarNote: (booker: string) => `Die Einladung für Ihren Kalender kommt in einer separaten Mail. Verschieben oder absagen kann ${booker}.`,
  guestCancelled: (title: string, host: string) => `der Termin „${title}“ mit ${host}, zu dem Sie eingeladen waren, wurde abgesagt.`,
  guestCannotChange: (booker: string) => `Verschieben oder absagen kann ${booker}. Wenn Sie nicht teilnehmen können, geben Sie bitte dort Bescheid.`,
};

export type MailTexts = typeof SIE;

const DU: MailTexts = {
  ...DE,
  hello: (name) => (name ? `Hallo ${name},` : "Hallo,"),
  requestReceived: (title, host) => `deine Anfrage für „${title}“ mit ${host} ist angekommen. Du bekommst eine E-Mail, sobald der Termin bestätigt ist.`,
  requestClosed: {
    HOST: (title, host) => `${host} kann deine Anfrage für „${title}“ leider nicht annehmen.`,
    CUSTOMER: (title, host) => `du hast deine Anfrage für „${title}“ mit ${host} zurückgezogen.`,
    TIMEOUT: (title, host) => `deine Anfrage für „${title}“ mit ${host} wurde leider nicht rechtzeitig bestätigt.`,
  },
  oldTimeStands: "Dein bisheriger Termin gilt, bis die neue Zeit bestätigt ist.",
  oldTimeRemains: "Dein bisheriger Termin bleibt bestehen.",
  confirmed: (title, host, moved) => `dein Termin „${title}“ mit ${host} ist ${moved ? "verschoben und neu " : ""}bestätigt.`,
  takesPlace: (title, host) => `der Termin „${title}“ mit ${host} findet wie geplant statt. Falls du inzwischen eine Absage aus dem Kalender bekommen hast, war das ein Versehen.`,
  cancelledByYou: (title, host) => `du hast den Termin „${title}“ mit ${host} abgesagt.`,
  cancelledByHost: (title, host) => `dein Termin „${title}“ mit ${host} wurde leider abgesagt.`,
  reminder: (title, org) => `kurze Erinnerung an den Termin „${title}“ (${org}).`,
  linkFrom: (host) => `Den Link bekommst du von ${host}.`,
  requestedTimeDeclined: (title, when) => `die angefragte Zeit für „${title}“ (${when}) ist leider nicht möglich.`,
  followUpAgreed: "Du bekommst diese Nachricht einmalig, weil du ihr bei der Buchung zugestimmt hast.",
  seriesConfirmed: (count, title, host) => `deine ${count} Termine „${title}“ mit ${host} sind bestätigt:`,
  seriesNote: (before) => `Jeden Termin kannst du über seinen Link einzeln verschieben oder absagen${before ? `, und zwar bis ${before}` : ""}. Für deinen Kalender liegen alle Termine als Datei bei.`,
  seriesStillInCalendar: "Stehen die Termine noch in deinem Kalender, lösche sie dort bitte selbst.",

  guestInvited: (booker, title, host, moved) => `${booker} hat dich zum Termin „${title}“ mit ${host} eingeladen.${moved ? " Der Termin wurde verschoben." : ""}`,
  guestInvitedToSeries: (booker, count, title, host) => `${booker} hat dich zu ${count} Terminen „${title}“ mit ${host} eingeladen:`,
  guestCalendarNote: (booker) => `Die Einladung für deinen Kalender kommt in einer separaten Mail. Verschieben oder absagen kann ${booker}.`,
  guestCancelled: (title, host) => `der Termin „${title}“ mit ${host}, zu dem du eingeladen warst, wurde abgesagt.`,
  guestCannotChange: (booker) => `Verschieben oder absagen kann ${booker}. Wenn du nicht teilnehmen kannst, gib bitte dort Bescheid.`,
};

const EN: MailTexts = {
  locale: "en-GB",
  at: (title, when) => `${title} on ${when}`,
  offset(min) {
    if (min % 1440 === 0) return min === 1440 ? "tomorrow" : `in ${min / 1440} days`;
    if (min % 60 === 0) return min === 60 ? "in one hour" : `in ${min / 60} hours`;
    return `in ${min} minutes`;
  },
  before(min) {
    if (min % 1440 === 0) return min === 1440 ? "one day before" : `${min / 1440} days before`;
    if (min % 60 === 0) return min === 60 ? "one hour before" : `${min / 60} hours before`;
    return `${min} minutes before`;
  },
  facts: { when: "When", previous: "Previously", current: "Current time", duration: "Duration", video: "Video", place: "Location", reason: "Reason" },
  minutes: (n) => `${n} minutes`,
  change: "Reschedule or cancel",
  changeUntil: (when) => `You can reschedule or cancel until ${when}.`,
  joinVideo: "Join the video call",
  addToCalendar: "Add to your calendar",
  calendarFile: "A file for Apple and other calendars is attached.",

  requested: { subject: "Request received", title: "We have received your request", newTime: "New time requested", change: "Change or withdraw the request" },
  declined: { subject: "Unfortunately not possible", title: "Unfortunately, this appointment can’t take place", again: "Choose another time" },
  withdrawn: { subject: "Request withdrawn", title: "Your request has been withdrawn" },
  created: { subject: "Confirmed", title: "Your appointment is booked" },
  restored: { subject: "Going ahead", title: "Your appointment is going ahead" },
  moved: { subject: "Rescheduled", title: "The appointment has been moved" },
  handedOver: { subject: "New contact person", title: "New contact person for your appointment" },
  invited: { subject: "Invitation", title: (title) => `Invitation to “${title}”` },
  cancelled: { subject: "Cancelled", title: "The appointment has been cancelled", again: "Book a new appointment" },
  reminded: { subject: "Reminder" },
  series: {
    created: { subject: "Confirmed", title: "Your appointments are booked" },
    cancelled: { subject: "Cancelled", title: "The appointments have been cancelled" },
    from: (title, count, day) => `${title}, ${count} appointments from ${day}`,
    cancelledText: (title, host) => `Unfortunately, these appointments “${title}” with ${host} have been cancelled:`,
  },
  takenOver: (title, host, previous) => `The appointment “${title}” will take place at the agreed time. ${host} is taking over from ${previous}.`,
  newVideoLink: "The link to the video call has changed.",
  newInvitation: "A new calendar invitation replaces the previous one.",
  linksHidden: "To prevent misuse, only the host can see links in these details, in the dashboard.",
  timeDeclined: { subject: (when) => `Appointment on ${when} is unfortunately not possible`, title: "Unfortunately, this time is not possible", again: "Find another time" },
  timesDeclined: { subject: "The suggested times are unfortunately not possible", title: "Unfortunately, these times are not possible" },
  requestedTimesDeclined: (title, times) => `Unfortunately, the times suggested for “${title}” are not possible: ${times}.`,

  hello: (name) => (name ? `Hello ${name},` : "Hello,"),
  requestReceived: (title, host) => `Your request for “${title}” with ${host} has arrived. You will receive an email as soon as the appointment is confirmed.`,
  requestClosed: {
    HOST: (title, host) => `Unfortunately, ${host} is unable to accept your request for “${title}”.`,
    CUSTOMER: (title, host) => `You have withdrawn your request for “${title}” with ${host}.`,
    TIMEOUT: (title, host) => `Unfortunately, your request for “${title}” with ${host} was not confirmed in time.`,
  },
  oldTimeStands: "Your current appointment stands until the new time is confirmed.",
  oldTimeRemains: "Your current appointment remains unchanged.",
  confirmed: (title, host, moved) => `Your appointment “${title}” with ${host} ${moved ? "has been moved and is" : "is"} confirmed.`,
  takesPlace: (title, host) => `The appointment “${title}” with ${host} is going ahead as planned. If you have received a cancellation from the calendar in the meantime, that was a mistake.`,
  cancelledByYou: (title, host) => `You have cancelled the appointment “${title}” with ${host}.`,
  cancelledByHost: (title, host) => `Unfortunately, your appointment “${title}” with ${host} has been cancelled.`,
  reminder: (title, org) => `This is a reminder of the appointment “${title}” (${org}).`,
  linkFrom: (host) => `${host} will send you the link.`,
  requestedTimeDeclined: (title, when) => `Unfortunately, the requested time for “${title}” (${when}) is not possible.`,
  followUpAgreed: "This is a one-off message. You agreed to receive it when you booked.",
  seriesConfirmed: (count, title, host) => `Your ${count} appointments “${title}” with ${host} are confirmed:`,
  seriesNote: (before) => `You can reschedule or cancel each appointment individually using its link${before ? `, up to ${before}` : ""}. A file with all appointments for your calendar is attached.`,
  seriesStillInCalendar: "If the appointments are still in your calendar, please delete them there yourself.",

  guestInvited: (booker, title, host, moved) => `${booker} has invited you to the appointment “${title}” with ${host}.${moved ? " The appointment has been moved." : ""}`,
  guestInvitedToSeries: (booker, count, title, host) => `${booker} has invited you to ${count} appointments “${title}” with ${host}:`,
  guestCalendarNote: (booker) => `The invitation for your calendar will arrive in a separate email. Only ${booker} can reschedule or cancel.`,
  guestCancelled: (title, host) => `The appointment “${title}” with ${host}, to which you were invited, has been cancelled.`,
  guestCannotChange: (booker) => `Only ${booker} can reschedule or cancel. If you are unable to attend, please let them know.`,
};

const TEXTS: Record<Voice, MailTexts> = { SIE, DU, EN };

export const mailTexts = (voice: Voice) => TEXTS[voice];
