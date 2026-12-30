import { afterAll, describe, expect, it } from "vitest";
import { knownAs, meantSlug, renamed } from "./addresses";

describe("Adressen von Buchungsseiten", () => {
  it("versteht kleine Fehler in einem Link", () => {
    expect(["Kanzlei-Sommer", "kanzlei-sommer.", "kanzlei-sommer)", "Kanzlei%20Sommer", " kanzlei–sommer "].map(meantSlug)).toEqual(Array(5).fill("kanzlei-sommer"));
    expect(meantSlug("Erstgespr%C3%A4ch")).toBe("erstgespraech");
    expect(meantSlug("%ff-beratung")).toBe("ff-beratung");
    // Danach fragen Browser und Suchmaschinen, kein Kunde
    expect(["apple-touch-icon.png", "wp-login.php", "sitemap.xml", "", "%", "…"].map(meantSlug)).toEqual(Array(6).fill(""));
  });

  it("merkt sich frühere Adressen", () => {
    const first = renamed({ slug: "a", oldSlugs: [] }, "b");
    expect(first).toEqual({ slug: "b", oldSlugs: ["a"] });
    expect(renamed(first, "b")).toEqual(first);
    // Zurück zur alten: Sie ist wieder die heutige
    expect(renamed(first, "a")).toEqual({ slug: "a", oldSlugs: ["b"] });
    const many = { slug: "neu", oldSlugs: Array.from({ length: 30 }, (_, i) => `alt-${i}`) };
    expect(renamed(many, "neuer").oldSlugs).toHaveLength(20);
    expect(renamed(many, "neuer").oldSlugs.at(-1)).toBe("neu");
  });
});

describe.skipIf(!process.env.DATABASE_URL)("Links nach dem Umbenennen", async () => {
  const { db } = await import("./db");
  const { loadEventType } = await import("./slots");
  const { orgBySlug } = await import("./orgPage");
  const { uniqueOrgSlug } = await import("./org");
  const { createFixture } = await import("@/test/fixtures");
  const [fixture, other] = [await createFixture("adressen"), await createFixture("adressen-andere")];
  const { org } = fixture;
  const [oldOrg, newOrg] = [org.slug, `${org.slug}-neu`];

  afterAll(async () => {
    await fixture.remove();
    await other.remove();
  });

  it("führen weiter zum selben Meeting-Typ", async () => {
    const type = await fixture.eventType();
    const slug = "kennenlernen";
    await db.eventType.update({ where: { id: type.id }, data: renamed(type, slug) });
    await db.organization.update({ where: { id: org.id }, data: renamed(org, newOrg) });
    for (const [o, t] of [[newOrg, slug], [oldOrg, slug], [newOrg, type.slug], [oldOrg, type.slug], [oldOrg.toUpperCase(), "Kennenlernen."]]) {
      expect((await loadEventType(o, t))?.id, `${o}/${t}`).toBe(type.id);
    }
    expect(await loadEventType(other.org.slug, slug)).toBeNull();
    expect((await orgBySlug(oldOrg))?.id).toBe(org.id);
    expect(await orgBySlug(`${oldOrg}-gibt-es-nicht`)).toBeNull();

    // Pausiert ist pausiert, auch unter der früheren Adresse
    await db.eventType.update({ where: { id: type.id }, data: { active: false } });
    expect(await loadEventType(oldOrg, type.slug)).toBeNull();
    // Heißt inzwischen ein anderer so, gilt der Link für ihn
    const successor = await fixture.eventType();
    await db.eventType.update({ where: { id: type.id }, data: { active: true } });
    await db.eventType.update({ where: { id: successor.id }, data: { slug: type.slug } });
    expect((await loadEventType(oldOrg, type.slug.toUpperCase()))?.id).toBe(successor.id);
  });

  it("landen nie bei einer anderen Organisation", async () => {
    // Die frühere Adresse ist vergeben, nur die Organisation selbst kann zu ihr zurück
    expect(await uniqueOrgSlug(oldOrg)).toBe(`${oldOrg}-2`);
    expect(await uniqueOrgSlug(oldOrg, org.id)).toBe(oldOrg);
    expect(await uniqueOrgSlug(newOrg, other.org.id)).toBe(`${newOrg}-2`);
    expect(await db.organization.count({ where: knownAs(oldOrg) })).toBe(1);
  });
});
