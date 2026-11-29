// Sending one message to many people (docs/specs/people.md §10.2). The caller says who gets it; this module does not know
// about members, workspaces or lists. Each recipient is one send in its own try, so one bad address costs one email, not
// the batch, and the answer is a count rather than a yes or no.
import type { OutgoingMail } from '../mail';
import { renderEmailHtml, renderEmailText, type EmailContent } from './render';

export interface Recipient {
  address: string;
  name?: string;
}

/** The message, the same for every recipient. */
export interface Broadcast extends EmailContent {
  subject: string;
  fromName?: string;
  replyTo?: string;
}

export interface BroadcastResult {
  sent: number;
  failed: number;
  /** The addresses that failed, so the sender can see which. */
  failedAddresses: string[];
}

/** The subject of a test send: the one place that tells the author this copy is not the real one. */
export const TEST_SUBJECT_PREFIX = '[Test] ';

/** The mail for one recipient. */
export function messageFor(b: Broadcast, to: Recipient): OutgoingMail {
  return {
    to: to.address,
    subject: b.subject,
    text: renderEmailText(b),
    html: renderEmailHtml(b),
    ...(b.fromName ? { fromName: b.fromName } : {}),
    ...(b.replyTo ? { replyTo: b.replyTo } : {}),
  };
}

/** Sends `b` to each recipient once (by address, ignoring case), one at a time, and counts what went. */
export async function sendEach(
  b: Broadcast,
  recipients: Recipient[],
  send: (m: OutgoingMail) => Promise<unknown>,
): Promise<BroadcastResult> {
  const seen = new Set<string>();
  const result: BroadcastResult = { sent: 0, failed: 0, failedAddresses: [] };
  for (const r of recipients) {
    const key = r.address.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    try {
      await send(messageFor(b, r));
      result.sent += 1;
    } catch (err) {
      result.failed += 1;
      result.failedAddresses.push(r.address);
      console.error(`[broadcast] send failed to=${r.address}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return result;
}

/** The same message to its author alone, with the subject marked as a test. */
export function sendTest(b: Broadcast, author: Recipient, send: (m: OutgoingMail) => Promise<unknown>): Promise<BroadcastResult> {
  return sendEach({ ...b, subject: `${TEST_SUBJECT_PREFIX}${b.subject}` }, [author], send);
}

/**
 * A sliding window over past sends: the times (ms) still inside it, and whether `n` more fit under `limit`. The caller
 * keeps the times in its own store, so the limit holds across requests and restarts.
 */
export function withinWindow(times: number[], n: number, limit: number, windowMs: number, now = Date.now()): { kept: number[]; ok: boolean } {
  const kept = times.filter((t) => now - t < windowMs);
  return { kept, ok: kept.length + n <= limit };
}
