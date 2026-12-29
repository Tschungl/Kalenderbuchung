import { notFound } from "next/navigation";
import { OrgLanding } from "@/components/OrgLanding";
import { orgByDomain, orgMetadata } from "@/lib/orgPage";
import { visitorOf, type PageProps } from "@/lib/visitor";

type Props = PageProps<{ host: string }>;

async function load({ params, searchParams }: Props) {
  const org = (await orgByDomain((await params).host)) ?? notFound();
  return { org, visitor: await visitorOf(org, searchParams) };
}

export async function generateMetadata(props: Props) {
  const { org, visitor } = await load(props);
  return orgMetadata(org, visitor.voice);
}

/** Startseite unter eigener Domain (Umschreibung durch src/proxy.ts). */
export default async function DomainHome(props: Props) {
  const { org, visitor } = await load(props);
  return <OrgLanding org={org} basePath="" visitor={visitor} />;
}
