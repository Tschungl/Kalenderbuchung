import { afterAll, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => vi.fn());
vi.mock("@/auth", () => ({ auth, signOut: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

describe.skipIf(!process.env.DATABASE_URL)("Mein Konto", async () => {
  const { db } = await import("@/lib/db");
  const { saveLanguage } = await import("./actions");
  const { createFixture } = await import("@/test/fixtures");
  const f = await createFixture("konto", 2);
  afterAll(() => f.remove());

  it("ändert nur die eigene Sprache und antwortet schon in der neuen", async () => {
    const [anna, ben] = f.hosts;
    auth.mockResolvedValue({ user: { id: anna.id } });
    const choose = (language: string, lang: string) => {
      const data = new FormData();
      data.append("language", language);
      data.append("lang", lang);
      return saveLanguage(null, data);
    };
    const languages = async () => (await db.user.findMany({ where: { id: { in: [anna.id, ben.id] } }, select: { id: true, language: true } })).sort((a) => (a.id === anna.id ? -1 : 1)).map((u) => u.language);
    expect(await languages()).toEqual(["DE", "DE"]);
    expect(await choose("en", "de")).toMatchObject({ ok: true, message: "Your dashboard is now in English" });
    expect(await languages()).toEqual(["EN", "DE"]);
    expect(await choose("xx", "en")).toMatchObject({ ok: false, message: "Please choose a language." });
    expect(await choose("de", "en")).toMatchObject({ ok: true, message: "Dein Dashboard ist jetzt auf Deutsch" });
    expect(await languages()).toEqual(["DE", "DE"]);
  });
});
