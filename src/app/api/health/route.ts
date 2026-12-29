import { NextResponse } from "next/server";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

/** GET /api/health  ->  200, wenn App und Datenbank antworten (für Docker und Überwachungsdienste) */
export async function GET() {
  try {
    await Promise.race([
      db.$queryRaw`SELECT 1`,
      new Promise((_, reject) => setTimeout(() => reject(new Error("Zeitüberschreitung")), 3000).unref()),
    ]);
    return NextResponse.json({ status: "ok" });
  } catch (err) {
    console.error("[health] Datenbank antwortet nicht", err);
    return NextResponse.json({ status: "fehler" }, { status: 503 });
  }
}
