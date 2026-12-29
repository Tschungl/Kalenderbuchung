"use client";

import type { LocationType } from "@prisma/client";
import { useState } from "react";
import { Icon, type IconName } from "@/components/ui/Icon";

const FIXED_LINK = { label: "Fester Link als Ersatz", type: "url", placeholder: "https://" } as const;

type Kind = {
  type: LocationType;
  label: string;
  icon: IconName;
  hint?: string;
  field?: { label: string; placeholder: string; type?: "url"; required?: boolean };
};

const KINDS: Kind[] = [
  { type: "GOOGLE_MEET", label: "Google Meet", icon: "video", hint: "Der Link entsteht bei jeder Buchung von selbst. Bei Gastgebern mit Outlook wird es ein Teams-Termin." },
  { type: "MS_TEAMS", label: "Microsoft Teams", icon: "video", hint: "Der Link entsteht von selbst, wenn der Gastgeber mit Microsoft 365 angemeldet ist. Für alle anderen gilt der feste Link.", field: FIXED_LINK },
  { type: "ZOOM", label: "Zoom", icon: "video", hint: "Der Link entsteht von selbst, wenn der Gastgeber Zoom unter „Integrationen“ verbunden hat. Für alle anderen gilt der feste Link.", field: FIXED_LINK },
  { type: "PHONE", label: "Telefon", icon: "phone", field: { label: "Deine Telefonnummer oder ein Hinweis", placeholder: "z.B. +49 30 123456 oder: Wir rufen Sie an" } },
  { type: "IN_PERSON", label: "Vor Ort", icon: "pin", field: { label: "Adresse", placeholder: "z.B. Musterstraße 1, 10115 Berlin" } },
  { type: "CUSTOM_LINK", label: "Eigener Link", icon: "link", field: { label: "Link", type: "url", placeholder: "https://meet.firma.de/raum", required: true } },
];

/** `askPhone`: nimmt die Frage nach der Telefonnummer ins Buchungsformular auf. Fehlt, wenn schon danach gefragt wird. */
export function LocationField({ type: savedType, value, askPhone }: { type: LocationType; value: string; askPhone?: () => void }) {
  const [type, setType] = useState(savedType);
  const [text, setText] = useState(value);
  const kind = KINDS.find((k) => k.type === type)!;
  return (
    <>
      <fieldset>
        <legend className="sr-only">Ort</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {KINDS.map((k) => (
            <label key={k.type} className="choice items-center">
              <input type="radio" name="locationType" value={k.type} checked={type === k.type} onChange={() => setType(k.type)} className="sr-only" />
              <Icon name={k.icon} className="h-5 w-5 text-accent-text" />
              <span className="font-semibold leading-snug">{k.label}</span>
            </label>
          ))}
        </div>
        {kind.hint && <p className="hint">{kind.hint}</p>}
      </fieldset>
      {kind.field && (
        <div>
          <label className="label" htmlFor="locationValue">
            {kind.field.label}
            {!kind.field.required && <span className="font-normal text-muted"> (optional)</span>}
          </label>
          <input
            className="input"
            id="locationValue"
            name="locationValue"
            type={kind.field.type ?? "text"}
            maxLength={500}
            placeholder={kind.field.placeholder}
            required={kind.field.required}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          {type === "PHONE" && (
            <p className="hint">
              {askPhone ? "Ruft ihr an? " : "Die Telefonnummer des Kunden wird beim Buchen abgefragt."}
              {askPhone && <button type="button" className="link" onClick={askPhone}>Telefonnummer des Kunden abfragen</button>}
            </p>
          )}
        </div>
      )}
    </>
  );
}
