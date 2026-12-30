/** Bearbeitet viele Einträge, aber höchstens `limit` gleichzeitig. Nach `until` (ms seit 1970) beginnt nichts Neues mehr. */
export async function inParallel<T>(items: T[], limit: number, work: (item: T) => Promise<void>, until = Infinity) {
  const queue = items.values();
  const next = async () => {
    for (const item of queue) {
      if (Date.now() > until) return;
      await work(item);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, next));
}
