"use client";

import { useState } from "react";
import { Select } from "./Select";

const UNITS = { "1": "Minuten", "60": "Stunden", "1440": "Tage" } as const;
type Unit = keyof typeof UNITS;

/** Zeigt 240 Minuten als „4 Stunden“. Abgeschickt werden unter `name` immer Minuten. */
export function DurationField({ name, label, value, max, suffix, hint }: { name: string; label: string; value: number; max: number; suffix?: string; hint?: string }) {
  const [unit, setUnit] = useState<Unit>(value && value % 1440 === 0 ? "1440" : value && value % 60 === 0 ? "60" : "1");
  const [amount, setAmount] = useState(String(value / Number(unit)));
  return (
    <div>
      <label className="label" htmlFor={name}>{label}</label>
      <input type="hidden" name={name} value={Math.round(Number(amount) * Number(unit))} />
      <div className="flex items-center gap-2">
        <input
          className="input w-20"
          type="number"
          id={name}
          min={0}
          max={Math.floor(max / Number(unit))}
          required
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
        <Select className="w-32" aria-label={`${label}, Einheit`} value={unit} onChange={(e) => setUnit(e.target.value as Unit)}>
          {Object.entries(UNITS).map(([minutes, text]) => <option key={minutes} value={minutes}>{text}</option>)}
        </Select>
        {suffix && <span className="text-sm text-soft">{suffix}</span>}
      </div>
      {hint && <p className="hint">{hint}</p>}
    </div>
  );
}
