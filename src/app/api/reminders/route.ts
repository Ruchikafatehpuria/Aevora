import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { fireDueReminders } from "@/lib/tasks/server";
import { runDueSchedules } from "@/lib/automation/engine";

/** Polled by the app shell about once a minute: sends any reminders that are now due. */
export async function POST() {
  const session = await getSession();
  if (!session?.user.emailVerified) return NextResponse.json({ fired: [] }, { status: 401 });
  // Scheduled automations run first, so reminders and notifications they create go out in this same poll.
  const ran = await runDueSchedules(session.user.id).catch((e) => (console.error("schedules", e), 0));
  const fired = await fireDueReminders(session.user.id);
  return NextResponse.json({ fired, refresh: ran > 0 });
}
