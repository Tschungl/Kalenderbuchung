import { notFound } from "next/navigation";
import { BrandedPage } from "@/components/BrandedPage";
import { EventBookingView } from "@/components/EventBookingView";
import { eventMetadata } from "@/lib/orgPage";
import { loadEventType } from "@/lib/slots";

type Props = { params: Promise<{ org: string; event: string }> };

export async function generateMetadata({ params }: Props) {
  const { org, event } = await params;
  return eventMetadata(await loadEventType(org, event));
}

export default async function EventPage({ params }: Props) {
  const { org, event } = await params;
  const et = await loadEventType(org, event);
  if (!et) notFound();
  return (
    <BrandedPage org={et.organization}>
      <EventBookingView et={et} />
    </BrandedPage>
  );
}
