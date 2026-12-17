import { NextResponse, type NextRequest } from "next/server";
import { runDueSchedules } from "@/lib/automation/engine";

/**
 * Runs scheduled automations for everyone. Call it every few minutes from a scheduler (e.g. Vercel Cron or
 * cron-job.org) with the header "Authorization: Bearer $CRON_SECRET". Without it, schedules run while the app is open.
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ ok: false }, { status: 401 });
  const ran = await runDueSchedules();
  return NextResponse.json({ ok: true, ran });
}
