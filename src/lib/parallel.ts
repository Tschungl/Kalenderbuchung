const queues = new Map<string, Promise<unknown>>();

/**
 * Erledigt alles mit demselben Schlüssel nacheinander, in der Reihenfolge, in der es ankommt. `before` ist das Ergebnis
 * davor, wenn es direkt anschließt. Das gilt nur in diesem Prozess: Was nie gleichzeitig passieren darf, braucht zusätzlich
 * eine Sperre in der Datenbank. Wer hier wartet, belegt aber keine der wenigen Verbindungen zu ihr.
 */
export async function inTurn<T>(key: string, work: (before?: T) => Promise<T>): Promise<T> {
  const before = queues.get(key) as Promise<T> | undefined;
  const mine = before ? before.then(work, () => work()) : work();
  queues.set(key, mine);
  try {
    return await mine;
  } finally {
    if (queues.get(key) === mine) queues.delete(key);
  }
}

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
