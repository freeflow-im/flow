// The Google Calendar REST driver (docs/specs/calendar.md §13): the same `Driver` as CalDAV, over the Calendar API v3, so a
// Google account needs only the `calendar.events` scope (approved for the OAuth project) rather than the full `calendar`
// scope Google's CalDAV endpoint asks for. The store keeps iCalendar for every driver, so this driver reads Google's
// event JSON into iCalendar objects and writes iCalendar objects back as event JSON:
// - an object is one iCalUID: the series (or plain event) and its exceptions, which the API lists as separate events.
//   Its href is `<calendar href><uid>.ics`, as the Calendar object names a new one (object.ts `hrefIn`), and its etag a
//   hash of its events' etags. A cancelled exception becomes an EXDATE on the series.
// - `calendar.events` cannot list calendars, so an account has its primary calendar and the ones the person added by ID
//   (`calendarIds`), each named by the events list itself (its `summary`, `timeZone` and `accessRole`). A grant with the
//   full `calendar` scope (`listAll`) lists the person's calendar list instead, and the ones added by ID still come too.
// - sync: a full listing ends with a `nextSyncToken`; a delta (events.list with that token) names the iCalUIDs that
//   changed, which are fetched again whole. A 410 (token expired), or a deleted event that does not say its iCalUID, falls
//   back to the full listing.
// - writes: insert (with the iCalUID) or patch only the fields that changed (an attendee may change nothing but their
//   own answer), each exception patched on its instance; `sendUpdates=all`, since Google schedules (object.ts `schedules`).
// - free/busy needs another scope: none (null), as on Google's CalDAV.
import ICAL from 'ical.js';
import { ApiError } from '../../errors';
import { authFailed, calendarError, conflict, connectFailed } from '../rules';
import { ianaOf, utcToWall } from '../tz';
import type { Changes, Credential, Discovery, Driver, Interval, RemoteCalendar, RemoteObject } from './caldav';

type Component = InstanceType<typeof ICAL.Component>;
type Property = InstanceType<typeof ICAL.Property>;
type Time = InstanceType<typeof ICAL.Time>;

export const GOOGLE_API = 'https://www.googleapis.com/calendar/v3/';
/** A Google account on this driver keeps this as its server URL (object.ts tells the drivers apart by it). */
export const isGoogleRest = (url: string) => url.startsWith(GOOGLE_API);
/** A calendar as an href, by its id; a person's primary calendar's id is their address. */
export const googleCalendarHref = (id: string) => `${GOOGLE_API}calendars/${encodeURIComponent(id.includes('@') && !id.includes('calendar.google.com') ? id.toLowerCase() : id)}/events/`;

/**
 * A Google calendar id from what a person pastes: the id itself (Settings → Integrate calendar → Calendar ID), or one of
 * Google's links that carry it (an embed link's `src`, an "add calendar" link's base64 `cid`, an iCal address). Null when
 * it is none of those.
 */
