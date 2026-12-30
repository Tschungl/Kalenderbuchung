import { cache } from "react";
import type { Metadata } from "next";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { pageTexts } from "@/lib/texts/page";
import type { Voice } from "@/lib/texts/voice";

/** Meeting-Typen für die Übersicht. Einer mit festem Zeitraum steht dort, bis der letzte Tag überall auf der Welt vorbei ist. */
function withListed() {
  const today = new Date(Date.now() - 12 * 3_600_000).toISOString().slice(0, 10);
  const open = { OR: [{ bookableUntil: null }, { bookableUntil: { gte: today } }] };
  return { eventTypes: { where: { active: true, listed: true, ...open }, orderBy: { createdAt: "asc" } } } satisfies Prisma.OrganizationInclude;
}

/** Organisation mit allem, was auf ihrer Übersicht steht. Pro Seitenaufruf nur eine Abfrage (Titel und Inhalt brauchen beide). */
export const orgBySlug = cache((slug: string) => db.organization.findUnique({ where: { slug }, include: withListed() }));

export const orgByDomain = cache((host: string) =>
  db.organization.findFirst({ where: { customDomain: host.toLowerCase(), domainVerifiedAt: { not: null } }, include: withListed() }),
);

/** Titel für Browser, Suchmaschinen und geteilte Links */
export function orgMetadata(org: { name: string; welcomeTitle: string | null; welcomeText: string | null }, voice: Voice): Metadata {
  const tx = pageTexts(voice);
  return { title: { absolute: org.welcomeTitle || tx.bookWith(org.name) }, description: org.welcomeText || tx.bookingPageOf(org.name) };
}

export function eventMetadata(et: { title: string; description: string | null; listed: boolean; organization: { name: string } }, voice: Voice): Metadata {
  return {
    title: { absolute: `${et.title} · ${et.organization.name}` },
    description: et.description || pageTexts(voice).bookingPageOf(et.organization.name),
    // Was nur über den Link zu finden sein soll, gehört auch nicht in Suchmaschinen
    robots: et.listed ? undefined : { index: false },
  };
}

/** Persönliche Seiten zu einem Termin: Der Name der Organisation steht im Titel, in Suchmaschinen gehören sie nicht. */
export const privateMetadata = (title: string, org: { name: string }): Metadata => ({ title: { absolute: `${title} · ${org.name}` }, robots: { index: false } });
