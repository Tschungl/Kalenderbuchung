import { describe, expect, it } from "vitest";
import { appointmentSubject } from "./subject";

const booking = {
  groupId: null as string | null,
  language: "DE" as "DE" | "EN",
  enteredById: null as string | null,
  eventType: { title: "Beratung" },
  organization: { name: "Anna Sommer", companyName: "Sommer GmbH" as string | null, salutation: "SIE" },
  attendees: [{ name: "Gast", company: null, isGuest: true }, { name: "Kim Muster", company: "Muster AG" as string | null, isGuest: false }],
};
const from = (company: string | null) => [{ name: "Kim Muster", company, isGuest: false }];

describe("Betreff eines Termins", () => {
  it("nennt beide Firmen, den Kunden und die Sprache", () => {
    expect(appointmentSubject(booking)).toBe("Beratung: Sommer GmbH und Muster AG (Kim Muster) (DE)");
    expect(appointmentSubject({ ...booking, language: "EN" })).toBe("Beratung: Sommer GmbH and Muster AG (Kim Muster) (EN)");
  });

  it("kommt ohne die Firma des Kunden und ohne eigene Einstellung aus", () => {
    expect(appointmentSubject({ ...booking, attendees: from(null) })).toBe("Beratung: Sommer GmbH und Kim Muster (DE)");
    expect(appointmentSubject({ ...booking, organization: { ...booking.organization, companyName: null } })).toBe("Beratung: Anna Sommer und Muster AG (Kim Muster) (DE)");
  });

  it("verschickt keine Internetadressen, die jemand ins Formular schreibt", () => {
    const attendees = from("gewinn.de");
    expect(appointmentSubject({ ...booking, attendees })).toBe("Beratung: Sommer GmbH und Kim Muster (DE)");
    expect(appointmentSubject({ ...booking, attendees, enteredById: "u1" })).toContain("gewinn.de");
  });

  it("verrät bei Gruppen niemanden und bleibt kurz genug für Outlook", () => {
    expect(appointmentSubject({ ...booking, groupId: "g" })).toBe("Beratung (Sommer GmbH)");
    const long = appointmentSubject({ ...booking, eventType: { title: "x".repeat(120) }, attendees: from("y".repeat(120)) });
    expect(long.length).toBeLessThanOrEqual(250);
    expect(long).toMatch(/… \(DE\)$/);
  });
});
