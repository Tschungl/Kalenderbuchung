import { notFound } from "next/navigation";
import { OrgLanding } from "@/components/OrgLanding";
import { orgBySlug, orgMetadata } from "@/lib/orgPage";
import { visitorOf, type PageProps } from "@/lib/visitor";

type Props = PageProps<{ org: string }>;

async function load({ params, searchParams }: Props) {
  const org = (await orgBySlug((await params).org)) ?? notFound();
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
