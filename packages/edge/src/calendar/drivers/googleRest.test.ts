import { describe, expect, it } from 'vitest';
import { ApiError } from '../../errors';
import { deleteFromEvent, editEvent, newEvent, parseObject, respondTo, type WriteContext } from '../ical';
import { GoogleRest, googleCalendarHref, googleCalendarIdOf, groupEvents, groupToIcs, objectHref, type GEvent } from './googleRest';

const ME = 'ann@gmail.com';
const CAL = googleCalendarHref(ME);
const codeOf = (p: Promise<unknown>) => p.then(() => 'none', (e) => (e instanceof ApiError ? e.code : String(e)));

/**
 * A fake Calendar API v3 for one calendar: events by id, an etag per write, a change log for sync tokens, the
 * instances of a series (one per asked start), If-Match. Records every request.
 */
function fakeGoogle(initial: GEvent[] = []) {
  let seq = 0;
  const events = new Map<string, GEvent & { changedAt: number }>();
  const put = (e: GEvent) => { seq++; events.set(e.id, { ...e, etag: `"e${seq}"`, changedAt: seq }); return events.get(e.id)!; };
  for (const e of initial) put(e);
  const seen: { method: string; path: string; query: URLSearchParams; body: Record<string, unknown> | null; ifMatch: string | null }[] = [];
  const pending = new Map<string, GEvent>();
  let expiredTokens = false;
  let status: number | null = null;
  const json = (j: unknown, s = 200) => new Response(JSON.stringify(j), { status: s, headers: { 'content-type': 'application/json' } });
  const strip = ({ changedAt: _c, ...e }: GEvent & { changedAt?: number }) => e;
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const method = init?.method ?? 'GET';
    const headers = new Headers(init?.headers);
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : null;
    seen.push({ method, path: url.pathname, query: url.searchParams, body, ifMatch: headers.get('if-match') });
    if (headers.get('authorization') === 'Bearer stale') return json({ error: { code: 401 } }, 401);
    if (status) return json({ error: { errors: [{ reason: 'accessNotConfigured' }] } }, status);
    const base = `/calendar/v3/calendars/${encodeURIComponent(ME)}/events`;
    const p = url.pathname;
    const q = url.searchParams;
    if (p === base && method === 'GET') {
      const token = q.get('syncToken');
      if (token && expiredTokens) return json({ error: { code: 410 } }, 410);
      const since = token ? Number(token.slice(1)) : -1;
      let items = [...events.values()].filter((e) => e.changedAt > since);
      if (q.get('iCalUID')) items = items.filter((e) => e.iCalUID === q.get('iCalUID'));
      if (!token && q.get('showDeleted') !== 'true') items = items.filter((e) => e.status !== 'cancelled' || e.recurringEventId);
      if (q.get('maxResults') === '1') items = items.slice(0, 1);
      return json({ summary: ME, timeZone: 'America/Los_Angeles', accessRole: 'owner', defaultReminders: [{ method: 'popup', minutes: 10 }], items: items.map(strip), nextSyncToken: `t${seq}` });
    }
    if (p === base && method === 'POST') {
      const id = `new${seq}`;
      return json(strip(put({ ...(body as object), id, iCalUID: String(body?.iCalUID ?? `${id}@google.com`), organizer: { email: ME, self: true }, status: 'confirmed', sequence: 0 } as GEvent)));
    }
    const inst = new RegExp(`^${base}/([^/]+)/instances$`).exec(p);
    if (inst) {
      const master = events.get(decodeURIComponent(inst[1]))!;
      const at = new Date(Date.parse(q.get('timeMin')!) + 1000).toISOString();
      const id = `${master.id}_${at.replace(/[-:]/g, '').replace(/\.\d+/, '')}`;
      const instance: GEvent = { id, iCalUID: master.iCalUID, recurringEventId: master.id, etag: '"inst"', status: 'confirmed', originalStartTime: { dateTime: at, timeZone: master.start?.timeZone }, start: { dateTime: at, timeZone: master.start?.timeZone }, end: { dateTime: new Date(Date.parse(at) + 3_600_000).toISOString(), timeZone: master.start?.timeZone } };
      pending.set(id, instance);
      return json({ items: [instance] });
    }
    const one = new RegExp(`^${base}/([^/]+)$`).exec(p);
    if (one) {
      const id = decodeURIComponent(one[1]);
      const have = events.get(id) ?? pending.get(id);
      if (!have) return json({ error: { code: 404 } }, 404);
      const ifMatch = headers.get('if-match');
      if (ifMatch && ifMatch !== have.etag) return json({ error: { code: 412 } }, 412);
      if (method === 'PATCH') return json(strip(put({ ...have, ...(body as object) } as GEvent)));
      if (method === 'DELETE') { put({ ...have, status: 'cancelled' }); return new Response(null, { status: 204 }); }
    }
    return json({ error: { code: 404 } }, 404);
  }) as typeof fetch;
  return {
    fetchFn, seen, events,
    change(id: string, fields: Partial<GEvent>) { put({ ...events.get(id)!, ...fields }); },
    expireTokens() { expiredTokens = true; },
    fail(s: number) { status = s; },
  };
}

