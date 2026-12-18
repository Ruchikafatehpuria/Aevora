import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";
import { runRule } from "@/lib/automation/engine";

const MAX_BODY = 100_000;

/**
 * Incoming webhook: any app can POST JSON (or form data, or text) here to run the automation that owns the token.
 * GET returns a short description, so people can check the URL in a browser.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const rule = token.length <= 64 ? await db.automationRule.findUnique({ where: { hookToken: token }, select: { id: true, enabled: true } }) : null;
  if (!rule) {
    // Guessing tokens is limited per address; known tokens get their own limit below.
    const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0]!.trim() || "unknown";
    if (!(await rateLimit(`hook-miss:${ip}`, 30, 3600))) return NextResponse.json({ ok: false, error: "Too many calls this hour" }, { status: 429 });
    return NextResponse.json({ ok: false, error: "Unknown webhook" }, { status: 404 });
  }
  if (!(await rateLimit(`hook:${rule.id}`, 120, 3600))) return NextResponse.json({ ok: false, error: "Too many calls this hour" }, { status: 429 });
  if (!rule.enabled) return NextResponse.json({ ok: false, error: "This automation is switched off" }, { status: 409 });

  const raw = (await req.text()).slice(0, MAX_BODY);
  let data: Record<string, unknown> = {};
  const type = req.headers.get("content-type") ?? "";
  try {
    if (type.includes("json") || /^\s*[{[]/.test(raw)) {
      const parsed = JSON.parse(raw);
      data = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : { items: parsed };
    } else if (type.includes("form-urlencoded")) data = Object.fromEntries(new URLSearchParams(raw));
  } catch {
    // Not JSON after all: keep the raw text only.
  }
  const run = await runRule(rule.id, { ...data, body: raw });
  if (!run) return NextResponse.json({ ok: false, error: "Too many automation runs this hour" }, { status: 429 });
  return NextResponse.json({ ok: run?.status === "SUCCESS", status: run?.status, error: run?.error ?? undefined }, { status: run?.status === "SUCCESS" ? 200 : 500 });
}

export async function GET() {
  return NextResponse.json({ ok: true, info: "Syncly automation webhook. Send a POST with JSON to run it." });
}
