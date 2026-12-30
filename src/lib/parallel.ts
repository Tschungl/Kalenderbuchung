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

const lanes = new Map<string, { free: number; waiting: (() => void)[] }>();

/**
 * Lässt höchstens `limit` Vorgänge mit demselben Schlüssel gleichzeitig laufen, alle weiteren warten in ihrer Reihenfolge.
 * Wer nach `maxWaitMs` noch nicht dran war, gibt auf. Sonst würde die Schlange immer länger, wenn ein Anbieter nicht antwortet.
 */
export async function atMost<T>(limit: number, key: string, maxWaitMs: number, work: () => Promise<T>): Promise<T> {
  const lane = lanes.get(key) ?? { free: limit, waiting: [] };
  lanes.set(key, lane);
  if (lane.free > 0) lane.free--;
  else {
    await new Promise<void>((ready, giveUp) => {
      const turn = () => {
        clearTimeout(timer);
        ready();
      };
      const timer = setTimeout(() => {
        lane.waiting.splice(lane.waiting.indexOf(turn), 1);
        // Wie eine Ablehnung des Anbieters: Passiert ist sicher noch nichts
        giveUp(Object.assign(new Error(`Zu viele Anfragen gleichzeitig für ${key}`), { status: 429 }));
      }, maxWaitMs);
      lane.waiting.push(turn);
    });
  }
  try {
    return await work();
  } finally {
    const next = lane.waiting.shift();
    if (next) next(); // übernimmt den Platz
    else if (++lane.free === limit) lanes.delete(key);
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