const credential = (token = 'at') => {
  let current = token, refreshed = 0;
  return { c: { kind: 'bearer' as const, token: async () => current, refresh: async () => { refreshed++; current = 'fresh'; return current; } }, refreshed: () => refreshed };
};
const driver = (g: ReturnType<typeof fakeGoogle>, token = 'at') => {
  const cred = credential(token);
  return { d: new GoogleRest({ email: ME, credential: cred.c, fetch: g.fetchFn }), refreshed: cred.refreshed };
};

const SERIES: GEvent = {
  id: 'ser1', iCalUID: 'ser1@google.com', status: 'confirmed', summary: 'Standup, daily', description: 'Line 1\nLine 2; more',
  start: { dateTime: '2026-11-02T09:00:00-08:00', timeZone: 'America/Los_Angeles' }, end: { dateTime: '2026-11-02T09:30:00-08:00', timeZone: 'America/Los_Angeles' },
  recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=MO'], organizer: { email: 'bob@example.com', displayName: 'Bob' },
  attendees: [{ email: 'bob@example.com', organizer: true, responseStatus: 'accepted' }, { email: ME, self: true, responseStatus: 'needsAction' }],
  hangoutLink: 'https://meet.google.com/abc-defg-hij', reminders: { useDefault: true }, updated: '2026-11-01T10:00:00Z',
};
const MOVED: GEvent = {
  id: 'ser1_20261109T170000Z', iCalUID: 'ser1@google.com', recurringEventId: 'ser1', status: 'confirmed', summary: 'Standup (late)',
  originalStartTime: { dateTime: '2026-11-09T09:00:00-08:00', timeZone: 'America/Los_Angeles' },
  start: { dateTime: '2026-11-09T10:00:00-08:00', timeZone: 'America/Los_Angeles' }, end: { dateTime: '2026-11-09T10:30:00-08:00', timeZone: 'America/Los_Angeles' },
};
const SKIPPED: GEvent = { id: 'ser1_20261116T170000Z', iCalUID: 'ser1@google.com', recurringEventId: 'ser1', status: 'cancelled', originalStartTime: { dateTime: '2026-11-16T09:00:00-08:00', timeZone: 'America/Los_Angeles' } };
const LUNCH: GEvent = { id: 'lunch1', iCalUID: 'lunch1@google.com', status: 'confirmed', summary: 'Lunch', start: { dateTime: '2026-11-05T20:00:00Z' }, end: { dateTime: '2026-11-05T21:00:00Z' }, reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 30 }] }, organizer: { email: ME, self: true } };
const HOLIDAY: GEvent = { id: 'hol1', iCalUID: 'hol1@google.com', status: 'confirmed', summary: 'Off', start: { date: '2026-11-26' }, end: { date: '2026-11-28' }, transparency: 'transparent', organizer: { email: ME, self: true } };

