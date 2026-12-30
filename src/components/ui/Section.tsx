/** Abschnitt einer Einstellungsseite: links worum es geht, rechts die Felder */
export function Section({ title, text, children, id }: { title: string; text?: React.ReactNode; children: React.ReactNode; id?: string }) {
  return (
    <section id={id} aria-label={title} className="grid scroll-mt-6 gap-x-8 gap-y-3 lg:grid-cols-[14rem_minmax(0,1fr)]">
      <div className="lg:pt-6">
        <h2 className="section-title">{title}</h2>
        {text && <p className="mt-1 text-sm text-muted">{text}</p>}
      </div>
      <div className="card min-w-0 space-y-5 self-start">{children}</div>
    </section>
  );
}
