// People newsletters (docs/specs/people.md §13): the tables, the request bodies, the unsubscribe signature, the message
// for one person, and the pages a recipient sees when they unsubscribe. The People object (object.ts) holds the routes
// and the alarm that sends; this file has no state of its own.
import { z } from 'zod';
import { emailPage, renderEmailText } from '../broadcast/render';
import type { OutgoingMail } from '../mail';

/** The tables, in order; append-only (object.ts runs them after PEOPLE_DDL). */
export const NEWSLETTER_DDL: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS newsletters (id TEXT PRIMARY KEY, list_id TEXT NOT NULL, list_name TEXT NOT NULL, subject TEXT NOT NULL,
    markdown TEXT NOT NULL, from_name TEXT NOT NULL, reply_to TEXT, base_url TEXT NOT NULL, status TEXT NOT NULL,
    total INTEGER NOT NULL DEFAULT 0, sent INTEGER NOT NULL DEFAULT 0, failed INTEGER NOT NULL DEFAULT 0, skipped INTEGER NOT NULL DEFAULT 0,
    error TEXT, created_by TEXT, created_at INTEGER NOT NULL, finished_at INTEGER)`,
  'CREATE INDEX IF NOT EXISTS newsletters_list ON newsletters (list_id, created_at)',
  `CREATE TABLE IF NOT EXISTS newsletter_recipients (newsletter_id TEXT NOT NULL, person_id TEXT NOT NULL, email TEXT NOT NULL,
    status TEXT NOT NULL, error TEXT, at INTEGER, PRIMARY KEY (newsletter_id, person_id))`,
  'CREATE INDEX IF NOT EXISTS newsletter_recipients_status ON newsletter_recipients (status, newsletter_id)',
];

/** How many emails one alarm sends, and the pause before the next batch. */
export const BATCH = 25;
export const BATCH_PAUSE_MS = 1000;
/** After the mail service says "not now" (a daily or rate limit), the pause before trying again. */
export const LATER_MS = 15 * 60_000;
/** No second send to the same list this soon after the first: a double click must not email everyone twice. */
export const RESEND_GAP_MS = 2 * 60_000;
/** One test email per sender this often. */
export const TEST_GAP_MS = 15_000;
export const MAX_SUBJECT = 200;
export const MAX_BODY = 50_000;
export const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const IMAGE_TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };

export type NewsletterStatus = 'sending' | 'sent' | 'cancelled';

/** A newsletter as the API answers it. */
export interface NewsletterDTO {
  id: string;
  listId: string;
  listName: string;
  subject: string;
  fromName: string;
  status: NewsletterStatus;
  /** The people it was for, and what became of them: sent, failed (a refusal or a hard bounce), skipped (opted out). */
  total: number;
  sent: number;
  failed: number;
  skipped: number;
  pending: number;
  /** Why it is waiting, when the mail service said "not now". */
  error?: string;
  createdBy: string | null;
  createdAt: string;
  finishedAt?: string;
  markdown?: string;
}

const FromName = z.string().trim().min(1).max(80).regex(/^[^<>@"\r\n]+$/, 'a name, not an address');

export const PreviewBody = z.object({
  markdown: z.string().max(MAX_BODY),
  fromName: FromName.optional(),
  listId: z.string().max(40).optional(),
}).strict();

export const TestBody = z.object({
  subject: z.string().trim().min(1).max(MAX_SUBJECT),
  markdown: z.string().trim().min(1).max(MAX_BODY),
  fromName: FromName.optional(),
  listId: z.string().max(40).optional(),
}).strict();

export const SendBody = TestBody.extend({ listId: z.string().min(1).max(40) }).strict();

// ---- the unsubscribe signature --------------------------------------------------------------------------------------

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** A new secret for an organization's links. */
export const newSecret = (): string => b64url(crypto.getRandomValues(new Uint8Array(32)));

/** The signature in a person's unsubscribe link: an HMAC of the organization and the person, so neither can be changed. */
export async function signUnsubscribe(secret: string, org: string, personId: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`unsubscribe:${org}:${personId}`)));
  return b64url(mac.slice(0, 18));
}

/** Whether `sig` is the person's signature, compared in constant time. */
export async function verifyUnsubscribe(secret: string, org: string, personId: string, sig: string): Promise<boolean> {
  const want = await signUnsubscribe(secret, org, personId);
  if (want.length !== sig.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0;
}

export const unsubscribeUrl = (base: string, org: string, personId: string, sig: string): string =>
  `${base.replace(/\/+$/, '')}/v1/unsubscribe/${encodeURIComponent(org)}/${encodeURIComponent(personId)}/${sig}`;

// ---- the message ----------------------------------------------------------------------------------------------------

/** Why the reader got it, under every newsletter. */
export const footerFor = (fromName: string, listName: string): string =>
  `You are getting this email from ${fromName} because you are on their ${listName} list.`;

/**
 * The email for one person: the body rendered once for the batch (`bodyHtml`), the footer with their own unsubscribe
 * link, and the one-click unsubscribe headers (RFC 8058) mail clients show as an Unsubscribe button.
 */
export function newsletterMail(n: { subject: string; markdown: string; fromName: string; replyTo: string | null; listName: string }, bodyHtml: string, to: string, unsubscribe: string): OutgoingMail {
  const footer = footerFor(n.fromName, n.listName);
  const footerLink = { text: 'Unsubscribe', url: unsubscribe };
  return {
    to,
    subject: n.subject,
    html: emailPage(bodyHtml, footer, footerLink),
    text: renderEmailText({ markdown: n.markdown, footer, footerLink }),
    fromName: n.fromName,
    ...(n.replyTo ? { replyTo: n.replyTo } : {}),
    headers: { 'List-Unsubscribe': `<${unsubscribe}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  };
}

// ---- the pages a recipient sees -------------------------------------------------------------------------------------

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function page(title: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(title)}</title>
<style>body{margin:0;background:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#1f2937}
main{max-width:440px;margin:12vh auto;background:#fff;border-radius:12px;padding:32px;box-shadow:0 1px 3px rgba(0,0,0,.08)}
h1{font-size:20px;margin:0 0 12px}p{line-height:1.5;margin:0 0 16px}button{background:#1a73e8;color:#fff;border:0;border-radius:8px;
padding:10px 18px;font-size:15px;font-weight:600;cursor:pointer}small{color:#6b7280}</style></head><body><main>${body}</main></body></html>`;
}

/** The link opened: a button, because a link scanner's GET must never unsubscribe anyone. */
export const confirmPage = (email: string): string => page('Unsubscribe', `<h1>Unsubscribe</h1>
<p>Stop sending email to <strong>${esc(email)}</strong> from these lists?</p>
<form method="post"><input type="hidden" name="confirm" value="1"><button type="submit">Unsubscribe</button></form>`);

export const donePage = (email: string): string => page('Unsubscribed', `<h1>You are unsubscribed</h1>
<p><strong>${esc(email)}</strong> will not get these emails any more.</p><small>You can close this page.</small>`);

export const testPage = (): string => page('Unsubscribe', `<h1>Unsubscribe</h1>
<p>This is a test email, so this link does nothing. In the real email, each person's link unsubscribes them.</p>`);

export const brokenPage = (): string => page('Link not valid', `<h1>This link is not valid</h1>
<p>It may have been copied wrong. Use the Unsubscribe link in the email again, or reply to the email and ask.</p>`);