const me = new Set([ME]);
const ctx: WriteContext = { me: [ME], organizer: ME, displayName: 'Ann', zone: 'America/Los_Angeles', now: Date.parse('2026-11-01T00:00:00Z') };

describe('Google events as iCalendar', () => {
  it('keeps a series in its zone, with its moved occurrence, its skipped one as an EXDATE, and the default reminders', () => {
    const g = groupEvents([SERIES, MOVED, SKIPPED]).get('ser1@google.com')!;
    const rows = parseObject(groupToIcs(g, 'America/Los_Angeles', [10]), { me, zone: 'America/Los_Angeles' });
    const master = rows.find((r) => !r.rid)!;
    expect(master.startUtc).toBe(Date.parse('2026-11-02T17:00:00Z'));
    expect(master.rules?.form).toMatchObject({ kind: 'zone', iana: 'America/Los_Angeles' });
    expect(master.rules?.rrules).toEqual(['FREQ=WEEKLY;BYDAY=MO']);
    expect(master.rules?.exdates).toEqual([Date.parse('2026-11-16T17:00:00Z')]);
    expect(master.data).toMatchObject({ summary: 'Standup, daily', description: 'Line 1\nLine 2; more', myResponse: 'needs-action', reminders: [10], conference: { url: 'https://meet.google.com/abc-defg-hij', label: 'Google Meet' } });
    expect(master.data.organizer).toMatchObject({ email: 'bob@example.com', name: 'Bob' });
    const moved = rows.find((r) => r.rid)!;
    expect(moved.rid).toBe(Date.parse('2026-11-09T17:00:00Z'));
    expect(moved.startUtc).toBe(Date.parse('2026-11-09T18:00:00Z'));
    expect(moved.data.summary).toBe('Standup (late)');
  });

  it('reads an all-day event as dates, free time as transparent, and a cancelled event as not there', () => {
    const [row] = parseObject(groupToIcs(groupEvents([HOLIDAY]).get('hol1@google.com')!, 'UTC'), { me, zone: 'UTC' });
    expect(row).toMatchObject({ startUtc: Date.parse('2026-11-26T00:00:00Z'), endUtc: Date.parse('2026-11-28T00:00:00Z'), data: { allDay: true, transparent: true } });
    expect(groupEvents([{ ...LUNCH, status: 'cancelled' }]).size).toBe(0);
  });
});

