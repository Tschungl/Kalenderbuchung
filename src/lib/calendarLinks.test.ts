import type { Language } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { calendarFile, calendarLinks } from "./calendarLinks";

const booking = {
  id: "buchung1",
  groupId: null as string | null,
  manageToken: "geheim",
  startTime: new Date("2030-01-14T09:00:00Z"),
  endTime: new Date("2030-01-14T09:45:00Z"),
  meetingUrl: null,
  calendarUid: "abc@google.com",
  language: "DE" as Language,
  eventType: { title: "Beratung, Teil 1; Überblick", locationValue: "Hauptstr. 1\nBerlin", customerNote: null as string | null },
  organization: { name: "Müller & Söhne GmbH", companyName: null, salutation: "SIE" },
  attendees: [{ name: "Kim", company: "Muster AG", isGuest: false }],
};

describe("Termin in den eigenen Kalender eintragen", () => {
  it("baut Links für Google und Outlook", () => {
    const links = Object.fromEntries(calendarLinks(booking).map((l) => [l.label, l.href]));
    const google = new URL(links.Google).searchParams;
    expect(google.get("dates")).toBe("20300114T090000Z/20300114T094500Z");
    expect(google.get("text")).toBe("Beratung, Teil 1; Überblick: Müller & Söhne GmbH und Muster AG (Kim) (DE)");
    // Outlook zeigt ein „+“ statt eines Leerzeichens an
    for (const label of ["Outlook.com", "Microsoft 365"]) {
      expect(links[label]).not.toContain("+");
      expect(new URL(links[label]).searchParams.get("startdt")).toBe("2030-01-14T09:00:00.000Z");
    }
    expect(links["Apple und andere"]).toBe("/api/bookings/geheim/termin.ics");
  });

  it("nimmt Hinweise des Gastgebers mit, in Links gekürzt", () => {
    const noted = (customerNote: string) => ({ ...booking, eventType: { ...booking.eventType, customerNote } });
    const details = (note: string) => new URL(calendarLinks(noted(note)).find((l) => l.label === "Google")!.href).searchParams.get("details");
    expect(details("Klingel im Hof")).toMatch(/^Klingel im Hof\n\n.*\/booking\/geheim$/);
    expect(details("x".repeat(2000))!.length).toBeLessThan(700);
    expect(calendarFile(noted("x".repeat(2000))).replaceAll("\r\n ", "")).toContain("x".repeat(2000));
  });

  it("schreibt eine gültige Kalenderdatei", () => {
    const file = calendarFile(booking, { now: new Date("2030-01-01T00:00:00Z") });
    const lines = file.split("\r\n");
    expect(file).not.toMatch(/[^\r]\n/);
    expect(lines.every((l) => Buffer.byteLength(l) <= 75)).toBe(true);
    // Umbrochene Zeilen wieder zusammensetzen
    const entry = Object.fromEntries(file.replaceAll("\r\n ", "").trim().split("\r\n").map((l) => [l.slice(0, l.indexOf(":")), l.slice(l.indexOf(":") + 1)]));
    expect(entry).toMatchObject({
      UID: "abc@google.com",
      DTSTART: "20300114T090000Z",
      DTEND: "20300114T094500Z",
      SUMMARY: "Beratung\\, Teil 1\\; Überblick: Müller & Söhne GmbH und Muster AG (Kim) (DE)",
      LOCATION: "Hauptstr. 1\\nBerlin",
    });
    expect(entry.DESCRIPTION).toContain("/booking/geheim");
  });

  it("nimmt mehrere Termine in eine Datei auf", () => {
    const later = { ...booking, id: "buchung2", manageToken: "zweiter", calendarUid: null, startTime: new Date("2030-01-21T09:00:00Z"), endTime: new Date("2030-01-21T09:45:00Z") };
    const file = calendarFile([booking, later]).replaceAll("\r\n ", "");
    expect(file.match(/BEGIN:VCALENDAR/g)).toHaveLength(1);
    expect(file.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(file.match(/^DTSTART:.*$/gm)?.map((l) => l.trim())).toEqual(["DTSTART:20300114T090000Z", "DTSTART:20300121T090000Z"]);
    // Jeder Termin hat eine eigene Kennung, sonst zeigt der Kalender nur einen davon
    expect(new Set(file.match(/^UID:.*$/gm)).size).toBe(2);
    expect(file).toContain("/booking/geheim");
    expect(file).toContain("/booking/zweiter");
  });
});
