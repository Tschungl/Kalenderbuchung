import { describe, expect, it } from "vitest";
import { z } from "zod";
import { errorTexts } from "./texts/errors";
import { bookingFields, dayOrInstantSchema, instantSchema, issueText, nameSchema, timeZoneSchema } from "./validation";

const Booking = z.object(bookingFields);
const valid = { start: "2027-01-13T10:00:00Z", name: "Kim Muster", email: "kim@example.com" };

describe("Eingaben beim Buchen", () => {
  it("nimmt normale Angaben an und ergänzt Fehlendes", () => {
    expect(Booking.parse(valid)).toMatchObject({ timeZone: "Europe/Berlin", guests: [], name: "Kim Muster" });
    expect(Booking.parse({ ...valid, guests: ["a@example.com", { email: "b@example.com", name: "B" }] }).guests).toHaveLength(2);
  });

  it("lehnt unbekannte Zeitzonen ab, statt später abzustürzen", () => {
    expect(timeZoneSchema.safeParse("Mars/Olympus").success).toBe(false);
    expect(timeZoneSchema.safeParse("America/New_York").success).toBe(true);
    expect(Booking.safeParse({ ...valid, timeZone: "x" }).success).toBe(false);
  });

  it("nimmt nur eindeutige Zeitpunkte an", () => {
    for (const ok of ["2027-01-13T10:00:00Z", "2027-01-13T10:00:00.000Z", "2027-01-13T10:00+01:00"]) expect(instantSchema.safeParse(ok).success, ok).toBe(true);
    for (const bad of ["1", "2027-01-13", "2027-01-13T10:00:00", "2027-13-45T10:00:00Z", "morgen", 5, null]) expect(instantSchema.safeParse(bad).success, String(bad)).toBe(false);
    expect(dayOrInstantSchema.safeParse("2027-01-13").success).toBe(true);
    expect(dayOrInstantSchema.safeParse("0").success).toBe(false);
    // Solche Jahre kennt der Kalender, aber nicht die Datenbank
    for (const bad of ["0000-01-01T00:00:00Z", "9999-12-31T23:59:59Z"]) expect(instantSchema.safeParse(bad).success, bad).toBe(false);
  });

  it("lässt über Namen keine Werbung verschicken", () => {
    expect(nameSchema.parse("  Dr. Ayşe\nÖzil-Müller ")).toBe("Dr. Ayşe Özil-Müller");
    expect(nameSchema.parse("Müller & Söhne GmbH")).toBe("Müller & Söhne GmbH");
    for (const bad of ["Gewinn auf http://boese.example", "www.boese.de", "jetzt klicken boese.com", "   ", "x".repeat(121)]) {
      expect(nameSchema.safeParse(bad).success, bad).toBe(false);
    }
  });

  it("nennt das Feld, das nicht stimmt", () => {
    const message = (body: unknown, language: "DE" | "EN" = "DE") => issueText(Booking.safeParse(body).error!)(errorTexts(language));
    expect(message({ ...valid, email: "kim" })).toBe("Bitte Eingaben prüfen: E-Mail");
    expect(message({ ...valid, email: "kim", timeZone: "x" }, "EN")).toBe("Please check your details: Email, Time zone");
    expect(message({ ...valid, name: "www.boese.de" })).toContain("ohne Internetadresse");
    expect(message({ ...valid, name: "www.boese.de" }, "EN")).toContain("without a web address");
    expect(message(null)).toBe("Bitte Eingaben prüfen");
  });
});
