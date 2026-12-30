import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { sendTestMail } from "./actions";

const user = vi.hoisted(() => ({ email: "kim@firma.de", emailVerified: null as Date | null }));
const mail = vi.hoisted(() => vi.fn());
vi.mock("@/lib/session", () => ({ requireMember: vi.fn(async () => ({ user })) }));
vi.mock("@/lib/setupCheck", () => ({ mail }));

/** Eine fremde Adresse im Formular darf nichts ausrichten */
const form = () => {
  const data = new FormData();
  data.append("email", "opfer@example.com");
  return data;
};

beforeEach(() => {
  mail.mockReset().mockResolvedValue({ state: "ok", text: "Test-Mail an kim@firma.de verschickt" });
  user.emailVerified = new Date();
  vi.stubEnv("OPERATOR_EMAILS", "kim@firma.de");
});
afterEach(() => vi.unstubAllEnvs());

it("schickt die Test-Mail an die eigene Adresse", async () => {
  expect(await sendTestMail(null, form())).toMatchObject({ ok: true, message: expect.stringContaining("kim@firma.de") });
  expect(mail).toHaveBeenCalledExactlyOnceWith("kim@firma.de");
});

it("sagt, woran es liegt, wenn der Mailserver nicht will", async () => {
  mail.mockResolvedValue({ state: "error", text: "Der Mailserver lehnt die Anmeldung ab" });
  expect(await sendTestMail(null, form())).toMatchObject({ ok: false, message: expect.stringContaining("lehnt die Anmeldung ab") });
});

it("schickt nichts für alle anderen", async () => {
  user.emailVerified = null;
  expect(await sendTestMail(null, form())).toMatchObject({ ok: false });
  user.emailVerified = new Date();
  vi.stubEnv("OPERATOR_EMAILS", "tom@firma.de");
  expect(await sendTestMail(null, form())).toMatchObject({ ok: false });
  expect(mail).not.toHaveBeenCalled();
});
