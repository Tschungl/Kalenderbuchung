/**
 * Rechenaufgabe der Bot-Prüfung, für Browser und Server. Gesucht sind Zahlen, deren SHA-256-Prüfsumme zusammen mit der
 * Aufgabe mit einer bestimmten Anzahl Nullen beginnt. Finden kostet Rechenzeit, Nachprüfen fast nichts.
 *
 * SHA-256 steht hier selbst, weil `crypto.subtle` nur auf https-Seiten geht und für jede Zahl einzeln warten müsste. Die
 * Buchungsseite kann auch in eine http-Seite eingebettet sein.
 */

/** Mehrere kleine Aufgaben statt einer großen: So dauert es auf demselben Gerät jedes Mal ungefähr gleich lang */
export const PARTS = 8;

const K = new Uint32Array(64);
const START = new Uint32Array(8);
{
  const fraction = (x: number) => ((x - Math.floor(x)) * 2 ** 32) | 0;
  for (let n = 2, found = 0; found < 64; n++) {
    let prime = true;
    for (let d = 2; d * d <= n; d++) if (n % d === 0) prime = false;
    if (!prime) continue;
    if (found < 8) START[found] = fraction(Math.sqrt(n));
    K[found++] = fraction(Math.cbrt(n));
  }
}

const w = new Uint32Array(64);

/** Verrechnet einen Block (steht in w[0..15]) mit dem Zwischenstand */
function compress(state: Uint32Array) {
  for (let i = 16; i < 64; i++) {
    const a = w[i - 15], b = w[i - 2];
    const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
    const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
    w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
  }
  let a = state[0] | 0, b = state[1] | 0, c = state[2] | 0, d = state[3] | 0;
  let e = state[4] | 0, f = state[5] | 0, g = state[6] | 0, h = state[7] | 0;
  for (let i = 0; i < 64; i++) {
    const s1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
    const t1 = (h + s1 + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
    const s0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
    const t2 = (s0 + ((a & b) ^ (a & c) ^ (b & c))) | 0;
    h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
  }
  state[0] += a; state[1] += b; state[2] += c; state[3] += d; state[4] += e; state[5] += f; state[6] += g; state[7] += h;
}

/** Prüfsumme eines Textes als acht Zahlen */
export function sha256(text: string): Uint32Array {
  const bytes = new TextEncoder().encode(text);
  const padded = new Uint8Array(Math.ceil((bytes.length + 9) / 64) * 64);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 4, bytes.length * 8);
  const state = START.slice();
  for (let at = 0; at < padded.length; at += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(at + i * 4);
    compress(state);
  }
  return state;
}

const state = new Uint32Array(8);

/** Beginnt die Prüfsumme aus Aufgabe, Teil und Zahl mit so vielen Nullen? Immer genau ein Block, deshalb schnell. */
export function fits(seed: Uint32Array, part: number, value: number, bits: number) {
  w.set(seed);
  w[8] = part;
  w[9] = value;
  w[10] = 0x80000000;
  w.fill(0, 11, 15);
  w[15] = 40 * 8;
  state.set(START);
  compress(state);
  return Math.clz32(state[0]) >= bits;
}

/** So viele Nullen verlangt eine Aufgabe: „Ablauf.Nullen.Zufall.Unterschrift“ */
export const bitsOf = (task: string) => Number(task.split(".")[1]);

/**
 * Löst die Aufgabe in kleinen Schritten: Jedes `next()` rechnet höchstens `sliceMs` lang. Dazwischen kann der Browser
 * Eingaben annehmen. Fertig ist „Aufgabe~Zahl.Zahl.…“.
 */
export function* solving(task: string, sliceMs = 10): Generator<undefined, string> {
  const [seed, bits] = [sha256(task), bitsOf(task)];
  const values: number[] = [];
  let until = performance.now() + sliceMs;
  for (let part = 0; part < PARTS; part++) {
    let value = 0;
    while (!fits(seed, part, value, bits)) {
      if (++value % 512) continue;
      if (performance.now() < until) continue;
      yield;
      until = performance.now() + sliceMs;
    }
    values.push(value);
  }
  return `${task}~${values.map((v) => v.toString(36)).join(".")}`;
}
