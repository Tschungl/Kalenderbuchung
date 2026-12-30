import { notFound } from "next/navigation";
import { EventPage } from "@/components/EventPage";
import { withDurationFrom } from "@/lib/bookable";
import { appUrl } from "@/lib/appUrl";
import { eventMetadata, leadToOverview, moveTo, orgByDomain } from "@/lib/orgPage";
import { loadEventType } from "@/lib/slots";
import { visitorOf, type PageProps } from "@/lib/visitor";

type Props = PageProps<{ host: string; event: string }>;

/** Seiten der App, die sich auch unter einer eigenen Domain aufrufen lassen. Ein Meeting-Typ, der so heißt, geht vor. */
const APP_PAGES = ["dashboard", "login", "onboarding"];

async function load({ params, searchParams }: Props) {
  const { host, event } = await params;
  const org = await orgByDomain(host);
  let found = org && (await loadEventType(org.slug, event));
  if (!found && APP_PAGES.includes(event)) await moveTo(`${appUrl()}/${event}`, searchParams);
  if (!org) notFound();
  found ??= await leadToOverview(event, "/", searchParams);
  if (found.slug !== event) await moveTo(`/${found.slug}`, searchParams);
  const et = withDurationFrom(found, await searchParams);
  return { et, visitor: await visitorOf(et.organization, searchParams, et) };
}

export async function generateMetadata(props: Props) {
  const { et, visitor } = await load(props);
  return eventMetadata(et, visitor.voice);
}

/** Meeting-Typ unter eigener Domain (Umschreibung durch src/proxy.ts). */
export default async function DomainEventPage(props: Props) {
  const { et, visitor } = await load(props);
  return <EventPage et={et} visitor={visitor} homePath="/" wished={(await props.searchParams).host} />;
}