export function googleCalendarIdOf(input: string): string | null {
  const t = input.trim();
  if (!t) return null;
  let id = t;
  if (/^https?:\/\//i.test(t)) {
    let u: URL;
    try { u = new URL(t); } catch { return null; }
    const src = u.searchParams.get('src');
    const cid = u.searchParams.get('cid');
    const ical = /\/calendar\/ical\/([^/]+)\//.exec(u.pathname)?.[1];
    if (src) id = src;
    else if (cid) {
      try { id = cid.includes('@') ? cid : Buffer.from(cid.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'); } catch { return null; }
    } else if (ical) {
      try { id = decodeURIComponent(ical); } catch { return null; }
    } else return null;
  }
  id = id.trim();
  // Google's own ids can hold a `#` (en.usa#holiday@group.v.calendar.google.com).
  return /^[^\s/?]+@[^\s/?]+$/.test(id) && id.length <= 300 ? id : null;
}
/** An object's href in a calendar, as object.ts `hrefIn` makes it. */
export const objectHref = (calendar: string, uid: string) => new URL(`${encodeURIComponent(uid)}.ics`, calendar.endsWith('/') ? calendar : `${calendar}/`).href;

const PAGE = 2500;
const MAX_PAGES = 40;
/** More changed series than this in one delta: one full listing is cheaper than one request each. */
const MAX_DELTA_UIDS = 40;

export interface GTime { date?: string; dateTime?: string; timeZone?: string }
export interface GPerson { email?: string; displayName?: string; self?: boolean; organizer?: boolean; optional?: boolean; resource?: boolean; responseStatus?: string }
export interface GEvent {
  id: string; iCalUID?: string; etag?: string; status?: string; summary?: string; description?: string; location?: string;
  start?: GTime; end?: GTime; originalStartTime?: GTime; recurringEventId?: string; recurrence?: string[];
  organizer?: GPerson; attendees?: GPerson[]; transparency?: string; sequence?: number; created?: string; updated?: string;
  reminders?: { useDefault?: boolean; overrides?: { method?: string; minutes?: number }[] };
  hangoutLink?: string; conferenceData?: { entryPoints?: { entryPointType?: string; uri?: string }[] };
}
interface GList { items?: GEvent[]; nextPageToken?: string; nextSyncToken?: string; summary?: string; timeZone?: string; accessRole?: string; defaultReminders?: { method?: string; minutes?: number }[] }

/** The events of one iCalUID; `master` is the series or plain event (absent for an invitation to one occurrence). */
interface Group { uid: string; master: GEvent | null; exceptions: GEvent[] }
/** One entry of the person's calendar list (users/me/calendarList), as far as it is read. */
interface GCalendarListEntry { id: string; summary?: string; summaryOverride?: string; timeZone?: string; backgroundColor?: string; accessRole?: string; primary?: boolean; deleted?: boolean }

export interface GoogleRestOptions {
  /** The person's address: their primary calendar's id. */
  email: string;
  /** Other calendars the person added by id (their own secondary ones, others' shared ones, holidays). */
  calendarIds?: string[];
  /** The grant has the full `calendar` scope: list every calendar in the person's calendar list (calendarList). */
  listAll?: boolean;
  credential: Extract<Credential, { kind: 'bearer' }>;
  onTime?: (ms: number) => void;
  /** Tests: a fake API. */
  fetch?: typeof fetch;
  timeoutMs?: number;
}

const uidOfHref = (href: string) => {
  const last = new URL(href).pathname.split('/').filter(Boolean).at(-1) ?? '';
  return decodeURIComponent(last.replace(/\.ics$/, ''));
};
/** The API's list address for a calendar href (`.../events/` → `.../events`). */
const listUrl = (calendar: string) => calendar.replace(/\/$/, '');

/** A short, stable hash (FNV-1a, 52 bits) of a series' event etags: the object's etag. */
function hashOf(parts: string[]): string {
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (const ch of parts.join('|')) {
    const c = ch.codePointAt(0)!;
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0;
  }
  return `"${h1.toString(16).padStart(8, '0')}${(h2 & 0xfffff).toString(16).padStart(5, '0')}"`;
}
export function groupEtag(g: Group): string {
  const events = [...(g.master ? [g.master] : []), ...g.exceptions];
  if (events.length === 1 && events[0].etag) return events[0].etag;
  return hashOf(events.map((e) => `${e.id}=${e.etag ?? ''}`).sort());
}

/** Events by iCalUID. An event with no iCalUID (never seen) is named by its id. */
export function groupEvents(events: GEvent[]): Map<string, Group> {
  const out = new Map<string, Group>();
  for (const e of events) {
    const uid = e.iCalUID ?? e.id;
    let g = out.get(uid);
    if (!g) out.set(uid, (g = { uid, master: null, exceptions: [] }));
    if (e.recurringEventId) g.exceptions.push(e);
    else if (e.status !== 'cancelled') g.master = e;
  }
  // A group of only cancelled occurrences, or a cancelled series, is not there.
  for (const [uid, g] of out) if (!g.master && !g.exceptions.some((x) => x.status !== 'cancelled')) out.delete(uid);
  return out;
}

// ---- Google JSON → iCalendar ---------------------------------------------------------------------------------------

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const param = (s: string) => (/[:;,"]/.test(s) ? `"${s.replace(/"/g, "'")}"` : s);
const pad = (n: number, w = 2) => String(n).padStart(w, '0');
const basicDate = (iso: string) => iso.slice(0, 10).replace(/-/g, '');
const basicUtc = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');

/** A DTSTART-like property: a date, a wall time in the event's zone, or UTC when Google gives no zone. */
function timeLine(name: string, t: GTime | undefined, zone: string | null): string | null {
  if (!t) return null;
  if (t.date) return `${name};VALUE=DATE:${basicDate(t.date)}`;
  if (!t.dateTime) return null;
  // Read in the event's zone when the time has no offset (never the machine's own zone).
  const ms = instantOf({ dateTime: t.dateTime, timeZone: t.timeZone ?? zone ?? undefined });
  if (ms === null || Number.isNaN(ms)) return null;
  const tz = ianaOf(t.timeZone ?? zone ?? null);
  if (!tz || tz === 'UTC') return `${name}:${basicUtc(ms)}`;
  const w = utcToWall(ms, tz);
  return `${name};TZID=${tz}:${pad(w.y, 4)}${pad(w.mo)}${pad(w.d)}T${pad(w.h)}${pad(w.mi)}${pad(w.s)}`;
}

const PARTSTAT: Record<string, string> = { accepted: 'ACCEPTED', declined: 'DECLINED', tentative: 'TENTATIVE', needsAction: 'NEEDS-ACTION' };
function personParams(p: GPerson): string {
  return p.displayName ? `;CN=${param(p.displayName)}` : '';
}

function vevent(e: GEvent, uid: string, zone: string | null, defaults: number[], exdates: string[]): string[] {
  const tz = e.start?.timeZone ?? zone;
  const lines = ['BEGIN:VEVENT', `UID:${uid}`];
  const push = (l: string | null) => { if (l) lines.push(l); };
  push(timeLine('DTSTART', e.start, tz));
  push(timeLine('DTEND', e.end, e.end?.timeZone ?? tz));
  if (e.recurringEventId) push(timeLine('RECURRENCE-ID', e.originalStartTime, e.originalStartTime?.timeZone ?? tz));
  for (const r of e.recurrence ?? []) if (/^(RRULE|RDATE|EXDATE)[:;]/i.test(r)) lines.push(r);
  lines.push(...exdates);
  if (e.summary) lines.push(`SUMMARY:${esc(e.summary)}`);
  if (e.description) lines.push(`DESCRIPTION:${esc(e.description)}`);
  if (e.location) lines.push(`LOCATION:${esc(e.location)}`);
  lines.push(`STATUS:${e.status === 'tentative' ? 'TENTATIVE' : e.status === 'cancelled' ? 'CANCELLED' : 'CONFIRMED'}`);
  lines.push(`TRANSP:${e.transparency === 'transparent' ? 'TRANSPARENT' : 'OPAQUE'}`);
  lines.push(`SEQUENCE:${e.sequence ?? 0}`);
  if (e.created && !Number.isNaN(Date.parse(e.created))) lines.push(`CREATED:${basicUtc(Date.parse(e.created))}`);
  if (e.updated && !Number.isNaN(Date.parse(e.updated))) {
    lines.push(`LAST-MODIFIED:${basicUtc(Date.parse(e.updated))}`);
    lines.push(`DTSTAMP:${basicUtc(Date.parse(e.updated))}`);
  }
  if (e.organizer?.email) lines.push(`ORGANIZER${personParams(e.organizer)}:mailto:${e.organizer.email}`);
  for (const a of e.attendees ?? []) {
    if (!a.email) continue;
    const role = a.optional ? 'OPT-PARTICIPANT' : a.resource ? 'NON-PARTICIPANT' : 'REQ-PARTICIPANT';
    lines.push(`ATTENDEE${personParams(a)};ROLE=${role};PARTSTAT=${PARTSTAT[a.responseStatus ?? ''] ?? 'NEEDS-ACTION'}${a.resource ? ';CUTYPE=RESOURCE' : ''}:mailto:${a.email}`);
  }
  const conference = e.hangoutLink ?? e.conferenceData?.entryPoints?.find((p) => p.entryPointType === 'video')?.uri;
  if (conference) lines.push(`X-GOOGLE-CONFERENCE:${conference}`);
  const minutes = e.reminders?.useDefault === false ? (e.reminders.overrides ?? []).map((o) => o.minutes ?? 0) : e.reminders ? defaults : [];
  for (const m of [...new Set(minutes)]) lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Reminder', `TRIGGER:-PT${Math.max(0, m)}M`, 'END:VALARM');
  lines.push('END:VEVENT');
  return lines;
}

/**
 * One iCalUID's events as an iCalendar object: the series (or plain event) and each live exception; a cancelled exception
 * is an EXDATE on the series. `zone`: the calendar's, for times Google gives without one.
 */
export function groupToIcs(g: Group, zone: string | null, defaultReminders: number[] = []): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//FreeFlow//Google Calendar API//EN', 'CALSCALE:GREGORIAN'];
  if (g.master) {
    const tz = g.master.start?.timeZone ?? zone;
    const exdates = g.exceptions.filter((x) => x.status === 'cancelled')
      .map((x) => timeLine('EXDATE', x.originalStartTime, x.originalStartTime?.timeZone ?? tz))
      .filter((l): l is string => !!l);
    lines.push(...vevent(g.master, g.uid, zone, defaultReminders, exdates));
  }
  for (const x of g.exceptions) if (x.status !== 'cancelled') lines.push(...vevent(x, g.uid, g.master?.start?.timeZone ?? zone, defaultReminders, []));
  lines.push('END:VCALENDAR', '');
  return lines.join('\r\n');
}

// ---- iCalendar → Google JSON ---------------------------------------------------------------------------------------

/** The fields of an event this driver writes. */
export interface GBody {
  summary: string; description: string; location: string; start: GTime; end: GTime; recurrence?: string[];
  attendees: { email: string; displayName?: string; optional?: boolean; responseStatus: string }[];
  reminders: { useDefault: false; overrides: { method: 'popup'; minutes: number }[] };
  transparency: 'opaque' | 'transparent'; status: 'confirmed' | 'tentative';
}

const RESPONSE: Record<string, string> = { ACCEPTED: 'accepted', DECLINED: 'declined', TENTATIVE: 'tentative' };
const wallText = (t: Time) => `${pad(t.year, 4)}-${pad(t.month)}-${pad(t.day)}T${pad(t.hour)}:${pad(t.minute)}:${pad(t.second)}`;

/** A time as the API takes it: a date, a wall time with its zone, or an instant. `zone`: a floating time's. */
function gtime(t: Time, tzid: string | null, zone: string): GTime {
  if (t.isDate) return { date: `${pad(t.year, 4)}-${pad(t.month)}-${pad(t.day)}` };
  if (t.zone?.tzid === 'UTC' || tzid === 'UTC' || tzid === 'Z') return { dateTime: `${wallText(t)}Z` };
  const iana = ianaOf(tzid) ?? ianaOf(zone) ?? 'UTC';
  return { dateTime: wallText(t), timeZone: iana };
}
function propTime(p: Property | null, zone: string): GTime | null {
  const v = p?.getFirstValue() as Time | undefined;
  if (!v || typeof v !== 'object' || !('year' in v)) return null;
  const tzid = p!.getFirstParameter('tzid');
  return gtime(v, typeof tzid === 'string' ? tzid : null, zone);
}

/** One VEVENT as the API's event fields (no organizer, id or sequence: Google keeps those). */
export function veventToBody(ev: Component, zone: string): GBody & { originalStartTime?: GTime } {
  const text = (n: string) => { const v = ev.getFirstPropertyValue(n); return typeof v === 'string' ? v : ''; };
  const startProp = ev.getFirstProperty('dtstart');
  const start = propTime(startProp, zone);
  if (!start) throw calendarError(400, 'bad_request', 'The event has no start');
  let end = propTime(ev.getFirstProperty('dtend'), zone);
  if (!end) {
    const st = startProp!.getFirstValue() as Time;
    const e = st.clone();
    const dur = ev.getFirstPropertyValue('duration');
    if (dur && typeof dur === 'object' && 'toSeconds' in dur) e.addDuration(dur as InstanceType<typeof ICAL.Duration>);
    else if (st.isDate) e.day += 1;
    const tzid = startProp!.getFirstParameter('tzid');
    end = gtime(e, typeof tzid === 'string' ? tzid : null, zone);
  }
  const recurrence = ['rrule', 'rdate', 'exdate'].flatMap((n) => ev.getAllProperties(n).map((p) => p.toICALString()));
  const attendees = ev.getAllProperties('attendee').flatMap((p) => {
    const email = String(p.getFirstValue() ?? '').replace(/^mailto:/i, '').trim();
    if (!email.includes('@')) return [];
    const cn = p.getFirstParameter('cn');
    const role = String(p.getFirstParameter('role') ?? '').toUpperCase();
    const partstat = String(p.getFirstParameter('partstat') ?? '').toUpperCase();
    return [{ email, ...(typeof cn === 'string' && cn ? { displayName: cn } : {}), ...(role === 'OPT-PARTICIPANT' ? { optional: true } : {}), responseStatus: RESPONSE[partstat] ?? 'needsAction' }];
  });
  const overrides = [...new Set(ev.getAllSubcomponents('valarm').flatMap((a) => {
    const t = a.getFirstPropertyValue('trigger');
    if (!t || typeof t !== 'object' || !('toSeconds' in t)) return [];
    const s = (t as InstanceType<typeof ICAL.Duration>).toSeconds();
    return s <= 0 ? [Math.round(-s / 60)] : [];
  }))].sort((a, b) => a - b).slice(0, 5).map((minutes) => ({ method: 'popup' as const, minutes }));
  const status = String(ev.getFirstPropertyValue('status') ?? '').toUpperCase();
  const ridProp = ev.getFirstProperty('recurrence-id');
  const originalStartTime = ridProp ? propTime(ridProp, zone) ?? undefined : undefined;
  return {
    summary: text('summary'), description: text('description'), location: text('location'), start, end,
    ...(ridProp ? {} : { recurrence }),
    attendees, reminders: { useDefault: false, overrides },
    transparency: String(ev.getFirstPropertyValue('transp') ?? '').toUpperCase() === 'TRANSPARENT' ? 'transparent' : 'opaque',
    status: status === 'TENTATIVE' ? 'tentative' : 'confirmed',
    ...(originalStartTime ? { originalStartTime } : {}),
  };
}

/** The instant of a GTime, for matching an exception to its occurrence. */
const instantOf = (t: GTime | undefined): number | null => {
  if (!t) return null;
  if (t.date) return Date.parse(`${t.date}T00:00:00Z`);
  if (!t.dateTime) return null;
  if (/[zZ]|[+-]\d\d:\d\d$/.test(t.dateTime)) return Date.parse(t.dateTime);
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)/.exec(t.dateTime);
  if (!m) return null;
  const zone = ianaOf(t.timeZone ?? null) ?? 'UTC';
  // A wall time in a zone: the instant whose wall time it is.
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  const w = utcToWall(guess, zone);
  const off = Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s) - guess;
  return guess - off;
};
/** The fields of `body` that differ from `now` (both as this driver writes them). */
function changedFields(body: Record<string, unknown>, now: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(body)) if (JSON.stringify(v) !== JSON.stringify(now[k])) out[k] = v;
  return out;
}

// ---- the driver ----------------------------------------------------------------------------------------------------

export class GoogleRest implements Driver {
  private readonly base: typeof fetch;
  /** The last listing of each calendar (state() lists; etags() and get() read it), and its zone and default reminders. */
  private readonly listed = new Map<string, { groups: Map<string, Group>; zone: string | null; reminders: number[] }>();
  constructor(private readonly o: GoogleRestOptions) {
    this.base = o.fetch ?? ((input, init) => fetch(input, init));
  }

  /** Every request: the access token (refreshed once on a 401), a timeout, the time added to the request's timing. */
  private async request(url: string, init: RequestInit = {}): Promise<Response> {
    const started = Date.now();
    let refreshed = false;
    try {
      for (;;) {
        const headers = new Headers(init.headers);
        headers.set('authorization', `Bearer ${refreshed ? await this.o.credential.refresh() : await this.o.credential.token()}`);
        let res: Response;
        try {
          res = await this.base(url, { ...init, headers, signal: AbortSignal.timeout(this.o.timeoutMs ?? 20_000) });
        } catch (err) {
          throw connectFailed(`Could not reach Google Calendar: ${(err as Error).message || 'no answer'}`);
        }
        if (res.status === 401 && !refreshed) { refreshed = true; continue; }
        if (res.status === 401) throw authFailed('Google no longer gives FreeFlow access to this calendar; reconnect it');
        return res;
      }
    } finally {
      this.o.onTime?.(Date.now() - started);
    }
  }

  private async json<T>(url: string, init: RequestInit = {}, what = 'answer'): Promise<T> {
    const res = await this.request(url, init);
    if (!res.ok) throw await refused(res, what);
    return (await res.json()) as T;
  }

  /** Every page of an events list; `params` decide which. Null when Google no longer knows the sync token (410). */
  private async list(calendar: string, params: Record<string, string>): Promise<{ items: GEvent[]; token: string | null; head: GList } | null> {
    const items: GEvent[] = [];
    let page: string | undefined, head: GList = {}, token: string | null = null;
    for (let i = 0; i < MAX_PAGES; i++) {
      const q = new URLSearchParams({ ...params, maxResults: String(PAGE), ...(page ? { pageToken: page } : {}) });
      const res = await this.request(`${listUrl(calendar)}?${q}`);
      if (res.status === 410) return null;
      if (!res.ok) throw await refused(res, 'list the events');
      const j = (await res.json()) as GList;
      if (i === 0) head = j;
      items.push(...(j.items ?? []));
      token = j.nextSyncToken ?? token;
      page = j.nextPageToken;
      if (!page) break;
    }
    return { items, token, head };
  }

  async discover(): Promise<Discovery> {
    // One event asked for: proves the token and the API work, and the calendar is the person's.
    await this.json<GList>(`${listUrl(googleCalendarHref(this.o.email))}?maxResults=1`, {}, 'open the calendar');
    return { principal: GOOGLE_API, home: GOOGLE_API, addresses: [this.o.email.toLowerCase()], outbox: null };
  }

  /**
   * The primary calendar, then each added one this account can still see (one gone or no longer shared is left out).
   * With the full `calendar` scope (`listAll`), every calendar in the person's calendar list comes first, the primary one
   * leading; one they can see only as free/busy is left out, since its events cannot be listed.
   */
  async calendars(): Promise<RemoteCalendar[]> {
    const out = this.o.listAll ? await this.calendarList() : [await this.calendar(this.o.email)];
    const have = new Set(out.map((c) => c.href));
    for (const id of this.o.calendarIds ?? []) {
      if (id.toLowerCase() === this.o.email.toLowerCase() || have.has(googleCalendarHref(id))) continue;
      const c = await this.calendar(id).catch((err: unknown) => { if (err instanceof ApiError && err.code === 'not_found') return null; throw err; });
      if (c) out.push(c);
    }
    return out;
  }

  /** The person's calendar list (the full `calendar` scope), every page, the primary calendar first. */
  private async calendarList(): Promise<RemoteCalendar[]> {
    const items: GCalendarListEntry[] = [];
    let page: string | undefined;
    for (let i = 0; i < MAX_PAGES; i++) {
      const q = new URLSearchParams({ maxResults: '250', ...(page ? { pageToken: page } : {}) });
      const j = await this.json<{ items?: GCalendarListEntry[]; nextPageToken?: string }>(`${GOOGLE_API}users/me/calendarList?${q}`, {}, 'list the calendars');
      items.push(...(j.items ?? []));
      page = j.nextPageToken;
      if (!page) break;
    }
    const listed = items.filter((e) => e.accessRole !== 'freeBusyReader' && !e.deleted)
      .sort((a, b) => Number(!!b.primary) - Number(!!a.primary));
    if (!listed.some((e) => e.primary)) return [await this.calendar(this.o.email), ...listed.map((e) => this.fromListEntry(e))];
    return listed.map((e) => this.fromListEntry(e));
  }

  private fromListEntry(e: GCalendarListEntry): RemoteCalendar {
    const id = e.primary ? this.o.email : e.id;
    const role = e.accessRole === 'owner' ? 'owner' : e.accessRole === 'writer' ? 'writer' : 'reader';
    const person = !e.primary && id.includes('@') && !id.endsWith('calendar.google.com');
    return { href: googleCalendarHref(id), name: e.summaryOverride || e.summary || id, color: e.backgroundColor ?? null, timezone: e.timeZone ?? null, role, supportsSync: true, ctag: null, ownerAddress: person ? id.toLowerCase() : null };
  }

  /**
   * One calendar by id, as the events list names it; `not_found` when this account cannot see it. Another person's
   * calendar (an id that is an address) names its owner, who is "me" on it too, as on Google's CalDAV.
   */
  async calendar(id: string): Promise<RemoteCalendar> {
    const href = googleCalendarHref(id);
    const res = await this.request(`${listUrl(href)}?maxResults=1`);
    if (res.status === 404) throw calendarError(404, 'not_found', 'Google has no calendar with that ID that this account can see');
    if (!res.ok) throw await refused(res, 'open the calendar');
    const j = (await res.json()) as GList;
    const role = j.accessRole === 'owner' ? 'owner' : j.accessRole === 'writer' ? 'writer' : 'reader';
    const primary = id.toLowerCase() === this.o.email.toLowerCase();
    const person = !primary && id.includes('@') && !id.endsWith('calendar.google.com');
    return { href, name: j.summary || id, color: null, timezone: j.timeZone ?? null, role, supportsSync: true, ctag: null, ownerAddress: person ? id.toLowerCase() : null };
  }

  /** A full listing (kept for etags() and get()); its token is the next delta's. */
  async state(href: string): Promise<{ token: string | null; ctag: string | null }> {
    const r = await this.list(href, { singleEvents: 'false', showDeleted: 'false' });
    if (!r) throw connectFailed('Google refused to list the calendar (410)');
    this.keep(href, groupEvents(r.items), r.head);
    return { token: r.token, ctag: null };
  }

  private keep(href: string, groups: Map<string, Group>, head: GList): void {
    const reminders = (head.defaultReminders ?? []).map((d) => d.minutes ?? 0);
    const prev = this.listed.get(href);
    this.listed.set(href, { groups, zone: head.timeZone ?? prev?.zone ?? null, reminders: head.defaultReminders ? reminders : prev?.reminders ?? [] });
  }

  async etags(href: string): Promise<{ href: string; etag: string }[]> {
    if (!this.listed.has(href)) await this.state(href);
    return [...this.listed.get(href)!.groups.values()].map((g) => ({ href: objectHref(href, g.uid), etag: groupEtag(g) }));
  }

  /**
   * The events of one iCalUID now, or null. Listed as the full listing lists (showDeleted false: a series' cancelled
   * occurrences still come, a cancelled event does not), so the object's etag is the same either way.
   */
  private async fetchGroup(href: string, uid: string): Promise<Group | null> {
    const r = await this.list(href, { iCalUID: uid, singleEvents: 'false', showDeleted: 'false' });
    if (!r) return null;
    const known = this.listed.get(href);
    if (!known) this.keep(href, new Map(), r.head);
    return groupEvents(r.items).get(uid) ?? null;
  }

  async changes(href: string, token: string): Promise<Changes | null> {
    const r = await this.list(href, { syncToken: token, singleEvents: 'false', showDeleted: 'true' });
    if (!r) return null;
    const uids = new Set<string>();
    for (const e of r.items) {
      // A deleted event that does not say its iCalUID cannot be matched to an object: the full listing finds it.
      if (!e.iCalUID) return null;
      uids.add(e.iCalUID);
    }
    if (uids.size > MAX_DELTA_UIDS) return null;
    const groups = new Map<string, Group>();
    const deleted: string[] = [];
    for (const uid of uids) {
      const g = await this.fetchGroup(href, uid);
      if (g) groups.set(uid, g);
      else deleted.push(objectHref(href, uid));
    }
    const known = this.listed.get(href);
    this.listed.set(href, { groups, zone: r.head.timeZone ?? known?.zone ?? null, reminders: r.head.defaultReminders ? r.head.defaultReminders.map((d) => d.minutes ?? 0) : known?.reminders ?? [] });
    return { changed: [...groups.values()].map((g) => ({ href: objectHref(href, g.uid), etag: groupEtag(g) })), deleted, token: r.token };
  }

  async get(href: string, objects: string[]): Promise<RemoteObject[]> {
    const out: RemoteObject[] = [];
    for (const o of objects) {
      const uid = uidOfHref(o);
      const g = this.listed.get(href)?.groups.get(uid) ?? (await this.fetchGroup(href, uid));
      if (!g) continue;
      const known = this.listed.get(href);
      out.push({ href: objectHref(href, uid), etag: groupEtag(g), data: groupToIcs(g, known?.zone ?? null, known?.reminders ?? []) });
    }
    return out;
  }

  private calendarOf(object: string): string {
    return new URL('./', object).href;
  }

  async put(object: string, data: string, etag: string | null): Promise<{ etag: string | null }> {
    const calendar = this.calendarOf(object);
    let vcal: Component;
    try {
      vcal = ICAL.Component.fromString(data);
    } catch {
      throw calendarError(400, 'bad_request', 'The event could not be read');
    }
    const uid = uidOfHref(object);
    const events = vcal.getAllSubcomponents('vevent').filter((e) => e.getFirstPropertyValue('uid') === uid);
    if (!events.length) throw calendarError(400, 'bad_request', 'The event has no VEVENT for its UID');
    const now = await this.fetchGroup(calendar, uid);
    if (etag === null && now) throw conflict('Google Calendar already has that event');
    if (etag !== null && (!now || groupEtag(now) !== etag)) throw conflict();
    const zone = this.listed.get(calendar)?.zone ?? 'UTC';
    const defaults = this.listed.get(calendar)?.reminders ?? [];
    this.listed.delete(calendar);
    const currentBodies = now ? this.bodiesOf(now, zone, defaults) : null;
    const q = '?sendUpdates=all';
    let masterId = now?.master?.id ?? null;
    const master = events.find((e) => !e.getFirstProperty('recurrence-id'));
    if (master) {
      const body = veventToBody(master, zone);
      if (now?.master) {
        const patch = changedFields(body as unknown as Record<string, unknown>, currentBodies!.master ?? {});
        if (Object.keys(patch).length) await this.write(`${listUrl(calendar)}/${encodeURIComponent(now.master.id)}${q}`, 'PATCH', patch, now.master.etag);
      } else {
        const made = await this.write(`${listUrl(calendar)}${q}`, 'POST', { ...body, iCalUID: uid }, undefined);
        masterId = made.id;
      }
    }
    for (const ev of events.filter((e) => e.getFirstProperty('recurrence-id'))) {
      const body = veventToBody(ev, zone);
      const at = instantOf(body.originalStartTime);
      if (!masterId || at === null) throw calendarError(400, 'bad_request', 'Google Calendar cannot take one occurrence without its series');
      const { originalStartTime: _ignored, ...fields } = body;
      const existing = now?.exceptions.find((x) => instantOf(x.originalStartTime) === at && x.status !== 'cancelled');
      if (existing) {
        const patch = changedFields(fields as unknown as Record<string, unknown>, currentBodies!.exceptions.get(existing.id) ?? {});
        if (Object.keys(patch).length) await this.write(`${listUrl(calendar)}/${encodeURIComponent(existing.id)}${q}`, 'PATCH', patch, existing.etag);
        continue;
      }
      const instance = await this.instanceAt(calendar, masterId, at);
      if (!instance) continue;
      await this.write(`${listUrl(calendar)}/${encodeURIComponent(instance.id)}${q}`, 'PATCH', fields, instance.etag);
    }
    return { etag: null };
  }

  /** A group's events as this driver would write them (through its own iCalendar), to tell what a write changes. */
  private bodiesOf(g: Group, zone: string, defaults: number[]): { master: Record<string, unknown> | null; exceptions: Map<string, Record<string, unknown>> } {
    // The calendar's default reminders, as the object has them (VALARMs): a write that leaves them alone sends none.
    const toBody = (e: GEvent, exdates: string[]) => {
      const lines = ['BEGIN:VCALENDAR', ...vevent(e, g.uid, g.master?.start?.timeZone ?? zone, defaults, exdates), 'END:VCALENDAR'];
      const ev = ICAL.Component.fromString(lines.join('\r\n')).getFirstSubcomponent('vevent')!;
      const { originalStartTime: _o, ...b } = veventToBody(ev, zone);
      return b as unknown as Record<string, unknown>;
    };
    const ics = g.master ? ICAL.Component.fromString(groupToIcs({ ...g, exceptions: g.exceptions.filter((x) => x.status === 'cancelled') }, zone)) : null;
    const exdates = ics ? ics.getFirstSubcomponent('vevent')!.getAllProperties('exdate').map((p) => p.toICALString()) : [];
    return {
      master: g.master ? toBody({ ...g.master, recurrence: (g.master.recurrence ?? []).filter((r) => !/^EXDATE/i.test(r)) }, exdates) : null,
      exceptions: new Map(g.exceptions.filter((x) => x.status !== 'cancelled').map((x) => [x.id, toBody(x, [])])),
    };
  }

  /** The occurrence of a series that starts at `at`. */
  private async instanceAt(calendar: string, masterId: string, at: number): Promise<GEvent | null> {
    const q = new URLSearchParams({ timeMin: new Date(at - 1000).toISOString(), timeMax: new Date(at + 86_400_000 * 2).toISOString(), showDeleted: 'true', maxResults: '50' });
    const j = await this.json<GList>(`${listUrl(calendar)}/${encodeURIComponent(masterId)}/instances?${q}`, {}, 'find the occurrence');
    return (j.items ?? []).find((x) => instantOf(x.originalStartTime) === at) ?? null;
  }

  private async write(url: string, method: string, body: unknown, etag: string | undefined): Promise<GEvent> {
    const res = await this.request(url, { method, headers: { 'content-type': 'application/json', ...(etag ? { 'if-match': etag } : {}) }, body: JSON.stringify(body) });
    if (res.status === 412) throw conflict();
    if (!res.ok) throw await refused(res, 'save the event');
    return (await res.json()) as GEvent;
  }

  async delete(object: string, etag: string | null): Promise<void> {
    const calendar = this.calendarOf(object);
    const g = await this.fetchGroup(calendar, uidOfHref(object));
    if (!g) return;
    if (etag !== null && groupEtag(g) !== etag) throw conflict();
    this.listed.delete(calendar);
    for (const e of g.master ? [g.master] : g.exceptions.filter((x) => x.status !== 'cancelled')) {
      const res = await this.request(`${listUrl(calendar)}/${encodeURIComponent(e.id)}?sendUpdates=all`, { method: 'DELETE' });
      if (res.status === 412) throw conflict();
      if (!res.ok && res.status !== 404 && res.status !== 410) throw await refused(res, 'delete the event');
    }
  }

  async freebusy(): Promise<Map<string, Interval[]> | null> {
    return null;
  }
}

/** Google's refusal as an error the client can say: the reason from its JSON, never the request's contents. */
async function refused(res: Response, what: string): Promise<ApiError> {
  const body = await res.text().catch(() => '');
  let reason = '';
  try {
    const j = JSON.parse(body) as { error?: { errors?: { reason?: string }[]; message?: string } };
    reason = j.error?.errors?.[0]?.reason ?? '';
  } catch { /* not JSON */ }
  console.warn(`[calendar] google refused ${res.status}${reason ? ` (${reason})` : ''}: ${body.replace(/\s+/g, ' ').trim().slice(0, 300) || '(no body)'}`);
  if (res.status === 403 && reason === 'accessNotConfigured') return connectFailed('Google refused the calendar request: the Google Calendar API must be enabled for the Google Cloud project that owns the OAuth client');
  if (res.status === 403 && /rateLimit|quota/i.test(reason)) return connectFailed('Google Calendar is busy; FreeFlow will try again');
  if (res.status === 403 && /insufficient|scope/i.test(reason + body)) return authFailed('Google did not give FreeFlow access to the calendar; reconnect it');
  if (res.status === 403) return calendarError(400, 'bad_request', 'Google Calendar does not allow that change (the event may not be yours to change)');
  if (res.status === 404) return calendarError(404, 'not_found', 'The event is no longer in Google Calendar');
  if (res.status === 409) return calendarError(409, 'conflict', 'Google Calendar already has that event');
  if (res.status === 400) return calendarError(502, 'refused', `Google Calendar refused to ${what} (400${reason ? `: ${reason}` : ''})`);
  return calendarError(502, 'server_error', `Google Calendar refused to ${what} (${res.status})`);
}
