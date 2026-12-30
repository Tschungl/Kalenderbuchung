import { describe, expect, it, vi } from "vitest";
import { UserError, formAction } from "./formAction";

const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.append(name, value);
  return data;
};

describe("Formular-Aktionen", () => {
  it("nimmt als gebundene Werte nur Text an, denn sie kommen vom Browser", async () => {
    const query = vi.fn(async (_id: string, _data: FormData) => "gefunden");
    const action = formAction(query);
    vi.spyOn(console, "error").mockImplementation(() => {});
    // Als Objekt würde die Kennung in der Datenbankabfrage zum Suchfilter
    for (const value of [{ startsWith: "a" }, { not: "" }, ["a"], null, 1, new Date()]) {
      expect(await action(value as never, null, form({}))).toMatchObject({ ok: false });
    }
    expect(await action("abc", null, "kein Formular" as never)).toMatchObject({ ok: false });
    expect(query).not.toHaveBeenCalled();
    expect(await action("abc", null, form({}))).toMatchObject({ ok: true, message: "gefunden" });
    vi.restoreAllMocks();
  });

  it("entfernt Zeichen, die die Datenbank ablehnt, und lässt Dateien und mehrfache Felder ganz", async () => {
    const seen: unknown[] = [];
    const action = formAction(async (id: string, data: FormData) => {
      seen.push(id, data.get("name"), data.getAll("tag"), (data.get("bild") as File).size);
    });
    const data = form({ name: "Kim\0 Muster 😀" });
    data.append("tag", "a");
    data.append("tag", "b\0");
    data.append("bild", new File(["\0\0"], "x.png"));
    expect(await action("i\0d", null, data)).toMatchObject({ ok: true, message: "Gespeichert" });
    expect(seen).toEqual(["id", "Kim Muster 😀", ["a", "b"], 2]);
  });

  it("zählt einen Zeilenumbruch wie im Eingabefeld als ein Zeichen", async () => {
    const seen: unknown[] = [];
    await formAction(async (data: FormData) => void seen.push(data.get("text")))(null, form({ text: "a\r\nb\r\n\r\nc" }));
    expect(seen).toEqual(["a\nb\n\nc"]);
  });

  it("zeigt nur Fehler, die für Nutzer gedacht sind", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const failing = (err: Error) => formAction(async (_data: FormData) => { throw err; })(null, form({}));
    expect(await failing(new UserError("Der Name fehlt."))).toMatchObject({ ok: false, message: "Der Name fehlt." });
    expect(await failing(new Error("relation \"Booking\" does not exist"))).toMatchObject({ ok: false, message: "Das hat nicht geklappt. Bitte versuche es noch einmal." });
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });
});
