import type { Language } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { calendarFile, calendarLinks } from "./calendarLinks";

const booking = {
  id: "buchung1",
  manageToken: "geheim",
  startTime: new Date("2030-01-14T09:00:00Z"),
  endTime: new Date("2030-01-14T09:45:00Z"),
  meetingUrl: null,
  calendarUid: "abc@google.com",
  language: "DE" as Language,
  eventType: { title: "Beratung, Teil 1; Überblick", locationValue: "Hauptstr. 1\nBerlin" },
  organization: { name: "Müller & Söhne GmbH", salutation: "SIE" },
};

describe("Termin in den eigenen Kalender eintragen", () => {
  it("baut Links für Google und Outlook", () => {
    const links = Object.fromEntries(calendarLinks(booking).map((l) => [l.label, l.href]));
    const google = new URL(links.Google).searchParams;
    expect(google.get("dates")).toBe("20300114T090000Z/20300114T094500Z");
    expect(google.get("text")).toBe("Beratung, Teil 1; Überblick (Müller & Söhne GmbH)");
    // Outlook zeigt ein „+“ statt eines Leerzeichens an
    for (const label of ["Outlook.com", "Microsoft 365"]) {
      expect(links[label]).not.toContain("+");
      expect(new URL(links[label]).searchParams.get("startdt")).toBe("2030-01-14T09:00:00.000Z");
    }
    expect(links["Apple und andere"]).toBe("/api/bookings/geheim/termin.ics");
  });

  it("schreibt eine gültige Kalenderdatei", () => {
    const file = calendarFile(booking, new Date("2030-01-01T00:00:00Z"));
    const lines = file.split("\r\n");
    expect(file).not.toMatch(/[^\r]\n/);
    expect(lines.every((l) => Buffer.byteLength(l) <= 75)).toBe(true);
    // Umbrochene Zeilen wieder zusammensetzen
    const entry = Object.fromEntries(file.replaceAll("\r\n ", "").trim().split("\r\n").map((l) => [l.slice(0, l.indexOf(":")), l.slice(l.indexOf(":") + 1)]));
    expect(entry).toMatchObject({
      UID: "abc@google.com",
      DTSTART: "20300114T090000Z",
      DTEND: "20300114T094500Z",
      SUMMARY: "Beratung\\, Teil 1\\; Überblick (Müller & Söhne GmbH)",
      LOCATION: "Hauptstr. 1\\nBerlin",
    });
    expect(entry.DESCRIPTION).toContain("/booking/geheim");
  });
});
