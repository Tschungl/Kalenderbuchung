import { afterEach, describe, expect, it, vi } from "vitest";
import { addDays, addMonths, daysOf, firstDayToLoad, formatPeriod, formatView, groupByDay, isDay, isoWeekday, monthAfter, monthGrid, monthOf, monthView } from "./calendarGrid";
import { teamTexts } from "@/lib/texts/team";

afterEach(() => {
  vi.useRealTimers();
});

describe("Monatskalender", () => {
  it("beginnt die Woche am Montag und füllt ganze Wochen", () => {
    const grid = monthGrid("2026-12"); // 1.12.2026 ist ein Dienstag
    expect(grid.slice(0, 2)).toEqual([null, "2026-12-01"]);
    expect(grid.length % 7).toBe(0);
    expect(grid.filter(Boolean)).toHaveLength(31);
  });

  it("zeigt am Monatsende gleich die nächsten Wochen", () => {
    const range = (month: string, today: string) => {
      const days = monthView(month, today);
      return [days.find(Boolean), days.at(-1), days.length / 7, formatView(month, days, "de-DE")];
    };
    // Anfang des Monats: der ganze Monat, dazu die paar Tage bis zum Sonntag
    expect(range("2026-12", "2026-12-10")).toEqual(["2026-12-01", "2027-01-03", 5, "Dezember 2026"]);
    expect(range("2026-12", "2026-12-30")).toEqual(["2026-12-28", "2027-01-31", 5, "Dezember 2026 – Januar 2027"]);
    // Andere Monate als der laufende sind immer vollständig
    expect(range("2027-01", "2026-12-30")).toEqual(["2027-01-01", "2027-01-31", 5, "Januar 2027"]);
    expect(range("2027-08", "2027-08-30")).toEqual(["2027-08-30", "2027-10-03", 5, "August – September 2027"]);
    expect(formatView("2026-12", monthView("2026-12", "2026-12-30"), "en-GB")).toBe("December 2026 – January 2027");
  });

  it("kommt an jedem Tag mit dem aus, was für den nächsten Monat ohnehin geladen wird", () => {
    for (let today = "2026-01-01"; today < "2031-01-01"; today = addDays(today, 1)) {
      const month = monthOf(today);
      const days = monthView(month, today);
      expect(days.includes(today), today).toBe(true);
      expect(isoWeekday(days.at(-1)!), today).toBe("7");
      expect(days.at(-1)! <= monthView(addMonths(month, 1), today).at(-1)!, today).toBe(true);
      // Immer wenigstens gut zwei Wochen im Voraus
      expect(days.at(-1)! >= addDays(today, 14), today).toBe(true);
    }
  });

  it("überspringt beim Blättern einen Monat, der schon ganz zu sehen ist", () => {
    // 28.12. bis 31.1.: Der Januar brächte nichts Neues
    expect(monthAfter("2026-12", "2026-12-30")).toBe("2027-02");
    expect(monthAfter("2026-12", "2026-12-16")).toBe("2027-01");
    expect(monthAfter("2027-01", "2026-12-30")).toBe("2027-02");
    for (let today = "2026-01-01"; today < "2031-01-01"; today = addDays(today, 1)) {
      const [shown, next] = [monthView(monthOf(today), today), monthView(monthAfter(monthOf(today), today), today)];
      expect(next.some((day) => day && !shown.includes(day)), today).toBe(true);
      // Dazwischen fehlt kein Tag
      expect(next.find(Boolean)! <= addDays(shown.at(-1)!, 1), today).toBe(true);
    }
  });

  it("wechselt über den Jahreswechsel", () => {
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2027-01", -1)).toBe("2026-12");
  });

  it("ordnet Zeiten dem Kalendertag der gewählten Zeitzone zu", () => {
    const start = Date.parse("2026-12-07T23:30:00Z") / 60_000;
    expect([...groupByDay([start], "Europe/Berlin").keys()]).toEqual(["2026-12-08"]);
    expect([...groupByDay([start], "America/New_York").keys()]).toEqual(["2026-12-07"]);
  });

  it("kennt nur Tage, die es gibt", () => {
    expect(["2028-02-29", "2027-12-31"].every(isDay)).toBe(true);
    expect(["2027-02-29", "2027-13-01", "2027-1-1", "27-01-01", "", " 2027-01-01", null, 20270101, ["2027-01-01"]].some(isDay)).toBe(false);
  });

  it("überschreibt die Tage einer Liste, die nahen mit Gestern, Heute und Morgen", () => {
    vi.useFakeTimers({ now: new Date("2026-12-30T23:30:00Z"), toFake: ["Date"] });
    const times = ["2027-12-31T10:00:00Z", "2027-01-04T10:00:00Z", "2027-01-01T10:00:00Z", "2026-12-31T10:00:00Z", "2026-12-30T23:10:00Z", "2026-12-30T10:00:00Z", "2026-12-24T10:00:00Z"];
    const list = (timeZone: string) => daysOf(times, (iso) => new Date(iso), timeZone, teamTexts("DE")).map(({ label, items }) => `${label}: ${items.length}`);
    // In Berlin ist schon der 31.
    expect(list("Europe/Berlin")).toEqual([
      "Freitag, 31. Dezember 2027: 1",
      "Montag, 4. Januar 2027: 1",
      "Morgen, Freitag, 1. Januar 2027: 1",
      "Heute, Donnerstag, 31. Dezember: 2",
      "Gestern, Mittwoch, 30. Dezember: 1",
      "Donnerstag, 24. Dezember: 1",
    ]);
    expect(list("UTC").slice(3, 5)).toEqual(["Morgen, Donnerstag, 31. Dezember: 1", "Heute, Mittwoch, 30. Dezember: 2"]);
    expect(daysOf([], () => new Date(), "UTC", teamTexts("DE"))).toEqual([]);
  });

  it("schreibt Zeiträume kurz", () => {
    const text = (from: string, until: string) => formatPeriod(from, until, "de-DE").replace(/\s/g, " ");
    expect(text("2027-01-12", "2027-01-24")).toBe("12.–24. Januar");
    expect(text("2027-01-12", "2027-01-12")).toBe("12. Januar");
    expect(text("2026-12-28", "2027-01-10")).toBe("28. Dezember 2026 – 10. Januar 2027");
  });

  it("lädt ab heute oder ab dem ersten buchbaren Tag, mit einem Tag Rand", () => {
    const [now, later] = ["2026-12-30T15:00:00Z", "2027-02-01T23:00:00Z"].map((iso) => Date.parse(iso));
    const day = (ms: number) => new Date(ms).toISOString();
    expect(day(firstDayToLoad(now))).toBe("2026-12-29T00:00:00.000Z");
    expect(day(firstDayToLoad(now, later))).toBe("2027-01-31T00:00:00.000Z");
    expect(day(firstDayToLoad(later, now))).toBe("2027-01-31T00:00:00.000Z");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
});
