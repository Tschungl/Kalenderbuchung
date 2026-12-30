import { createHash } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { checkSolution, freeSolution, newTask } from "./botCheck";
import { PARTS, fits, sha256, solving } from "./puzzle";

function solve(task: string) {
  const steps = solving(task);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

describe("Bot-Prüfung", () => {
  beforeAll(() => void vi.stubEnv("AUTH_SECRET", "nur-fuer-tests-nur-fuer-tests-nur-fuer-tests"));

  it("rechnet SHA-256 wie alle anderen", () => {
    const hex = (words: Uint32Array) => [...words].map((v) => v.toString(16).padStart(8, "0")).join("");
    for (const text of ["", "abc", "ä".repeat(27), ...[55, 56, 63, 64, 119, 200].map((n) => "x".repeat(n))]) {
      expect(hex(sha256(text))).toBe(createHash("sha256").update(text).digest("hex"));
    }
    const seed = sha256("aufgabe");
    for (let value = 0; value < 300; value++) {
      const block = Buffer.alloc(40);
      [...seed, 3, value].forEach((v, i) => block.writeUInt32BE(v, i * 4));
      const first = createHash("sha256").update(block).digest().readUInt32BE(0);
      expect(fits(seed, 3, value, 5)).toBe(first < 2 ** 27);
    }
  });

  it("nimmt an, was der Browser gerechnet hat", () => {
    expect(() => checkSolution(solve(newTask({ bits: 8 })), "a")).not.toThrow();
  });

  it("lehnt falsche, fremde, leichter gemachte und alte Lösungen ab", () => {
    const wrong = /Sicherheitsprüfung/;
    const task = newTask({ bits: 12 });
    const good = solve(task);
    const [expires, , random, signature] = task.split(".");
    const zeros = Array(PARTS).fill("0").join(".");
    for (const bad of [undefined, "", "~", "...~", `${task}~${zeros}`, good.slice(0, -2), `${good}.0`, `${expires}.0.${random}.${signature}~${zeros}`, good.replace(expires, `${expires}0`), `${task}~${Array(PARTS).fill("zzzzzzz").join(".")}`, `${task}~${Array(PARTS).fill("-1").join(".")}`]) {
      expect(() => checkSolution(bad, "a"), String(bad)).toThrow(wrong);
    }
    expect(() => checkSolution(good, "a", Date.now() + 31 * 60_000)).toThrow(wrong);
    expect(() => checkSolution(good, "a")).not.toThrow();
  });

  it("gilt nur für eine Anfrage, auch wenn sie mehrmals ankommt", () => {
    const solution = freeSolution();
    checkSolution(solution, "a");
    expect(() => checkSolution(solution, "a")).not.toThrow();
    expect(() => checkSolution(solution, "b")).toThrow(/Sicherheitsprüfung/);
  });
});
