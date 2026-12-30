import { describe, expect, it } from "vitest";
import { isPhone, phoneKey, phoneLink, searchedPhone } from "./phone";

describe("Telefonnummern", () => {
  it("erkennt dieselbe Nummer in jeder Schreibweise", () => {
    for (const written of ["0171 1234567", "+49 171 1234567", "+49 (0)171 123 45 67", "0049171-1234567", "0171/1234567"]) {
      expect(isPhone(written), written).toBe(true);
      expect(phoneKey(written), written).toBe("1711234567");
    }
    expect(phoneKey("+43 664 1234567")).toBe(phoneKey("0664 1234567"));
    // Andere Länder behalten ihre Vorwahl, sonst wären zwei verschiedene Nummern gleich
    expect(phoneKey("+1 212 5550123")).toBe("12125550123");
    expect(phoneKey("000")).toBe("");
  });

  it("sucht nur nach Nummern, wenn die Eingabe wie eine aussieht", () => {
    expect(searchedPhone("0171 123")).toBe("171123");
    expect(searchedPhone("+49 (0) 30 / 12")).toBe("3012");
    for (const other of ["Kim", "kim77@example.com", "", "030", "07", "+49"]) expect(searchedPhone(other), other).toBeNull();
  });

  it("macht Nummern zum Antippen", () => {
    expect(phoneLink("+49 (0)30 5550123")).toBe("tel:+49305550123");
    expect(phoneLink("030 / 55 50-123")).toBe("tel:0305550123");
  });
});
