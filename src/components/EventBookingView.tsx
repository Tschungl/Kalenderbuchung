import { BookingCard, type RescheduleInfo } from "@/components/booking/BookingCard";
import { nowMs } from "@/lib/clock";
import { LOCATION_LABEL, publicPlace } from "@/lib/conference";
import { intakePlace, parseIntake } from "@/lib/intake";
import { negotiationAvailable } from "@/lib/negotiation/agent";
import { parseRules } from "@/lib/negotiation/rules";
import { eventTimeZone, initialStartTimes, type LoadedEventType, type MovedBooking } from "@/lib/slots";

/** Inhalt einer Meeting-Typ-Seite; genutzt von Buchungsseite, Einbettung und Verschieben. */
export function EventBookingView({
  et,
  embed,
  homeHref,
  reschedule,
}: {
  et: NonNullable<LoadedEventType>;
  embed?: boolean;
  homeHref?: string;
  /** timeZone = Zeitzone der Person, die gebucht hat; asRequest = ein Gastgeber muss der neuen Zeit zustimmen */
  reschedule?: RescheduleInfo & { moved: MovedBooking; timeZone: string; asRequest: boolean };
}) {
  const intake = parseIntake(et.intake);
  const asked = reschedule ? null : intakePlace(intake, negotiationAvailable());
  const org = et.organization;
  return (
    <BookingCard
      org={{ slug: org.slug, name: org.name, logoUrl: org.logoUrl, privacyUrl: org.privacyUrl, href: reschedule ? undefined : (homeHref ?? `/${org.slug}`) }}
      event={{
        slug: et.slug,
        title: et.title,
        description: et.description,
        durationMin: et.durationMin,
        maxGuests: et.maxGuests,
        maxDaysAhead: et.maxDaysAhead,
        locationType: et.locationType,
        location: LOCATION_LABEL[et.locationType],
        place: publicPlace(et),
        hostNames: et.hosts.map((h) => h.user.name ?? "").filter(Boolean),
      }}
      initial={initialStartTimes(et, reschedule?.moved)}
      // Die meisten Besucher haben dieselbe Zeitzone wie der Gastgeber; bei allen anderen stellt der Browser gleich um
      rendered={{ now: nowMs(), timeZone: reschedule?.timeZone ?? eventTimeZone(et) }}
      confirmationText={org.confirmationText}
      asRequest={reschedule ? reschedule.asRequest : et.requiresConfirmation}
      embed={embed}
      negotiationEnabled={negotiationAvailable() && parseRules(et.negotiation).enabled}
      anrede={org.salutation}
      intake={asked === "chat" ? { intro: intake.intro } : undefined}
      questions={asked === "form" ? intake.questions : []}
      reschedule={reschedule && { token: reschedule.token, currentLabel: reschedule.currentLabel, pending: reschedule.pending }}
    />
  );
}