describe('the Google REST driver, against a fake API', () => {
  it('finds the person\'s primary calendar, with its name, zone and role', async () => {
    const g = fakeGoogle([LUNCH]);
    const { d } = driver(g);
    expect(await d.discover()).toMatchObject({ addresses: [ME], outbox: null });
    expect(await d.calendars()).toEqual([{ href: CAL, name: ME, color: null, timezone: 'America/Los_Angeles', role: 'owner', supportsSync: true, ctag: null, ownerAddress: null }]);
    expect(await d.freebusy()).toBeNull();
  });

  it('lists every series once, by its iCalUID, and gets them from that listing', async () => {
    const g = fakeGoogle([SERIES, MOVED, SKIPPED, LUNCH]);
    const { d } = driver(g);
    const state = await d.state(CAL);
    expect(state.token).toBe('t4');
    const etags = await d.etags(CAL);
    expect(etags.map((e) => e.href).sort()).toEqual([objectHref(CAL, 'lunch1@google.com'), objectHref(CAL, 'ser1@google.com')]);
    expect(etags.find((e) => e.href.includes('lunch1'))!.etag).toBe(g.events.get('lunch1')!.etag);
    const before = g.seen.length;
    const objects = await d.get(CAL, etags.map((e) => e.href));
    expect(g.seen.length).toBe(before);
    const lunch = objects.find((o) => o.href.includes('lunch1'))!;
    expect(parseObject(lunch.data, { me, zone: 'UTC' })[0].data.reminders).toEqual([30]);
    // The object's href is the one the Calendar object makes for a new event's UID.
    expect(lunch.href).toBe(`${CAL}lunch1%40google.com.ics`);
  });

  it('follows a delta: a changed series fetched whole, a deleted one gone, an expired token a full listing', async () => {
    const g = fakeGoogle([SERIES, LUNCH]);
    const { d } = driver(g);
    const { token } = await d.state(CAL);
    const old = Object.fromEntries((await d.etags(CAL)).map((e) => [e.href, e.etag]));
    g.change('ser1', { summary: 'Standup, renamed' });
    g.change('lunch1', { status: 'cancelled' });
    const delta = (await d.changes(CAL, token!))!;
    expect(delta.deleted).toEqual([objectHref(CAL, 'lunch1@google.com')]);
    expect(delta.changed).toHaveLength(1);
    expect(delta.changed[0].etag).not.toBe(old[objectHref(CAL, 'ser1@google.com')]);
    const [obj] = await d.get(CAL, [delta.changed[0].href]);
    expect(obj.data).toContain('SUMMARY:Standup\\, renamed');
    expect(delta.token).toBe('t4');
    g.expireTokens();
    expect(await d.changes(CAL, 't4')).toBeNull();
  });

  it('creates an event with its UID and lets Google send the invitations', async () => {
    const g = fakeGoogle();
    const { d } = driver(g);
    const raw = newEvent('flow-1@freeflow.im', { summary: 'Plan', start: '2026-12-03T10:00:00', end: '2026-12-03T11:00:00', timezone: 'America/Los_Angeles', attendees: [{ email: 'cy@example.com' }], reminders: [{ minutes: 15 }] }, ctx);
    const href = objectHref(CAL, 'flow-1@freeflow.im');
    expect(await d.put(href, raw, null)).toEqual({ etag: null });
    const post = g.seen.find((s) => s.method === 'POST')!;
    expect(post.query.get('sendUpdates')).toBe('all');
    expect(post.body).toMatchObject({ iCalUID: 'flow-1@freeflow.im', summary: 'Plan', start: { dateTime: '2026-12-03T10:00:00', timeZone: 'America/Los_Angeles' }, reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 15 }] } });
    expect((post.body!.attendees as { email: string }[]).map((a) => a.email)).toContain('cy@example.com');
    const [stored] = await d.get(CAL, [href]);
    expect(parseObject(stored.data, { me, zone: 'America/Los_Angeles' })[0].startUtc).toBe(Date.parse('2026-12-03T18:00:00Z'));
    // The same UID again is a conflict, not a second event.
    expect(await codeOf(d.put(href, raw, null))).toBe('conflict');
  });

  it('answers an invitation by changing only the attendees, against the etag it read', async () => {
    const g = fakeGoogle([SERIES]);
    const { d } = driver(g);
    await d.state(CAL);
    const href = objectHref(CAL, 'ser1@google.com');
    const [obj] = await d.get(CAL, [href]);
    const answered = respondTo(obj.data, 'ser1@google.com', 0, 'accepted', undefined, { ...ctx, organizer: null });
    await d.put(href, answered, obj.etag);
    const patch = g.seen.find((s) => s.method === 'PATCH')!;
    expect(patch.path).toBe(`/calendar/v3/calendars/${encodeURIComponent(ME)}/events/ser1`);
    expect(patch.ifMatch).toBe(obj.etag);
    expect(Object.keys(patch.body!)).toEqual(['attendees']);
    expect((patch.body!.attendees as { email: string; responseStatus: string }[]).find((a) => a.email === ME)!.responseStatus).toBe('accepted');
    // The object changed since: the old etag is a conflict.
    expect(await codeOf(d.put(href, answered, obj.etag))).toBe('conflict');
  });

  it('moves one occurrence by patching that instance, and skips one with an EXDATE on the series', async () => {
    const g = fakeGoogle([{ ...SERIES, organizer: { email: ME, self: true }, attendees: [] }]);
    const { d } = driver(g);
    await d.state(CAL);
    const href = objectHref(CAL, 'ser1@google.com');
    let [obj] = await d.get(CAL, [href]);
    const rid = Date.parse('2026-11-23T17:00:00Z');
    const { raw } = editEvent(obj.data, 'ser1@google.com', rid, 'this', { summary: 'Standup, once' }, ctx, () => 'x');
    await d.put(href, raw, obj.etag);
    const instancePatch = g.seen.filter((s) => s.method === 'PATCH').at(-1)!;
    expect(instancePatch.path).toContain('/events/ser1_20261123T170000Z');
    expect(instancePatch.body).toMatchObject({ summary: 'Standup, once' });
    [obj] = await d.get(CAL, [href]);
    const skipped = deleteFromEvent(obj.data, 'ser1@google.com', Date.parse('2026-11-30T17:00:00Z'), 'this', ctx)!;
    await d.put(href, skipped, obj.etag);
    const seriesPatch = g.seen.filter((s) => s.method === 'PATCH').at(-1)!;
    expect(seriesPatch.path).toMatch(/\/events\/ser1$/);
    expect(seriesPatch.body!.recurrence).toEqual(expect.arrayContaining([expect.stringMatching(/^EXDATE.*20261130T090000/)]));
  });

  it('deletes a series with its invitations sent, and a gone one quietly', async () => {
    const g = fakeGoogle([LUNCH]);
    const { d } = driver(g);
    await d.state(CAL);
    const href = objectHref(CAL, 'lunch1@google.com');
    const [obj] = await d.get(CAL, [href]);
    await d.delete(href, obj.etag);
    const del = g.seen.find((s) => s.method === 'DELETE')!;
    expect(del.path).toMatch(/\/events\/lunch1$/);
    expect(del.query.get('sendUpdates')).toBe('all');
    await d.delete(href, obj.etag);
    expect(g.seen.filter((s) => s.method === 'DELETE')).toHaveLength(1);
  });

  it('refreshes a refused token once, and says what a 403 from an unconfigured project means', async () => {
    const g = fakeGoogle([LUNCH]);
    const { d, refreshed } = driver(g, 'stale');
    await d.discover();
    expect(refreshed()).toBe(1);
    g.fail(403);
    const err = await d.discover().catch((e: ApiError) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).message).toContain('Google Calendar API must be enabled');
  });
});

