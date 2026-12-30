import { notFound } from "next/navigation";
import { EventPage } from "@/components/EventPage";
import { withDurationFrom } from "@/lib/bookable";
import { eventMetadata } from "@/lib/orgPage";
import { loadEventType } from "@/lib/slots";
import { visitorOf, type PageProps } from "@/lib/visitor";

type Props = PageProps<{ org: string; event: string }>;

async function load({ params, searchParams }: Props) {
  const { org, event } = await params;
  const et = withDurationFrom((await loadEventType(org, event)) ?? notFound(), await searchParams);
  return { et, visitor: await visitorOf(et.organization, searchParams, et) };
}

export async function generateMetadata(props: Props) {
  const { et, visitor } = await load(props);
  return eventMetadata(et, visitor.voice);
}

export default async function Page(props: Props) {
  const { et, visitor } = await load(props);
  return <EventPage et={et} visitor={visitor} homePath={`/${et.organization.slug}`} />;
}
