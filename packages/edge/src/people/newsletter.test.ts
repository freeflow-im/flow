// People newsletters (docs/specs/people.md §13): the opt-out flag, sending a list in batches through the mail service
// (stood in for by a fetch stub), hard bounces, a "not now" from the service, and the unsubscribe link and pages.
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CallerContext } from '../org/routes/compat';
import { newsletterRoutes } from '../routes/newsletter';
import { signUnsubscribe, verifyUnsubscribe } from './newsletter';
import { People, type ListDTO, type PersonDTO } from './object';
import type { NewsletterDTO } from './newsletter';

const toBinding = (v: unknown): SQLInputValue => (v instanceof ArrayBuffer ? new Uint8Array(v) : (v as SQLInputValue));

function storage() {
  const db = new DatabaseSync(':memory:');
  const exec = (query: string, ...bindings: unknown[]) => {
    const statement = db.prepare(query);
    const values = bindings.map(toBinding);
    const rows = statement.columns().length ? (statement.all(...values) as Record<string, unknown>[]) : (statement.run(...values), []);
    return { toArray: () => rows, one: () => rows[0] };
  };
  const alarms: number[] = [];
  return { sql: { exec }, transactionSync: <T>(fn: () => T): T => fn(), setAlarm: async (t: number) => { alarms.push(t); }, alarms };
}

const account = (id: string, role: string) => ({ id: `acct-${id}`, principalId: `u-${id}`, organizationId: 'org-1', displayName: id === 'ann' ? 'Ann Lee' : 'Bob', address: `${id}@acme.freeflow.im`, role, kind: 'native', state: 'active', createdAt: '' });
const callerOf = (id: string, role: string) => ({ user: { id: `u-${id}`, email: `${id}@acme.com` }, token: 't', authKind: 'session', ip: '', organizationId: 'org-1', account: account(id, role) }) as unknown as CallerContext;
const ADMIN = callerOf('ann', 'admin'), MEMBER = callerOf('bob', 'member');

/** What the mail service was asked to send, and how it answers: delivered, a hard bounce for some, or 429. */
function mailbox(opts: { bounce?: string[]; refuse?: boolean } = {}) {
  const sent: Record<string, any>[] = [];
  vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init!.body));
    if (opts.refuse) return Response.json({ success: false, errors: [{ code: 1, message: 'Daily sending quota reached' }] }, { status: 429 });
    sent.push(body);
    const bounced = opts.bounce?.includes(body.to);
    return Response.json({ success: true, result: { delivered: bounced ? [] : [body.to], queued: [], permanent_bounces: bounced ? [body.to] : [] } });
  });
  return sent;
}
afterEach(() => vi.unstubAllGlobals());

function world() {
  const st = storage();
  const env = { EMAIL_API_TOKEN: 'tok', CLOUDFLARE_ACCOUNT_ID: 'acc', EMAIL_FROM: 'noreply@freeflow.test' };
  const people = new People({ storage: st } as unknown as DurableObjectState, env as never);
  const call = async <T = Record<string, any>>(who: CallerContext, method: string, path: string, body?: unknown): Promise<{ s: number; j: T }> => {
    const res = await people.handle(new Request(`https://app.example${path}`, { method, ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) }), who);
    return { s: res.status, j: (await res.json()) as T };
  };
  /** A list with three people on it, Cy opted out. */
  const seed = async () => {
    const list = (await call<{ list: ListDTO }>(ADMIN, 'POST', '/v1/people/lists', { name: 'Customers' })).j.list;
    const added = (await call<{ added: PersonDTO[] }>(ADMIN, 'POST', '/v1/people', {
      people: [{ email: 'ann@cust.com', name: 'Ann' }, { email: 'bob@cust.com', name: 'Bob' }, { email: 'cy@cust.com', name: 'Cy', optedOut: true }], listId: list.id,
    })).j.added;
    return { list, ids: Object.fromEntries(added.map((p) => [p.name, p.id])) as Record<string, string> };
  };
  return { people, call, seed, st };
}

