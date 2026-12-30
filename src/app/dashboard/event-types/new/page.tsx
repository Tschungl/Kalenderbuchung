import { EventTypeForm, type EventTypeValues } from "@/components/eventType/EventTypeForm";
import { bookingPageUrl } from "@/lib/appUrl";
import { DEFAULT_HOURS } from "@/lib/bookable";
import { NO_FOLLOW_UP } from "@/lib/followUp";
import { loadMembers } from "@/lib/members";
import { negotiationAvailable } from "@/lib/negotiation/agent";
import { DEFAULT_INTAKE } from "@/lib/intake";
import { DEFAULT_RULES } from "@/lib/negotiation/rules";
import { requireManagerPage } from "@/lib/session";
import { getT, pageTitle } from "@/lib/teamLanguage";
import { NO_TRANSLATION } from "@/lib/translation";
import { createEventType } from "../../actions";

export const generateMetadata = pageTitle("Neuer Meeting-Typ", "New meeting type");

const BLANK: Omit<EventTypeValues, "hosts"> = {
  title: "",
  slug: "",
  description: null,
  durationMin: 30,
  moreDurations: [],
  bufferBeforeMin: 0,
  bufferAfterMin: 0,
  minNoticeMin: 240,
  maxDaysAhead: 60,
  bookableFrom: null,
  bookableUntil: null,
  hours: DEFAULT_HOURS,
  slotStepMin: 15,
  maxPerDay: null,
  maxPerWeek: null,
  changeNoticeMin: 0,
  requiresConfirmation: false,
  hostChoice: false,
  mode: "SINGLE",
  locationType: "GOOGLE_MEET",
  locationValue: null,
  language: null,
  maxGuests: 3,
  seats: 1,
  showSeats: true,
  active: true,
  listed: true,
  intake: DEFAULT_INTAKE,
  negotiation: DEFAULT_RULES,
  customerNote: null,
  redirectUrl: null,
  followUp: NO_FOLLOW_UP,
  translation: NO_TRANSLATION,
};

export default async function NewEventTypePage() {
  const t = await getT();
  const { org, user } = await requireManagerPage();
  return (
    <div className="space-y-8">
      <h1 className="page-title">{t("Neuer Meeting-Typ", "New meeting type")}</h1>
      <EventTypeForm
        action={createEventType}
        values={{ ...BLANK, hosts: [{ userId: user.id, required: true, weight: 1 }] }}
        members={await loadMembers(org.id)}
        linkPrefix={`${bookingPageUrl(org).replace(/^https?:\/\//, "")}/`}
        orgName={org.name}
        usualLanguage={org.language}
        assistantReady={negotiationAvailable()}
      />
    </div>
  );
}
