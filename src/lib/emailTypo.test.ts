import { describe, expect, it } from "vitest";
import { likelyEmail } from "./emailTypo";

describe("Tippfehler in E-Mail-Adressen", () => {
  it.each([
    ["gmial.com", "gmail.com"],
    ["gmai.com", "gmail.com"],
    ["gmaill.com", "gmail.com"],
    ["gnail.com", "gmail.com"],
    ["GMAIL.CON", "gmail.com"],
    ["gmial.con", "gmail.com"],
    ["googlmail.com", "googlemail.com"],
    ["outlok.de", "outlook.de"],
    ["hotmial.com", "hotmail.com"],
    ["icoud.com", "icloud.com"],
    ["yaho.de", "yahoo.de"],
    ["tonline.de", "t-online.de"],
    ["t.online.de", "t-online.de"],
    ["freent.de", "freenet.de"],
    ["gmx.dee", "gmx.de"],
    ["web.d", "web.de"],
    ["kanzlei-sommer.con", "kanzlei-sommer.com"],
    ["mail.firma.ed", "mail.firma.de"],
  ])("%s wird zu %s", (typed, meant) => {
    expect(likelyEmail(`Erika.Beispiel+test@${typed}`)).toBe(`Erika.Beispiel+test@${meant}`);
  });

  it("lässt alles in Ruhe, was es gibt oder geben könnte", () => {
    const fine = ["gmail.com", "Gmail.com", "googlemail.com", "gmx.de", "gmx.net", "gmx.at", "web.de", "weg.de", "live.be", "me.com", "ge.com", "mail.com", "email.com", "ymail.com", "cloud.com", "yahoo.dk", "yahoo.se", "yahoo.co.uk", "hotmail.fr", "outlook.at", "online.de", "gmail.example.de", "example.co", "firma.cm"];
    expect(fine.filter((host) => likelyEmail(`erika@${host}`))).toEqual([]);
  });

  it("kommt mit halben Eingaben zurecht", () => {
    for (const text of ["", "erika", "erika@", "@gmial.com", "erika@gmial", "erika@.con", "a@b@gmial.com ", "erika@gmail..com"]) expect(() => likelyEmail(text)).not.toThrow();
    expect(likelyEmail(" erika@gmial.com ")).toBe("erika@gmail.com");
    expect(["erika", "erika@", "@gmial.com", "erika@gmial"].map(likelyEmail)).toEqual([null, null, null, null]);
  });
});
