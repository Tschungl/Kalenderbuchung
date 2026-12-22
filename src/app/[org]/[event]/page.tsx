import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BrandedPage } from "@/components/BrandedPage";
import { EventBookingView } from "@/components/EventBookingView";
import { loadEventType } from "@/lib/slots";

type Props = { params: Promise<{ org: string; event: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { org, event } = await params;
  const et = await loadEventType(org, event);
  return et ? { title: { absolute: `${et.title} · ${et.organization.name}` }, description: et.description ?? undefined } : {};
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
