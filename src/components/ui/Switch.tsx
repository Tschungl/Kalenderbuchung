/** Schalter mit Beschriftung links und Erklärung darunter */
export function Switch({ label, hint, ...input }: { label: string; hint?: string } & Omit<React.ComponentProps<"input">, "type" | "className">) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-6 text-sm">
      <span>
        <span className="font-semibold">{label}</span>
        {hint && <span className="mt-0.5 block text-muted">{hint}</span>}
      </span>
      <input {...input} type="checkbox" role="switch" className="switch" />
    </label>
  );
}