describe('opting out', () => {
  it('is off by default; any member turns it on, only an admin turns it off', async () => {
    const { call } = world();
    const p = (await call<{ person: PersonDTO }>(MEMBER, 'POST', '/v1/people', { email: 'a@cust.com' })).j.person;
    expect(p.optedOut).toBe(false);
    const on = (await call<{ person: PersonDTO }>(MEMBER, 'PATCH', `/v1/people/${p.id}`, { optedOut: true })).j.person;
    expect(on).toMatchObject({ optedOut: true, optedOutHow: 'manual' });
    expect((await call(MEMBER, 'PATCH', `/v1/people/${p.id}`, { optedOut: false })).s).toBe(403);
    expect((await call<{ person: PersonDTO }>(ADMIN, 'PATCH', `/v1/people/${p.id}`, { optedOut: false })).j.person.optedOut).toBe(false);
  });

  it('is never turned off by adding or importing the person again', async () => {
    const { call } = world();
    const p = (await call<{ person: PersonDTO }>(MEMBER, 'POST', '/v1/people', { email: 'a@cust.com', optedOut: true })).j.person;
    await call(MEMBER, 'POST', '/v1/people', { email: 'a@cust.com', optedOut: false, name: 'A' });
    await call(MEMBER, 'POST', '/v1/people/import', { csv: 'email,unsubscribed\na@cust.com,no\nb@cust.com,yes\n' });
    const all = (await call<{ people: PersonDTO[] }>(MEMBER, 'GET', '/v1/people?sort=email')).j.people;
    expect(all.map((x) => [x.email, x.optedOut, x.optedOutHow])).toEqual([['a@cust.com', true, 'manual'], ['b@cust.com', true, 'import']]);
    expect(p.optedOutHow).toBe('manual');
  });
});

describe('sending a newsletter', () => {
  it('is for owners and admins, and previews the email and who it reaches', async () => {
    const { call, seed } = world();
    const { list } = await seed();
    expect((await call(MEMBER, 'POST', '/v1/people/newsletters', { listId: list.id, subject: 'Hi', markdown: 'Hello' })).s).toBe(403);
    const pre = await call<{ html: string; recipients: number; optedOut: number }>(ADMIN, 'POST', '/v1/people/newsletters/preview', { markdown: '# News', listId: list.id });
    expect(pre.j).toMatchObject({ recipients: 2, optedOut: 1 });
    expect(pre.j.html).toContain('You are getting this email from Ann Lee because you are on their Customers list.');
  });

  it('sends in batches to everyone who has not opted out, with their own unsubscribe link and the one-click headers', async () => {
    const sent = mailbox();
    const { people, call, seed, st } = world();
    const { list, ids } = await seed();
    const r = await call<{ newsletter: NewsletterDTO }>(ADMIN, 'POST', '/v1/people/newsletters', { listId: list.id, subject: 'November news', markdown: 'Hello **friends**', fromName: 'Acme' });
    expect(r.s).toBe(202);
    expect(r.j.newsletter).toMatchObject({ status: 'sending', total: 3, skipped: 1, pending: 2, fromName: 'Acme', listName: 'Customers' });
    expect(st.alarms).toHaveLength(1);
    await people.alarm();
    expect(sent.map((m) => m.to).sort()).toEqual(['ann@cust.com', 'bob@cust.com']);
    const ann = sent.find((m) => m.to === 'ann@cust.com')!;
    expect(ann).toMatchObject({ subject: 'November news', from: { address: 'noreply@freeflow.test', name: 'Acme' }, reply_to: 'ann@acme.freeflow.im' });
    expect(ann.html).toContain('<strong>friends</strong>');
    const link = /<(https:\/\/app\.example\/v1\/unsubscribe\/org-1\/(p_[0-9a-f]{12})\/([A-Za-z0-9_-]+))>/.exec(ann.headers['List-Unsubscribe'])!;
    expect(link[2]).toBe(ids.Ann);
    expect(ann.headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    expect(ann.html).toContain(`href="${link[1]}"`);
    expect(ann.text).toContain(`Unsubscribe: ${link[1]}`);
    const done = (await call<{ newsletter: NewsletterDTO }>(MEMBER, 'GET', `/v1/people/newsletters/${r.j.newsletter.id}`)).j.newsletter;
    expect(done).toMatchObject({ status: 'sent', sent: 2, failed: 0, skipped: 1, pending: 0, markdown: 'Hello **friends**' });
    expect((await call<{ newsletters: NewsletterDTO[] }>(MEMBER, 'GET', `/v1/people/newsletters?list=${list.id}`)).j.newsletters).toHaveLength(1);
    expect((await call(ADMIN, 'POST', '/v1/people/newsletters', { listId: list.id, subject: 'Again', markdown: 'x' })).s).toBe(429);
  });

  it('skips someone who opted out after the send began, and opts out an address that bounced', async () => {
    mailbox({ bounce: ['bob@cust.com'] });
    const { people, call, seed } = world();
    const { list, ids } = await seed();
    const n = (await call<{ newsletter: NewsletterDTO }>(ADMIN, 'POST', '/v1/people/newsletters', { listId: list.id, subject: 'S', markdown: 'B' })).j.newsletter;
    await call(MEMBER, 'PATCH', `/v1/people/${ids.Ann}`, { optedOut: true });
    await people.alarm();
    expect((await call<{ newsletter: NewsletterDTO }>(ADMIN, 'GET', `/v1/people/newsletters/${n.id}`)).j.newsletter).toMatchObject({ status: 'sent', sent: 0, failed: 1, skipped: 2 });
    expect((await call<{ person: PersonDTO }>(ADMIN, 'GET', `/v1/people/${ids.Bob}`)).j.person).toMatchObject({ optedOut: true, optedOutHow: 'bounce' });
  });

  it('waits and tries again later when the mail service says not now, and can be cancelled', async () => {
    mailbox({ refuse: true });
    const { people, call, seed, st } = world();
    const { list } = await seed();
    const n = (await call<{ newsletter: NewsletterDTO }>(ADMIN, 'POST', '/v1/people/newsletters', { listId: list.id, subject: 'S', markdown: 'B' })).j.newsletter;
    const before = Date.now();
    expect(await people.sendBatch()).toEqual({ sent: 0, later: true });
    expect(st.alarms.at(-1)! - before).toBeGreaterThanOrEqual(14 * 60_000);
    const waiting = (await call<{ newsletter: NewsletterDTO }>(ADMIN, 'GET', `/v1/people/newsletters/${n.id}`)).j.newsletter;
    expect(waiting).toMatchObject({ status: 'sending', pending: 2 });
    expect(waiting.error).toMatch(/^Waiting: .*Daily sending quota/);
    const cancelled = (await call<{ newsletter: NewsletterDTO }>(ADMIN, 'POST', `/v1/people/newsletters/${n.id}/cancel`)).j.newsletter;
    expect(cancelled).toMatchObject({ status: 'cancelled', pending: 0, skipped: 3 });
  });

  it('sends a test to the sender alone, marked as a test', async () => {
    const sent = mailbox();
    const { call } = world();
    const r = await call(ADMIN, 'POST', '/v1/people/newsletters/test', { subject: 'Draft', markdown: 'Hi' });
    expect(r.j).toEqual({ sentTo: 'ann@acme.com' });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: 'ann@acme.com', subject: '[Test] Draft' });
    expect(sent[0]!.headers['List-Unsubscribe']).toBe('<https://app.example/v1/unsubscribe/preview>');
    expect((await call(ADMIN, 'POST', '/v1/people/newsletters/test', { subject: 'Draft', markdown: 'Hi' })).s).toBe(429);
  });

  it('refuses a list where nobody can be emailed', async () => {
    const { call } = world();
    const list = (await call<{ list: ListDTO }>(ADMIN, 'POST', '/v1/people/lists', { name: 'Empty' })).j.list;
    expect((await call<{ error: { message: string } }>(ADMIN, 'POST', '/v1/people/newsletters', { listId: list.id, subject: 'S', markdown: 'B' })).j.error.message).toMatch(/nobody is on this list/);
  });
});

