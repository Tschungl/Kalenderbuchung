import { notFound } from "next/navigation";
import { OrgLanding } from "@/components/OrgLanding";
import { orgBySlug, orgMetadata } from "@/lib/orgPage";

type Props = { params: Promise<{ org: string }> };

export async function generateMetadata({ params }: Props) {
  return orgMetadata(await orgBySlug((await params).org));
}

export default async function OrgPage({ params }: Props) {
  const org = await orgBySlug((await params).org);
  if (!org) notFound();
  return <OrgLanding org={org} basePath={`/${org.slug}`} />;
}
