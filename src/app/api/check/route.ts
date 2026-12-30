import { NextResponse } from "next/server";
import { customerRoute } from "@/lib/customerRoute";
import { newTask } from "@/lib/security/botCheck";

/** GET /api/check  ->  Aufgabe der unsichtbaren Bot-Prüfung, gilt für eine Buchung oder ein KI-Gespräch */
export const GET = customerRoute("check", async () => NextResponse.json({ task: newTask() }, { headers: { "Cache-Control": "no-store" } }));
