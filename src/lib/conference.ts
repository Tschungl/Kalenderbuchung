import type { LocationType } from "@prisma/client";
import { providerFor } from "@/lib/calendar";
import { demoCalendar, type CalendarProvider } from "@/lib/calendarAccounts";
import { both } from "@/lib/texts/team";
import { createZoomMeeting, hasZoom, tellZoomFailed } from "@/lib/zoom";

/**
 * Entscheidet pro Buchung, wie die Videokonferenz entsteht:
 * - GOOGLE_MEET: Meet bei Google-Gastgebern, Teams bei Outlook-Gastgebern (über den Kalender)
 * - MS_TEAMS:    Teams-Meeting über Outlook; Google-Gastgeber nutzen den festen Link aus der Ortsangabe
 * - ZOOM:        Zoom-Meeting über das verbundene Zoom-Konto, sonst der feste Link aus der Ortsangabe
 * - sonst:       nur die Ortsangabe
 */
export type ConferencePlan = {
  /** Kalender soll selbst eine Konferenz anlegen (Meet bzw. Teams) */
  withMeet: boolean;
  /** Ort im Kalender-Event */
  location?: string;
  /** Link, der schon vor dem Kalender-Event feststeht (Zoom, fester Link) */
  meetingUrl?: string;
  zoomMeetingId?: string;
  /** Zeile für die Event-Beschreibung */
  descriptionLine?: string;
};

type Location = { locationType: LocationType; locationValue: string | null };

/**
 * Ort, den Kunden schon vor der Buchung sehen dürfen: Adresse oder Hinweis zum Telefonat. Feste Links zu
 * Videokonferenzen gehören nicht dazu, die sollen nur gebuchte Teilnehmer kennen.
 */
export const publicPlace = (et: Location) =>
  et.locationType === "IN_PERSON" || et.locationType === "PHONE" ? et.locationValue : null;

const fixedPlace = (et: Location) => et.locationValue?.trim() || undefined;
const fixedLinkOf = (et: Location) => {
  const place = fixedPlace(et);
  return place && /^https?:\/\//i.test(place) ? place : undefined;
};

/** Was einer Person fehlt, um zu Terminen dieses Meeting-Typs selbst eine Videokonferenz anzulegen */
export function missingForVideo(et: Location, person: { zoom: boolean; provider: CalendarProvider }) {
  if (demoCalendar() || fixedLinkOf(et)) return null;
  if (et.locationType === "ZOOM" && !person.zoom) return both("Zoom ist nicht verbunden", "Zoom is not connected");
  if (et.locationType === "MS_TEAMS" && person.provider !== "microsoft") return both("Für Teams fehlt ein Outlook-Kalender", "Teams needs an Outlook calendar");
  return null;
}

function demoDigits(seed: string, n: number) {
  let h = 0;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return String(h).padEnd(n, "7").slice(0, n);
}

/** phone: „Telefon: “ und die Nummer, unter der der Kunde erreichbar ist, falls danach gefragt wurde */
type Meeting = { topic: string; start: Date; durationMin: number; timeZone: string; agenda?: string; phone?: string; seed: string };

/** Zoom darf keine Buchung verhindern. Klappt es dort nicht, geht es weiter wie ohne Verbindung, und die Person erfährt es. */
async function zoomMeeting(organizerId: string, meeting: Meeting, needed: boolean) {
  if (!(await hasZoom(organizerId))) return null;
  try {
    return await createZoomMeeting(organizerId, meeting);
  } catch (err) {
    if (needed) throw err;
    await tellZoomFailed(organizerId, err);
    return null;
  }
}

export async function planConference(
  et: Location,
  organizerId: string,
  meeting: Meeting,
  /** Zoom-Meeting, das es für diesen Termin schon gibt */
  zoom?: { meetingId: string; joinUrl: string },
  /** Der Termin hat schon einen Link, der danach nicht mehr gilt. Dann lieber ein Fehler als gar keiner. */
  linkNeeded = false,
): Promise<ConferencePlan> {
  const fixed = fixedPlace(et);
  const fixedLink = fixedLinkOf(et);

  switch (et.locationType) {
    case "GOOGLE_MEET":
      return { withMeet: true };

    case "MS_TEAMS": {
      if (demoCalendar()) {
        const url = `https://teams.microsoft.com/l/meetup-join/demo-${demoDigits(meeting.seed, 12)}`;
        return { withMeet: false, meetingUrl: url, location: "Microsoft Teams", descriptionLine: `Teams: ${url}` };
      }
      if ((await providerFor(organizerId)) === "microsoft") return { withMeet: true };
      return fixedLink
        ? { withMeet: false, meetingUrl: fixedLink, location: fixedLink, descriptionLine: `Teams: ${fixedLink}` }
        : { withMeet: false, location: "Microsoft Teams" };
    }

    case "ZOOM": {
      if (demoCalendar()) {
        const url = `https://zoom.us/j/${demoDigits(meeting.seed, 11)}`;
        return { withMeet: false, meetingUrl: url, location: url, zoomMeetingId: `demo-${meeting.seed}`, descriptionLine: `Zoom: ${url}` };
      }
      const made = zoom ?? (await zoomMeeting(organizerId, meeting, linkNeeded && !fixedLink));
      if (made) {
        const { meetingId, joinUrl } = made;
        return { withMeet: false, meetingUrl: joinUrl, location: joinUrl, zoomMeetingId: meetingId, descriptionLine: `Zoom: ${joinUrl}` };
      }
      return fixedLink
        ? { withMeet: false, meetingUrl: fixedLink, location: fixedLink, descriptionLine: `Zoom: ${fixedLink}` }
        : { withMeet: false, location: "Zoom" };
    }

    case "CUSTOM_LINK":
      return { withMeet: false, location: fixed, meetingUrl: fixedLink };

    case "PHONE":
      return { withMeet: false, location: fixed ?? meeting.phone };

    default:
      return { withMeet: false, location: fixed };
  }
}
