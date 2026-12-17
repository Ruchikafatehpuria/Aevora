import "server-only";
import { after } from "next/server";
import { emitEvent } from "./engine";

type EventType = Parameters<typeof emitEvent>[1];

/** Fires automations after the response is sent, so the user's action stays fast. */
export function fire(userId: string, type: EventType, data: Record<string, unknown>) {
  try {
    after(() => emitEvent(userId, type, data));
  } catch {
    // Outside a request (scripts, background jobs): run it without waiting.
    void emitEvent(userId, type, data);
  }
}
