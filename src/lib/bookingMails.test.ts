import { describe, expect, it } from "vitest";
import { bookingMails, type MailBooking } from "./bookingMails";
import { renderMail } from "./mailLayout";
import { mailTexts } from "./texts/mail";

const booking: MailBooking = {
  id: "b1",
  groupId: null,
  calendarUid: null,
  approvalToken: null,
  createdAt: new Date("2026-12-01T09:00:00Z"),
  manageToken: "geheimer-link",
  startTime: new Date("2030-01-14T09:00:00Z"),
  endTime: new Date("2030-01-14T09:30:00Z"),
  meetingUrl: "https://meet.example/abc",
  notes: "Bitte <b>pünktlich</b>",
  language: "DE",
  intakeAnswers: null,
  eventType: { title: "Beratung & Angebot", slug: "beratung", durationMin: 30, language: null, active: true, locationValue: null, changeNoticeMin: 0, customerNote: null, seats: 1 },
  organization: { name: "Muster GmbH", slug: "muster", language: null, salutation: "SIE", brandColor: "#f5d90a", logoUrl: null, customDomain: null, domainVerifiedAt: null },
  hosts: [
    { id: "h1", name: "Hanna Host", email: "hanna@example.com", timeZone: "Europe/Berlin", notifyBookings: true },
    { id: "h2", name: "Henry Host", email: "henry@example.com", timeZone: "America/New_York", notifyBookings: false },
  ],
  attendees: [
    { name: "Kim <script>alert(1)</script>", email: "kim@example.com", phone: null, timeZone: "Europe/Berlin", isGuest: false },
    { name: "gast@example.com", email: "gast@example.com", phone: null, timeZone: "Asia/Tokyo", isGuest: true },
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

  it("nennt Kunde und Gästen die Hinweise zum Termin, solange er stattfindet", () => {
    const eventType = { ...booking.eventType, customerNote: "Klingel <2>\nPlan: https://firma.de/plan" };
    const events = {
      created: { type: "created" }, reminder: { type: "reminder", offsetMin: 60 }, restored: { type: "restored" },
      rescheduled: { type: "rescheduled", previousStart: new Date("2030-01-10T09:00:00Z") },
      cancelled: { type: "cancelled" }, requested: { type: "requested" }, declined: { type: "declined", closedBy: "HOST" },
    } satisfies Record<string, Parameters<typeof bookingMails>[1]>;
    for (const [type, event] of Object.entries(events)) {
      const mails = mailsFor(event, { eventType, approvalToken: "a" });
      const told = Object.entries(mails).filter(([, m]) => m.text.includes("Klingel <2>\nPlan: https://firma.de/plan")).map(([to]) => to);
      expect(told, type).toEqual(["created", "reminder", "restored", "rescheduled"].includes(type) ? ["kim@example.com", "gast@example.com"] : []);
      for (const to of told) expect(mails[to].html).toMatch(/Klingel &lt;2&gt;<br>Plan: <a href="https:\/\/firma\.de\/plan"/);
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
    expect(cancelled["gast@example.com"].text).toContain("Grund: Krankheit");
    const hidden = mailsFor({ type: "cancelled" }, { eventType: { ...booking.eventType, active: false } });
    expect(hidden["kim@example.com"].text).not.toContain("Neuen Termin buchen");
  });

  it("gibt den Grund des Kunden nur an die Gastgeber weiter", () => {
    const mails = mailsFor({ type: "cancelled", reason: "Das Angebot der Konkurrenz ist besser" });
    expect(mails["hanna@example.com"].text).toContain("Konkurrenz");
    expect(mails["gast@example.com"].text).not.toContain("Konkurrenz");
  });

  it("lenkt Antworten zum jeweils anderen", () => {
    const replies = Object.values(mailsFor({ type: "created" })).map(({ to, replyTo }) => [to, replyTo]);
    expect(replies).toEqual([["kim@example.com", "hanna@example.com"], ["gast@example.com", "hanna@example.com"], ["hanna@example.com", "kim@example.com"]]);
  });

  it("zeigt dem Gastgeber die Antworten und nennt dem Kunden die Frist", () => {
    const intakeAnswers = [{ questionId: "a", question: "Was ist das Ziel des Projekts?", answer: "CRM <einführen>" }];
    const answered = mailsFor({ type: "created" }, { intakeAnswers });
    expect(answered["hanna@example.com"].text).toContain("CRM <einführen>");
    expect(answered["hanna@example.com"].html).toContain("CRM &lt;einführen&gt;");
    expect(answered["gast@example.com"].text).not.toContain("CRM");

    const withNotice = (changeNoticeMin: number) => mailsFor({ type: "created" }, { eventType: { ...booking.eventType, changeNoticeMin } })["kim@example.com"].text;
    expect(withNotice(24 * 60)).toMatch(/13\. Januar.*10:00/);
    expect(withNotice(24 * 60)).toContain("geheimer-link");
    // Die Frist ist schon vorbei: der Link würde ins Leere führen
    expect(withNotice(100 * 365 * 24 * 60)).not.toContain("geheimer-link");
  });

  it("fragt die Gastgeber, ob ein Termin verschoben werden darf", () => {
    const request = { approvalToken: "antwort-link", meetingUrl: null, startTime: new Date("2030-01-14T09:00:00Z"), createdAt: new Date("2030-01-10T09:00:00Z") };
    const previousStart = new Date("2030-01-11T09:00:00Z");
    const asked = mailsFor({ type: "requested", previousStart }, request);
    // Auf Anfragen muss jemand antworten, deshalb auch an Personen ohne Benachrichtigungen
    expect(Object.keys(asked)).toEqual(["kim@example.com", "hanna@example.com", "henry@example.com"]);
    expect(asked["hanna@example.com"].subject).toContain("Anfrage: Beratung & Angebot mit Kim");
    expect(asked["hanna@example.com"].text).toContain("/booking/anfrage/antwort-link");
    expect(asked["hanna@example.com"].text).toMatch(/verfällt die Anfrage am .*14\. Januar.*09:00/);
    expect(asked["kim@example.com"].text).toContain("Ihr bisheriger Termin gilt, bis die neue Zeit bestätigt ist.");
    expect(asked["kim@example.com"].text).toMatch(/Bisheriger Termin: .*11\. Januar/);
    expect(asked["kim@example.com"].text).not.toContain("antwort-link");
    expect(Object.keys(mailsFor({ type: "openRequest" }, request))).toEqual(["hanna@example.com", "henry@example.com"]);
  });

  it("schreibt Kunden und Gästen auf Englisch, den Gastgebern weiter auf Deutsch", () => {
    const request = { approvalToken: "antwort-link", meetingUrl: null, createdAt: new Date("2030-01-01T09:00:00Z") };
    const previousStart = new Date("2030-01-10T09:00:00Z");
    const events: [Parameters<typeof bookingMails>[1], Partial<MailBooking>?][] = [
      [{ type: "created" }],
      [{ type: "rescheduled", previousStart }],
      [{ type: "requested", previousStart }, request],
      [{ type: "declined", closedBy: "HOST", previousStart, reason: "Holiday" }, request],
      [{ type: "declined", closedBy: "TIMEOUT" }, request],
      [{ type: "cancelled", reason: "Illness" }],
      [{ type: "reminder", offsetMin: 1440 }],
    ];
    const eventType = { ...booking.eventType, title: "Consulting", changeNoticeMin: 60 };
    for (const [event, change] of events) {
      const mails = mailsFor(event, { language: "EN", notes: null, eventType, ...change });
      for (const to of ["kim@example.com", "gast@example.com"].filter((to) => mails[to])) {
        const { subject, text, html } = mails[to];
        expect(html).toContain('<html lang="en">');
        expect(`${subject}\n${text}`, `${event.type} an ${to}`).not.toMatch(/[äöüß„]|\b(der|die|das|und|nicht|ist|Termin|Anfrage|Uhr|Januar|Wann|Bisher|Grund|Guten)\b/i);
      }
    }
    const created = mailsFor({ type: "created" }, { language: "EN" });
    expect(created["kim@example.com"].text).toMatch(/When: Monday,? 14 January 2030/);
    expect(created["gast@example.com"].text).toContain("has invited you");
    expect(created["hanna@example.com"].text).toContain("Sprache: Englisch");
    expect(created["hanna@example.com"].html).toContain('<html lang="de">');
    expect(mailsFor({ type: "created" })["hanna@example.com"].text).not.toContain("Sprache:");
  });

  it("führt nach einer Absage zur Buchungsseite in derselben Sprache und mit derselben Dauer", () => {
    const again = (language: "DE" | "EN", usual: "DE" | "EN" | null, endTime = booking.endTime) =>
      /Neuen Termin buchen: (\S+)|Book a new appointment: (\S+)/.exec(
        mailsFor({ type: "cancelled" }, { language, endTime, organization: { ...booking.organization, language: usual } })["kim@example.com"].text,
      )!.slice(1).join("");
    const anHourLater = new Date("2030-01-14T10:00:00Z");
    expect(again("DE", "DE")).toMatch(/\/muster\/beratung$/);
    expect(again("EN", "EN")).toMatch(/\/muster\/beratung$/);
    expect(again("EN", "DE")).toMatch(/\?lang=en$/);
    expect(again("DE", null)).toMatch(/\?lang=de$/);
    expect(again("DE", "DE", anHourLater)).toMatch(/\?duration=60$/);
    expect(again("EN", "DE", anHourLater)).toMatch(/\?lang=en&duration=60$/);
  });

  it("nennt die Dauer dieses Termins, nicht die übliche", () => {
    const endTime = new Date("2030-01-14T10:15:00Z");
    const mails = mailsFor({ type: "created" }, { endTime });
    for (const to of ["kim@example.com", "gast@example.com", "hanna@example.com"]) expect(mails[to].text).toContain("Dauer: 75 Minuten");
    expect(mailsFor({ type: "created" }, { endTime, language: "EN" })["kim@example.com"].text).toContain("Duration: 75 minutes");
  });

  it("erinnert auch Gastgeber, die sonst keine Mails möchten", () => {
    const mails = mailsFor({ type: "reminder", offsetMin: 60 });
    expect(mails["henry@example.com"].subject).toBe("Erinnerung: Beratung & Angebot in einer Stunde");
    expect(mails["henry@example.com"].text).toContain("04:00");
  });

  it("beschreibt Abstände in Worten", () => {
    const offsets = [1440, 2880, 60, 120, 15];
    expect(offsets.map(mailTexts("SIE").offset)).toEqual(["morgen", "in 2 Tagen", "in einer Stunde", "in 2 Stunden", "in 15 Minuten"]);
    expect(offsets.map(mailTexts("EN").offset)).toEqual(["tomorrow", "in 2 days", "in one hour", "in 2 hours", "in 15 minutes"]);
  });

  it("wählt eine lesbare Schriftfarbe zur Firmenfarbe", () => {
    // Auf Gelb wäre Weiß nicht lesbar
    expect(mailsFor({ type: "created" })["kim@example.com"].html).not.toMatch(/background:#f5d90a[^"]*color:#ffffff/);
  });
});
