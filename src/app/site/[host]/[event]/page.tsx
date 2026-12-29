import { notFound } from "next/navigation";
import { BrandedPage } from "@/components/BrandedPage";
import { EventBookingView } from "@/components/EventBookingView";
import { eventMetadata, orgByDomain } from "@/lib/orgPage";
import { loadEventType } from "@/lib/slots";

type Props = { params: Promise<{ host: string; event: string }> };

async function load(params: Props["params"]) {
  const { host, event } = await params;
  const org = await orgByDomain(host);
  return org && loadEventType(org.slug, event);
}

export async function generateMetadata({ params }: Props) {
  return eventMetadata(await load(params));
}

export default async function DomainEventPage({ params }: Props) {
  const et = await load(params);
  if (!et) notFound();
  return (
    <BrandedPage org={et.organization}>
      <EventBookingView et={et} homeHref="/" />
    </BrandedPage>
  );
}
