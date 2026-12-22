import { describe, expect, it } from "vitest";
import { contrast, readableOn, textOn } from "./branding";

describe("Lesbarkeit der Markenfarbe", () => {
  it("wählt helle oder dunkle Schrift passend zur Farbe", () => {
    expect(textOn("#0f766e")).toBe("#ffffff");
    expect(textOn("#facc15")).not.toBe("#ffffff");
  });

  it.each(["#facc15", "#ffffff", "#000000", "#ea580c", "#2563eb"])("macht %s als Schrift auf hellem und dunklem Grund lesbar", (color) => {
    for (const background of ["#ffffff", "#18211f"]) expect(contrast(readableOn(color, background), background)).toBeGreaterThanOrEqual(4.5);
  });
});
