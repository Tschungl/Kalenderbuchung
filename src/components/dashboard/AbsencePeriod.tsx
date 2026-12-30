"use client";

import { useState } from "react";
import { Select } from "@/components/ui/Select";

type Props = {
  /** Leer, wenn es nur um die eigenen Termine geht */
  people: { id: string; name: string }[];
  person: string;
  from: string;
  to: string;
  today: string;
};

/** Wer ist wann nicht da? Führt auf dieselbe Seite mit den Terminen dieser Zeit. */
export function AbsencePeriod({ people, person, from, to, today }: Props) {
  const [first, setFirst] = useState(from);
  const [last, setLast] = useState(to);
  return (
    <form action="/dashboard/abwesenheit" className="card flex flex-wrap items-end gap-x-4 gap-y-4">
      {people.length > 0 && (
        <div className="min-w-48 flex-1 sm:max-w-64">
          <label className="label" htmlFor="person">Wer ist nicht da?</label>
          <Select id="person" name="person" defaultValue={person}>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </div>
      )}
      <div>
        <label className="label" htmlFor="von">Erster Tag</label>
        <input
          className="input w-auto"
          type="date"
          id="von"
          name="von"
          min={today}
          required
          value={first}
          onChange={(e) => {
            setFirst(e.target.value);
            if (e.target.value > last) setLast(e.target.value);
          }}
        />
      </div>
      <div>
        <label className="label" htmlFor="bis">Letzter Tag</label>
        <input className="input w-auto" type="date" id="bis" name="bis" min={first} required value={last} onChange={(e) => setLast(e.target.value)} />
      </div>
      <button className="btn-secondary">Termine zeigen</button>
    </form>
  );
}
