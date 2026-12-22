import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const calendar = vi.hoisted(() => ({ getBusy: vi.fn() }));
vi.mock("@/lib/calendar", () => calendar);
const { forgetBusy, getBusyCached } = await import("./busyCache");

const from = new Date("2026-12-07T08:00:00Z");
const to = new Date("2026-12-08T08:00:00Z");
const busy = (hour: number) => [{ start: new Date(Date.UTC(2026, 11, 7, hour)), end: new Date(Date.UTC(2026, 11, 7, hour + 1)) }];

describe("Zwischenspeicher für Belegt-Zeiten", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    calendar.getBusy.mockReset();
    forgetBusy("a");
  });
  afterEach(() => vi.useRealTimers());

  it("fragt den Kalender bei gleichzeitigen Anfragen nur einmal", async () => {
    calendar.getBusy.mockResolvedValue(busy(9));
    const [x, y] = await Promise.all([getBusyCached("a", from, to), getBusyCached("a", new Date(from.getTime() + 60_000), to)]);
    expect(x).toEqual(y);
    expect(calendar.getBusy).toHaveBeenCalledTimes(1);
  });

  it("merkt sich keine Fehler", async () => {
    calendar.getBusy.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(busy(9));
    await expect(getBusyCached("a", from, to)).rejects.toThrow("offline");
    await expect(getBusyCached("a", from, to)).resolves.toEqual(busy(9));
  });

  it("lädt nach einer Buchung neu", async () => {
    calendar.getBusy.mockResolvedValueOnce(busy(9)).mockResolvedValueOnce(busy(10));
    await getBusyCached("a", from, to);
    forgetBusy("a");
    expect(await getBusyCached("a", from, to)).toEqual(busy(10));
  });

  it("aktualisiert ältere Einträge im Hintergrund und verwirft sehr alte", async () => {
    calendar.getBusy.mockResolvedValueOnce(busy(9)).mockResolvedValueOnce(busy(10)).mockResolvedValueOnce(busy(11));
    await getBusyCached("a", from, to);
    vi.advanceTimersByTime(60_000);
    expect(await getBusyCached("a", from, to)).toEqual(busy(9)); // sofort, noch alt
    await vi.advanceTimersByTimeAsync(0);
    expect(await getBusyCached("a", from, to)).toEqual(busy(10));
    vi.advanceTimersByTime(10 * 60_000);
    expect(await getBusyCached("a", from, to)).toEqual(busy(11));
  });
});
