"use client";

import { useRef } from "react";
import { useT } from "@/components/TeamLanguage";
import { useEmailQuestion } from "@/components/booking/useEmailQuestion";
import { VoiceProvider } from "@/components/booking/VoiceProvider";
import { voiceOf } from "@/lib/texts/voice";
import { SubmitButton } from "./ActionForm";

/**
 * SubmitButton für Formulare mit dem Feld „email“. Sieht die Adresse vertippt aus, steht an seiner Stelle erst eine
 * Frage. Eine Einladung ins Team an eine falsche Adresse gäbe sonst Fremden Zugang.
 */
export function EmailSubmitButton(props: React.ComponentProps<typeof SubmitButton>) {
  const t = useT();
  const form = useRef<HTMLFormElement>(null);
  const field = () => form.current!.elements.namedItem("email") as HTMLInputElement;
  const { asks, question } = useEmailQuestion((email) => void (field().value = email));
  if (question) {
    return (
      <div className="basis-full">
        <VoiceProvider voice={voiceOf(t.language, "DU")}>{question}</VoiceProvider>
      </div>
    );
  }
  return (
    <SubmitButton
      {...props}
      onClick={(e) => {
        form.current = e.currentTarget.form;
        if (asks(field().value)) e.preventDefault();
      }}
    />
  );
}
