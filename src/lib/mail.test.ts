import { describe, expect, it } from "vitest";
import { mailIdentity } from "./mail";

describe("Kennung einer Mail", () => {
  const createdAt = "2030-03-04T09:00:00.000Z";
  const at = (time: string) => mailIdentity({ id: "0a1b", createdAt }, Date.parse(time));

  it("bleibt bei jedem Versuch gleich, die Zeit nur eine Stunde lang", () => {
    expect(at("2030-03-04T09:05:00Z")).toEqual({ messageId: "<0a1b@example.com>", date: new Date(createdAt) });
    // Eine Mail, die laut ihrer Angabe Stunden unterwegs war, halten manche Filter für Werbung
    expect(at("2030-03-04T12:00:00Z")).toEqual({ messageId: "<0a1b@example.com>", date: undefined });
  });

  it("überlässt sie sonst dem Mailversand", () => expect(mailIdentity({})).toEqual({}));
});
