// The booking page's "Agent instructions" (docs/specs/guest-scheduler.md §10, Agents): text a guest copies into their own AI
// agent, one that can read their calendar, so it books for them. It names the page's schedule (`<page>.json`,
// routes/book.ts) and the booking call (POST /v1/book/<token>), which need no sign-in.
import type { PageInfo } from './api';

export function agentInstructions(pageUrl: string, page: PageInfo): string {
  const url = pageUrl.replace(/[?#].*$/, '').replace(/\/+$/, '');
  const token = url.split('/').pop() ?? '';
  const origin = new URL(url).origin;
  const lengths = page.durations.join(', ');
  return [
    `Book a meeting for me with ${page.ownerName} ("${page.title}") on their FreeFlow booking page: ${url}`,
    '',
    'Send every request with the header "User-Agent: FreeFlow-Booking-Agent/1.0". The site refuses some default ones (Python\'s urllib gets "403 error 1010").',
    '',
    '1. Read the open times (JSON, no sign-in needed):',
    `   GET ${url}.json?tz=<my IANA time zone>&days=14`,
    `   "schedule" lists each meeting length (${lengths} minutes) with its open start times by day. Add &from=YYYY-MM-DD for later days (at most 31 days per request).`,
    '2. Check my calendar and pick a start time when I am free. If I gave you a preferred time or length, use it; if nothing fits, ask me.',
    '3. Book it with a JSON request:',
    `   POST ${origin}/v1/book/${token}`,
    '   Content-Type: application/json',
    '   User-Agent: FreeFlow-Booking-Agent/1.0',
    `   { "start": "<a start time, exactly as listed>", "duration": <minutes>, "name": "<my name>", "email": "<my email>", "note": "<optional>", "tz": "<my time zone>" }`,
    '   A 409 answer with code "slot_taken" means the time was just taken: pick another from the starts it lists.',
    '4. Tell me the time you booked, and give me the "manageUrl" from the answer: it is my link to cancel or reschedule.',
    '   An invitation also goes to my email address. Add the meeting to my calendar only if I ask you to.',
  ].join('\n');
}
