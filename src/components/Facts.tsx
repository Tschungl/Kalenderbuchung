/** Angaben untereinander, auf breiten Bildschirmen mit der Bezeichnung links */
export const Facts = ({ children }: { children: React.ReactNode }) => (
  <dl className="grid gap-x-6 gap-y-3 text-sm [overflow-wrap:anywhere] sm:grid-cols-[auto_minmax(0,1fr)]">{children}</dl>
);

export function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-muted max-sm:-mb-2.5">{label}</dt>
      <dd className="whitespace-pre-line">{children}</dd>
    </>
  );
}
