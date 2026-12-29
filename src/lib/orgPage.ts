import { cache } from "react";
import type { Metadata } from "next";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";

const withListed = { eventTypes: { where: { active: true, listed: true }, orderBy: { createdAt: "asc" } } } satisfies Prisma.OrganizationInclude;

/** Organisation mit allem, was auf ihrer Übersicht steht. Pro Seitenaufruf nur eine Abfrage (Titel und Inhalt brauchen beide). */
export const orgBySlug = cache((slug: string) => db.organization.findUnique({ where: { slug }, include: withListed }));

export const orgByDomain = cache((host: string) =>
  db.organization.findFirst({ where: { customDomain: host.toLowerCase(), domainVerifiedAt: { not: null } }, include: withListed }),
);

/** Titel für Browser, Suchmaschinen und geteilte Links */
export function orgMetadata(org: { name: string; welcomeTitle: string | null; welcomeText: string | null } | null): Metadata {
  return org ? { title: { absolute: org.welcomeTitle || `Termin mit ${org.name} buchen` }, description: org.welcomeText || `Freie Zeiten ansehen und direkt einen Termin mit ${org.name} buchen.` } : {};
}

export function eventMetadata(et: { title: string; description: string | null; listed: boolean; organization: { name: string } } | null): Metadata {
  if (!et) return {};
  return {
    title: { absolute: `${et.title} · ${et.organization.name}` },
    description: et.description || `Freie Zeiten ansehen und direkt einen Termin mit ${et.organization.name} buchen.`,
    // Was nur über den Link zu finden sein soll, gehört auch nicht in Suchmaschinen
    robots: et.listed ? undefined : { index: false },
  };
}
