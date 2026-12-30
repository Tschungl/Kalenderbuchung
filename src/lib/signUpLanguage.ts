import type { Language } from "@prisma/client";
import { cookies, headers } from "next/headers";
import { appUrl } from "@/lib/appUrl";
import { browserLanguage, readLanguage } from "@/lib/texts/voice";

const COOKIE = "sign_up_language";

/** Merkt sich, in welcher Sprache die Anmeldung zu sehen war, solange Google oder Microsoft an der Reihe ist */
export async function rememberLanguage(language: Language) {
  (await cookies()).set({ name: COOKIE, value: language, httpOnly: true, sameSite: "lax", secure: appUrl().startsWith("https://"), path: "/", maxAge: 3600 });
}

/** Sprache für ein neues Konto. Ändern lässt sie sich unter „Mein Konto“. */
export const signUpLanguage = async (): Promise<Language> => readLanguage((await cookies()).get(COOKIE)?.value) ?? browserLanguage((await headers()).get("accept-language"));
