import { afterAll, beforeAll, describe, expect, it } from "vitest";

describe.skipIf(!process.env.DATABASE_URL)("Transaktionen", async () => {
  const { db } = await import("./db");
  const { createFixture } = await import("@/test/fixtures");
  let f: Awaited<ReturnType<typeof createFixture>>;
  beforeAll(async () => {
    f = await createFixture("transaktion", 2);
  });
  afterAll(() => f.remove());

  it("beginnen von vorn, wenn sich zwei gegenseitig blockieren", async () => {
    const [anna, ben] = f.hosts;
    let runs = 0;
    /** Ändert erst die eine, dann die andere Person. Andersherum gleichzeitig warten beide aufeinander. */
    const rename = (first: string, second: string, name: string) =>
      db.$transaction(async (tx) => {
        runs++;
        await tx.user.update({ where: { id: first }, data: { name } });
        await new Promise((resolve) => setTimeout(resolve, 100));
        await tx.user.update({ where: { id: second }, data: { name } });
        return name;
      });
    expect(await Promise.all([rename(anna.id, ben.id, "vorwärts"), rename(ben.id, anna.id, "rückwärts")])).toEqual(["vorwärts", "rückwärts"]);
    expect(runs).toBe(3);
    const names = (await db.user.findMany({ where: { id: { in: [anna.id, ben.id] } } })).map((u) => u.name);
    expect(new Set(names).size).toBe(1);
  });

  it("geben andere Fehler sofort weiter", async () => {
    let runs = 0;
    const fails = db.$transaction(async (tx) => {
      runs++;
      await tx.user.update({ where: { id: f.hosts[0].id }, data: { name: "vergessen" } });
      throw new Error("doch nicht");
    });
    await expect(fails).rejects.toThrow("doch nicht");
    expect(runs).toBe(1);
    expect((await db.user.findUniqueOrThrow({ where: { id: f.hosts[0].id } })).name).not.toBe("vergessen");
  });
});
