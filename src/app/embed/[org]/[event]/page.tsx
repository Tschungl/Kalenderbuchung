import { notFound } from "next/navigation";
import { BrandedPage } from "@/components/BrandedPage";
import { EmbedBridge } from "@/components/EmbedBridge";
import { EventBookingView } from "@/components/EventBookingView";
import { withDurationFrom } from "@/lib/bookable";
import { loadEventType } from "@/lib/slots";
import { visitorOf, type PageProps } from "@/lib/visitor";

export const metadata = { robots: { index: false } };

/** Schlanke Buchungsseite zum Einbetten per iframe (siehe public/embed.js). */
export default async function EmbedPage({ params, searchParams }: PageProps<{ org: string; event: string }>) {
  const { org, event } = await params;
  const query = await searchParams;
  const et = withDurationFrom((await loadEventType(org, event)) ?? notFound(), query);
  const { voice } = await visitorOf(et.organization, searchParams, et);
  return (
    <BrandedPage org={et.organization} voice={voice} compact>
      <EmbedBridge />
      <EventBookingView et={et} voice={voice} embed wished={query.host} />
    </BrandedPage>
  );
}
