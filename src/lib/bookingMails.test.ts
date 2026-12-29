import { describe, expect, it } from "vitest";
import { bookingMails, describeOffset, type MailBooking } from "./bookingMails";
import { renderMail } from "./mailLayout";

const booking: MailBooking = {
  manageToken: "geheimer-link",
  startTime: new Date("2030-01-14T09:00:00Z"),
  meetingUrl: "https://meet.example/abc",
  notes: "Bitte <b>pünktlich</b>",
  eventType: { title: "Beratung & Angebot", slug: "beratung", active: true, locationValue: null },
  organization: { name: "Muster GmbH", slug: "muster", salutation: "SIE", brandColor: "#f5d90a", logoUrl: null, customDomain: null, domainVerifiedAt: null },
  hosts: [
    { id: "h1", name: "Hanna Host", email: "hanna@example.com", timeZone: "Europe/Berlin", notifyBookings: true },
    { id: "h2", name: "Henry Host", email: "henry@example.com", timeZone: "America/New_York", notifyBookings: false },
  ],
  attendees: [
    { name: "Kim <script>alert(1)</script>", email: "kim@example.com", timeZone: "Europe/Berlin", isGuest: false },
    { name: "gast@example.com", email: "gast@example.com", timeZone: "Asia/Tokyo", isGuest: true },
  ],
};
const mailsFor = (event: Parameters<typeof bookingMails>[1], change: Partial<MailBooking> = {}) =>
  Object.fromEntries(bookingMails({ ...booking, ...change }, event).map((m) => [m.to, m]));

describe("Mails zu Buchungen", () => {
  it("schreibt allen in ihrer Zeitzone, den Link zum Absagen bekommt nur der Kunde", () => {
    const mails = mailsFor({ type: "created" });
    expect(Object.keys(mails)).toEqual(["kim@example.com", "gast@example.com", "hanna@example.com"]);
    expect(mails["kim@example.com"].text).toContain("10:00");
    expect(mails["gast@example.com"].text).toContain("18:00");
    expect(mails["gast@example.com"].text).toContain("Guten Tag,"); // kein „Guten Tag gast@…“
    for (const [to, { text, html }] of Object.entries(mails)) {
      expect(text.includes("geheimer-link")).toBe(to === "kim@example.com");
      expect(html.includes("geheimer-link")).toBe(to === "kim@example.com");
    }
  });

  it("maskiert Eingaben von Kunden in der HTML-Fassung", () => {
    for (const { html } of Object.values(mailsFor({ type: "created" }))) {
      expect(html).not.toContain("<script>");
      expect(html).not.toContain("<b>");
      expect(html).toContain("Beratung &amp; Angebot");
    }
    const mail = renderMail({ subject: "Zeile 1\nBcc: x@example.com", title: "T", greeting: "G", paragraphs: [], action: { label: "Klick", href: 'javascript:alert("x")' } });
    expect(mail.subject).toBe("Zeile 1 Bcc: x@example.com");
    expect(mail.html).not.toContain("javascript:");
  });

  it("nennt beim Verschieben beide Zeiten und bei Absagen den Grund", () => {
    const moved = mailsFor({ type: "rescheduled", previousStart: new Date("2030-01-10T09:00:00Z") });
    expect(moved["kim@example.com"].text).toMatch(/Wann: .*14\. Januar[\s\S]*Bisher: .*10\. Januar/);
    const cancelled = mailsFor({ type: "cancelled", by: { userId: "h1", name: "Hanna Host" }, reason: "Krankheit" });
    expect(cancelled["kim@example.com"].text).toContain("Grund: Krankheit");
    expect(cancelled["kim@example.com"].text).toContain("Neuen Termin buchen: ");
    expect(cancelled["hanna@example.com"]).toBeUndefined();
    const hidden = mailsFor({ type: "cancelled" }, { eventType: { ...booking.eventType, active: false } });
    expect(hidden["kim@example.com"].text).not.toContain("Neuen Termin buchen");
  });

  it("erinnert auch Gastgeber, die sonst keine Mails möchten", () => {
    const mails = mailsFor({ type: "reminder", offsetMin: 60 });
    expect(mails["henry@example.com"].subject).toBe("Erinnerung: Beratung & Angebot in einer Stunde");
    expect(mails["henry@example.com"].text).toContain("04:00");
  });

  it("beschreibt Abstände in Worten", () => {
    expect([1440, 2880, 60, 120, 15].map(describeOffset)).toEqual(["morgen", "in 2 Tagen", "in einer Stunde", "in 2 Stunden", "in 15 Minuten"]);
  });

  it("wählt eine lesbare Schriftfarbe zur Firmenfarbe", () => {
    // Auf Gelb wäre Weiß nicht lesbar
    expect(mailsFor({ type: "created" })["kim@example.com"].html).not.toMatch(/background:#f5d90a[^"]*color:#ffffff/);
  });
});
