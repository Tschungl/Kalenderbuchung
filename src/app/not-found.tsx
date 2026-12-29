import { headers } from "next/headers";
import { browserLanguage } from "@/lib/texts/voice";

const TEXTS = {
  DE: {
    lang: "de",
    title: "Seite nicht gefunden",
    heading: "Diese Seite gibt es nicht",
    text: "Vielleicht wurde der Meeting-Typ umbenannt oder der Link ist unvollständig. Bitte den Link prüfen oder beim Absender einen neuen anfragen.",
  },
  EN: {
    lang: "en",
    title: "Page not found",
    heading: "This page does not exist",
    text: "Perhaps the appointment type was renamed, or the link is incomplete. Please check the link or ask the sender for a new one.",
  },
};

/** Zu welcher Organisation die Seite gehören sollte, ist hier nicht bekannt. Es entscheidet der Browser. */
const texts = async () => TEXTS[browserLanguage((await headers()).get("accept-language"))];

export const generateMetadata = async () => ({ title: { absolute: (await texts()).title } });

export default async function NotFound() {
  const { lang, heading, text } = await texts();
  return (
    <main lang={lang} className="app mx-auto max-w-lg px-6 py-24">
      <h1 className="text-3xl font-bold tracking-tight">{heading}</h1>
      <p className="mt-4 text-soft">{text}</p>
    </main>
  );
}
