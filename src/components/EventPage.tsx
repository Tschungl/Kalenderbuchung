import { BrandedPage } from "@/components/BrandedPage";
import { EventBookingView } from "@/components/EventBookingView";
import type { LoadedEventType } from "@/lib/slots";
import type { Visitor } from "@/lib/visitor";

/** Buchungsseite eines Meeting-Typs, unter der Adresse der App oder unter eigener Domain */
export function EventPage({
  et,
  visitor: { voice, otherLanguage, query },
  homePath,
  wished,
}: {
  et: LoadedEventType;
  visitor: Visitor;
  /** Übersicht der Organisation */
  homePath: string;
  /** Vorausgewählte Person, siehe EventBookingView */
  wished?: string | string[];
}) {
  return (
    <BrandedPage org={et.organization} voice={voice} otherLanguage={otherLanguage}>
      <EventBookingView et={et} voice={voice} homeHref={`${homePath}${query}`} wished={wished} />
    </BrandedPage>
  );
}