describe('unsubscribing', () => {
  it('signs a link for one person in one organization', async () => {
    const sig = await signUnsubscribe('secret', 'org-1', 'p_000000000001');
    expect(await verifyUnsubscribe('secret', 'org-1', 'p_000000000001', sig)).toBe(true);
    expect(await verifyUnsubscribe('secret', 'org-1', 'p_000000000002', sig)).toBe(false);
    expect(await verifyUnsubscribe('secret', 'org-2', 'p_000000000001', sig)).toBe(false);
    expect(await verifyUnsubscribe('other', 'org-1', 'p_000000000001', sig)).toBe(false);
  });

  it('shows a button on GET, opts out on POST (the button or one-click), and refuses a changed link', async () => {
    const sent = mailbox();
    const { people, call, seed } = world();
    const { list, ids } = await seed();
    await call(ADMIN, 'POST', '/v1/people/newsletters', { listId: list.id, subject: 'S', markdown: 'B' });
    await people.alarm();
    const url = /<([^>]+)>/.exec(sent.find((m) => m.to === 'bob@cust.com')!.headers['List-Unsubscribe'])![1]!;
    const env = { PEOPLE: { idFromName: (n: string) => n, get: () => people }, BLOBS: {} };
    const route = (u: string, init?: RequestInit) => newsletterRoutes.fetch(new Request(u, init), env as never);
    const page = await route(url);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('Stop sending email to <strong>bob@cust.com</strong>');
    expect((await call<{ person: PersonDTO }>(ADMIN, 'GET', `/v1/people/${ids.Bob}`)).j.person.optedOut).toBe(false);
    const changed = url.replace(ids.Bob!, ids.Ann!);
    expect((await route(changed, { method: 'POST' })).status).toBe(400);
    const done = await route(url, { method: 'POST', body: 'List-Unsubscribe=One-Click', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
    expect(await done.text()).toContain('You are unsubscribed');
    expect((await call<{ person: PersonDTO }>(ADMIN, 'GET', `/v1/people/${ids.Bob}`)).j.person).toMatchObject({ optedOut: true, optedOutHow: 'unsubscribe' });
    expect((await call<{ person: PersonDTO }>(ADMIN, 'GET', `/v1/people/${ids.Ann}`)).j.person.optedOut).toBe(false);
    expect(await (await route('https://app.example/v1/unsubscribe/preview')).text()).toContain('This is a test email');
  });
});
