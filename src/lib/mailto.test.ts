import { describe, expect, it } from "vitest";
import { mailToAll } from "./mailto";

describe("E-Mail an alle", () => {
  it("setzt alle in die Blindkopie und verschlüsselt Sonderzeichen", () => {
    const link = mailToAll(["kim+kurs@example.com", "o'neil&co@example.com"], "Yoga & Pilates am Montag?")!;
    const params = new URL(link).searchParams;
    expect(link.startsWith("mailto:?bcc=")).toBe(true);
    expect(params.get("bcc")).toBe("kim+kurs@example.com,o'neil&co@example.com");
    expect(params.get("subject")).toBe("Yoga & Pilates am Montag?");
    expect([...params.keys()]).toEqual(["bcc", "subject"]);
  });

  it("gibt es nicht ohne Empfänger und nicht, wenn der Link zu lang würde", () => {
    expect(mailToAll([], "Yoga")).toBeNull();
    const many = Array.from({ length: 100 }, (_, i) => `teilnehmer-${i}@example.com`);
    expect(mailToAll(many, "Yoga")).toBeNull();
    expect(mailToAll(many.slice(0, 40), "Yoga")).not.toBeNull();
  });
});
