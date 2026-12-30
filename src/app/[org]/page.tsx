import { notFound } from "next/navigation";
import { OrgLanding } from "@/components/OrgLanding";
import { moveTo, orgBySlug, orgMetadata } from "@/lib/orgPage";
import { visitorOf, type PageProps } from "@/lib/visitor";

type Props = PageProps<{ org: string }>;

async function load({ params, searchParams }: Props) {
  const { org: slug } = await params;
  const org = (await orgBySlug(slug)) ?? notFound();
  if (org.slug !== slug) await moveTo(`/${org.slug}`, searchParams);
  return { org, visitor: await visitorOf(org, searchParams) };
}

export async function generateMetadata(props: Props) {
  const { org, visitor } = await load(props);
  return orgMetadata(org, visitor.voice);
}

export default async function OrgPage(props: Props) {
  const { org, visitor } = await load(props);
  return <OrgLanding org={org} basePath={`/${org.slug}`} visitor={visitor} />;
}
