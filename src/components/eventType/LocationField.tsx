"use client";

import type { LocationType } from "@prisma/client";
import { useState } from "react";
import { useT } from "@/components/TeamLanguage";
import { Icon, type IconName } from "@/components/ui/Icon";
import { both, type Both } from "@/lib/texts/team";

const FIXED_LINK = { label: both("Fester Link als Ersatz", "Fixed link as a fallback"), type: "url", placeholder: both("https://", "https://") } as const;

type Kind = {
  type: LocationType;
  label: Both;
  icon: IconName;
  hint?: Both;
  field?: { label: Both; placeholder: Both; type?: "url"; required?: boolean };
};

const KINDS: Kind[] = [
  { type: "GOOGLE_MEET", label: both("Google Meet", "Google Meet"), icon: "video", hint: both("Der Link entsteht bei jeder Buchung von selbst. Bei Gastgebern mit Outlook wird es ein Teams-Termin.", "The link is created automatically for each booking. For hosts with Outlook, it will be a Teams meeting.") },
  { type: "MS_TEAMS", label: both("Microsoft Teams", "Microsoft Teams"), icon: "video", hint: both("Der Link entsteht von selbst, wenn der Gastgeber mit Microsoft 365 angemeldet ist. Für alle anderen gilt der feste Link.", "The link is created automatically if the host is signed in with Microsoft 365. For everyone else, the fixed link is used."), field: FIXED_LINK },
  { type: "ZOOM", label: both("Zoom", "Zoom"), icon: "video", hint: both("Der Link entsteht von selbst, wenn der Gastgeber Zoom unter „Integrationen“ verbunden hat. Für alle anderen gilt der feste Link.", "The link is created automatically if the host has connected Zoom under “Integrations”. For everyone else, the fixed link is used."), field: FIXED_LINK },
  { type: "PHONE", label: both("Telefon", "Phone"), icon: "phone", field: { label: both("Deine Telefonnummer oder ein Hinweis", "Your phone number or a note"), placeholder: both("z.B. +49 30 123456 oder: Wir rufen Sie an", "e.g. +44 20 7946 0000 or: We will call you") } },
  { type: "IN_PERSON", label: both("Vor Ort", "In person"), icon: "pin", field: { label: both("Adresse", "Address"), placeholder: both("z.B. Musterstraße 1, 10115 Berlin", "e.g. 1 Example Street, London") } },
  { type: "CUSTOM_LINK", label: both("Eigener Link", "Custom link"), icon: "link", field: { label: both("Link", "Link"), type: "url", placeholder: both("https://meet.firma.de/raum", "https://meet.company.com/room"), required: true } },
];

/** `askPhone`: nimmt die Frage nach der Telefonnummer ins Buchungsformular auf. Fehlt, wenn schon danach gefragt wird. */
export function LocationField({ type: savedType, value, askPhone }: { type: LocationType; value: string; askPhone?: () => void }) {
  const t = useT();
  const [type, setType] = useState(savedType);
  const [text, setText] = useState(value);
  const kind = KINDS.find((k) => k.type === type)!;
  return (
    <>
      <fieldset>
        <legend className="sr-only">{t("Ort", "Location")}</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {KINDS.map((k) => (
            <label key={k.type} className="choice items-center">
              <input type="radio" name="locationType" value={k.type} checked={type === k.type} onChange={() => setType(k.type)} className="sr-only" />
              <Icon name={k.icon} className="h-5 w-5 text-accent-text" />
              <span className="font-semibold leading-snug">{t(k.label)}</span>
            </label>
          ))}
        </div>
        {kind.hint && <p className="hint">{t(kind.hint)}</p>}
      </fieldset>
      {kind.field && (
        <div>
          <label className="label" htmlFor="locationValue">
            {t(kind.field.label)}
            {!kind.field.required && <span className="font-normal text-muted">{t(" (optional)", " (optional)")}</span>}
          </label>
          <input
            className="input"
            id="locationValue"
            name="locationValue"
            type={kind.field.type ?? "text"}
            maxLength={500}
            placeholder={t(kind.field.placeholder)}
            required={kind.field.required}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          {type === "PHONE" && (
            <p className="hint">
              {askPhone ? t("Ruft ihr an? ", "Do you make the call? ") : t("Die Telefonnummer des Kunden wird beim Buchen abgefragt.", "The customer’s phone number is requested when booking.")}
              {askPhone && <button type="button" className="link" onClick={askPhone}>{t("Telefonnummer des Kunden abfragen", "Ask for the customer’s phone number")}</button>}
            </p>
          )}
        </div>
      )}
    </>
  );
}
