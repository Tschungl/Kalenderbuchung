"use client";

import type { Language } from "@prisma/client";
import { createContext, use, useEffect } from "react";
import { teamTexts } from "@/lib/texts/team";
import { langTag } from "@/lib/texts/voice";

const LanguageContext = createContext<Language>("DE");

/** Sprache für alles vom Dashboard, was darin steht. Jede Person im Team wählt sie für sich (siehe src/lib/teamLanguage.ts). */
export function TeamLanguage({ language, children }: { language: Language; children: React.ReactNode }) {
  // Den Rahmen der Seite zeichnet src/app/layout.tsx, dort ist die Sprache noch nicht bekannt
  useEffect(() => {
    document.documentElement.lang = langTag(language);
  }, [language]);
  return <LanguageContext value={language}>{children}</LanguageContext>;
}

/** Texte in der Sprache der Person, die das Dashboard benutzt */
export const useT = () => teamTexts(use(LanguageContext));
