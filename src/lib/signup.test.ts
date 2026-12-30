import { afterEach, describe, expect, it, vi } from "vitest";
import { emailIsProven, maySignUp } from "./signup";

afterEach(() => vi.unstubAllEnvs());
const proven = new Date();

describe("Wer eine Organisation anlegen darf", () => {
  it("ohne Liste alle", () => {
    for (const list of ["", " , "]) {
      vi.stubEnv("SIGNUP_ALLOWED", list);
      expect(maySignUp({ email: "kim@irgendwo.de", emailVerified: null })).toBe(true);
    }
  });

  it("mit Liste nur diese Adressen und Domains", () => {
    vi.stubEnv("SIGNUP_ALLOWED", "Firma.de, @zweite.de;kim@partner.de");
    for (const email of ["chef@firma.de", "Anna@FIRMA.DE", "b@zweite.de", "kim@partner.de"]) expect(maySignUp({ email, emailVerified: proven }), email).toBe(true);
    for (const email of ["x@nichtfirma.de", "x@firma.de.boese.com", "firma.de", "tom@partner.de", "x@sub.firma.de", "", null]) expect(maySignUp({ email, emailVerified: proven }), String(email)).toBe(false);
  });

  it("glaubt nur bewiesenen Adressen", () => {
    vi.stubEnv("SIGNUP_ALLOWED", "firma.de");
    expect(maySignUp({ email: "chef@firma.de", emailVerified: null })).toBe(false);
  });
});

describe("Bewiesene E-Mail-Adressen", () => {
  it("bestätigt Google, Microsoft nur für die eigene Firma", () => {
    expect(emailIsProven("google", { email_verified: true })).toBe(true);
    expect(emailIsProven("google", { email_verified: false })).toBe(false);
    for (const tenant of ["common", "organizations", "consumers"]) {
      vi.stubEnv("AUTH_MICROSOFT_ENTRA_ID_ISSUER", `https://login.microsoftonline.com/${tenant}/v2.0`);
      expect(emailIsProven("microsoft-entra-id"), tenant).toBe(false);
    }
    vi.stubEnv("AUTH_MICROSOFT_ENTRA_ID_ISSUER", "https://login.microsoftonline.com/11111111-2222-3333-4444-555555555555/v2.0");
    expect(emailIsProven("microsoft-entra-id")).toBe(true);
    expect(emailIsProven("anderer")).toBe(false);
  });
});
