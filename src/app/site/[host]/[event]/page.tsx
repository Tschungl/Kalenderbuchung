import { notFound } from "next/navigation";
import { EventPage } from "@/components/EventPage";
import { withDurationFrom } from "@/lib/bookable";
import { eventMetadata, orgByDomain } from "@/lib/orgPage";
import { loadEventType } from "@/lib/slots";
import { visitorOf, type PageProps } from "@/lib/visitor";

type Props = PageProps<{ host: string; event: string }>;

async function load({ params, searchParams }: Props) {
  const { host, event } = await params;
  const org = (await orgByDomain(host)) ?? notFound();
  const et = withDurationFrom((await loadEventType(org.slug, event)) ?? notFound(), await searchParams);
  return { et, visitor: await visitorOf(et.organization, searchParams, et) };
}

export async function generateMetadata(props: Props) {
  const { et, visitor } = await load(props);
  return eventMetadata(et, visitor.voice);
}

/** Meeting-Typ unter eigener Domain (Umschreibung durch src/proxy.ts). */
export default async function DomainEventPage(props: Props) {
  const { et, visitor } = await load(props);
  return <EventPage et={et} visitor={visitor} homePath="/" />;
}
