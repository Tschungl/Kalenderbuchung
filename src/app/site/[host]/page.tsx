import { notFound } from "next/navigation";
import { OrgLanding } from "@/components/OrgLanding";
import { orgByDomain, orgMetadata } from "@/lib/orgPage";

type Props = { params: Promise<{ host: string }> };

export async function generateMetadata({ params }: Props) {
  return orgMetadata(await orgByDomain((await params).host));
}

/** Startseite unter eigener Domain (Umschreibung durch src/proxy.ts). */
export default async function DomainHome({ params }: Props) {
  const org = await orgByDomain((await params).host);
  if (!org) notFound();
  return <OrgLanding org={org} basePath="" />;
}
