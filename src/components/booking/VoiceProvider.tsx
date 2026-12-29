"use client";

import { createContext, use, useEffect } from "react";
import { pageTexts } from "@/lib/texts/page";
import { langOf, type Voice } from "@/lib/texts/voice";

const VoiceContext = createContext<Voice>("SIE");

/** Sprache und Anrede für alles, was darin steht (siehe src/lib/texts/voice.ts) */
export function VoiceProvider({ voice, children }: { voice: Voice; children: React.ReactNode }) {
  // Den Rahmen der Seite zeichnet src/app/layout.tsx, dort ist die Sprache noch nicht bekannt
  useEffect(() => {
    document.documentElement.lang = langOf(voice);
  }, [voice]);
  return <VoiceContext value={voice}>{children}</VoiceContext>;
}

export const useVoice = () => use(VoiceContext);
export const useTexts = () => pageTexts(useVoice());
