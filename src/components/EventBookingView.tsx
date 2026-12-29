import { BookingCard } from "@/components/booking/BookingCard";
import { LOCATION_LABEL } from "@/lib/conference";
import { negotiationAvailable } from "@/lib/negotiation/agent";
import { intakeActive, parseIntake } from "@/lib/negotiation/intake";
import { parseRules } from "@/lib/negotiation/rules";
import { initialStartTimes, type LoadedEventType, type MovedBooking } from "@/lib/slots";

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
  reschedule?: { token: string; currentLabel: string; moved: MovedBooking };
}) {
  const intake = parseIntake(et.intake);
  const org = et.organization;
  return (
    <BookingCard
      org={{ slug: org.slug, name: org.name, logoUrl: org.logoUrl, href: reschedule ? undefined : (homeHref ?? `/${org.slug}`) }}
      event={{
        slug: et.slug,
        title: et.title,
        description: et.description,
        durationMin: et.durationMin,
        maxGuests: et.maxGuests,
        maxDaysAhead: et.maxDaysAhead,
        location: LOCATION_LABEL[et.locationType],
        hostNames: et.hosts.map((h) => h.user.name ?? "").filter(Boolean),
      }}
      initial={initialStartTimes(et, reschedule?.moved)}
      confirmationText={org.confirmationText}
      embed={embed}
      negotiationEnabled={negotiationAvailable() && parseRules(et.negotiation).enabled}
      anrede={org.salutation}
      intake={negotiationAvailable() && intakeActive(intake) ? { intro: intake.intro } : undefined}
      reschedule={reschedule && { token: reschedule.token, currentLabel: reschedule.currentLabel }}
    />
  );
}
