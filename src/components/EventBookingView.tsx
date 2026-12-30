import { BookingCard, type RescheduleInfo } from "@/components/booking/BookingCard";
import { durationsOf, periodOf } from "@/lib/bookable";
import { nowMs } from "@/lib/clock";
import { publicPlace } from "@/lib/conference";
import { asksFollowUp } from "@/lib/followUp";
import { intakePlace, parseIntake, questionsIn } from "@/lib/intake";
import { negotiationAvailable } from "@/lib/negotiation/agent";
import { assistantAsksFirst, parseRules } from "@/lib/negotiation/rules";
import { isGroup } from "@/lib/seats";
import { eventTimeZone, initialStartTimes, type LoadedEventType, type MovedBooking } from "@/lib/slots";
import type { Voice } from "@/lib/texts/voice";
import { inLanguage, translator } from "@/lib/translation";
import { hostFrom, hostOptions } from "@/lib/wish";

/** Inhalt einer Meeting-Typ-Seite; genutzt von Buchungsseite, Einbettung und Verschieben. */
export function EventBookingView({
  et,
  voice,
  embed,
  homeHref,
  wished,
  reschedule,
}: {
  et: NonNullable<LoadedEventType>;
  voice: Voice;
  embed?: boolean;
  homeHref?: string;
  /** Vorausgewählte Person, z.B. aus der Adresse (siehe `hostFrom`). Zählt nur, wenn Kunden wählen können. */
  wished?: string | string[];
  /** timeZone = Zeitzone der Person, die gebucht hat; asRequest = ein Gastgeber muss der neuen Zeit zustimmen */
  reschedule?: RescheduleInfo & { moved: MovedBooking; timeZone: string; asRequest: boolean };
}) {
  const intake = parseIntake(et.intake);
  const asked = reschedule ? null : intakePlace(intake, negotiationAvailable());
  const shown = inLanguage(et, voice);
  const org = et.organization;
  const rules = parseRules(et.negotiation);
  const now = nowMs();
  const typeZone = eventTimeZone(et);
  const period = periodOf(et, typeZone);
  const open = !period || period.until > now;
  const hosts = hostOptions(et);
  return (
    <BookingCard
      org={{ slug: org.slug, name: org.name, logoUrl: org.logoUrl, privacyUrl: org.privacyUrl, href: reschedule ? undefined : (homeHref ?? `/${org.slug}`) }}
      event={{
        slug: et.slug,
        title: shown.title,
        description: shown.description,
        durationMin: et.durationMin,
        durations: durationsOf(et),
        maxGuests: et.maxGuests,
        group: isGroup(et) ? { seats: et.showSeats ? et.seats : null } : null,
        period: period && { ...period, lastDay: et.bookableUntil! },
        maxDaysAhead: et.maxDaysAhead,
        locationType: et.locationType,
        place: publicPlace(et),
        hostNames: et.hosts.map((h) => h.user.name ?? "").filter(Boolean),
        oneHost: et.mode === "ROUND_ROBIN",
        hosts,
        host: hostFrom(hosts, [wished].flat()[0]),
      }}
      initial={initialStartTimes(et, reschedule?.moved)}
      // Die meisten Besucher haben dieselbe Zeitzone wie der Gastgeber; bei allen anderen stellt der Browser gleich um
      rendered={{ now, timeZone: reschedule?.timeZone ?? typeZone }}
      confirmationText={org.confirmationText}
      asRequest={reschedule ? reschedule.asRequest : et.requiresConfirmation}
      embed={embed}
      negotiationEnabled={open && negotiationAvailable() && rules.enabled}
      chatAsRequest={assistantAsksFirst(et, rules)}
      intake={asked === "chat" ? { intro: translator(et, voice)(intake.intro) } : undefined}
      questions={asked === "form" ? questionsIn(et, voice) : []}
      asksFollowUp={asksFollowUp(et.followUp)}
      reschedule={reschedule && { token: reschedule.token, currentLabel: reschedule.currentLabel, pending: reschedule.pending }}
    />
  );
}