describe('Google calendars added by ID', () => {
  it('reads an ID from what a person pastes: the ID, an embed link, an add link, an iCal address', () => {
    const id = 'abc123@group.calendar.google.com';
    expect(googleCalendarIdOf(`  ${id} `)).toBe(id);
    expect(googleCalendarIdOf(`https://calendar.google.com/calendar/embed?src=${encodeURIComponent(id)}&ctz=America%2FLos_Angeles`)).toBe(id);
    expect(googleCalendarIdOf(`https://calendar.google.com/calendar/u/0?cid=${Buffer.from(id).toString('base64').replace(/=+$/, '')}`)).toBe(id);
    expect(googleCalendarIdOf(`https://calendar.google.com/calendar/ical/${encodeURIComponent(id)}/public/basic.ics`)).toBe(id);
    expect(googleCalendarIdOf('en.usa#holiday@group.v.calendar.google.com')).toBe('en.usa#holiday@group.v.calendar.google.com');
    for (const bad of ['', 'just words', 'https://example.com/', 'a b@c.d']) expect(googleCalendarIdOf(bad)).toBeNull();
  });

  it('lists the main calendar and each added one Google still shows, naming a shared person\'s calendar\'s owner', async () => {
    const seen: string[] = [];
    const calendars: Record<string, { summary: string; accessRole: string }> = {
      [ME]: { summary: ME, accessRole: 'owner' },
      'ben@example.com': { summary: 'Ben', accessRole: 'writer' },
      'en.usa#holiday@group.v.calendar.google.com': { summary: 'Holidays in United States', accessRole: 'reader' },
    };
    const fetchFn = (async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      seen.push(url.pathname);
      const id = decodeURIComponent(/\/calendars\/([^/]+)\/events$/.exec(url.pathname)?.[1] ?? '');
      const c = calendars[id];
      return c ? new Response(JSON.stringify({ ...c, timeZone: 'America/Los_Angeles', items: [] }), { status: 200 }) : new Response('{}', { status: 404 });
    }) as typeof fetch;
    const d = new GoogleRest({ email: ME, calendarIds: ['ben@example.com', 'en.usa#holiday@group.v.calendar.google.com', 'gone@group.calendar.google.com'], credential: credential().c, fetch: fetchFn });
    const list = await d.calendars();
    expect(list.map((c) => [c.name, c.role, c.ownerAddress])).toEqual([[ME, 'owner', null], ['Ben', 'writer', 'ben@example.com'], ['Holidays in United States', 'reader', null]]);
    expect(list[2].href).toBe(googleCalendarHref('en.usa#holiday@group.v.calendar.google.com'));
    expect(list[2].href).toContain('en.usa%23holiday%40group.v.calendar.google.com');
    expect(await codeOf(d.calendar('gone@group.calendar.google.com'))).toBe('not_found');
  });

  it('with the full calendar scope, lists the calendar list (primary first, free/busy-only left out) and still the added ones', async () => {
    const seen: string[] = [];
    const pages = [
      { items: [
        { id: 'team@group.calendar.google.com', summary: 'Team', summaryOverride: 'My team', accessRole: 'writer', backgroundColor: '#33b679', timeZone: 'America/New_York' },
        { id: ME, summary: ME, accessRole: 'owner', primary: true, timeZone: 'America/Los_Angeles' },
      ], nextPageToken: 'p2' },
      { items: [
        { id: 'ben@example.com', summary: 'Ben', accessRole: 'freeBusyReader' },
        { id: 'en.usa#holiday@group.v.calendar.google.com', summary: 'Holidays in United States', accessRole: 'reader' },
      ] },
    ];
    const fetchFn = (async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      seen.push(url.pathname + (url.searchParams.get('pageToken') ? `?${url.searchParams.get('pageToken')}` : ''));
      if (url.pathname.endsWith('/users/me/calendarList')) return new Response(JSON.stringify(pages[url.searchParams.get('pageToken') ? 1 : 0]), { status: 200 });
      const id = decodeURIComponent(/\/calendars\/([^/]+)\/events$/.exec(url.pathname)?.[1] ?? '');
      return id === 'extra@group.calendar.google.com' ? new Response(JSON.stringify({ summary: 'Extra', accessRole: 'reader', items: [] }), { status: 200 }) : new Response('{}', { status: 404 });
    }) as typeof fetch;
    const d = new GoogleRest({ email: ME, listAll: true, calendarIds: ['team@group.calendar.google.com', 'extra@group.calendar.google.com'], credential: credential().c, fetch: fetchFn });
    const list = await d.calendars();
    expect(list.map((c) => [c.name, c.role, c.color])).toEqual([[ME, 'owner', null], ['My team', 'writer', '#33b679'], ['Holidays in United States', 'reader', null], ['Extra', 'reader', null]]);
    expect(list[0].href).toBe(googleCalendarHref(ME));
    expect(list[1].timezone).toBe('America/New_York');
    // Two pages of the list; the team calendar, already listed, is not opened again; the extra one is.
    expect(seen.filter((p) => p.includes('calendarList'))).toHaveLength(2);
    expect(seen.filter((p) => p.includes('/events'))).toEqual([`/calendar/v3/calendars/${encodeURIComponent('extra@group.calendar.google.com')}/events`]);
  });
});
