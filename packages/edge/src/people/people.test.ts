// FreeFlow People (docs/specs/people.md): the CSV reader, the column guesses and the import plan, then the object over
// node:sqlite (people, lists, stages, fields, import and export, who may do what, the events) and its tool context.
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { appToolContexts, describeInApp } from '../apps';
import { runnerOf } from '../registry';
import type { PublishInput } from '../events/core';
import type { CallerContext } from '../org/routes/compat';
import { csvCell, guessMapping, keyOf, parseCsv, planImport } from './model';
import { People, type ImportReport, type ListDTO, type PersonDTO, type StageDTO } from './object';

// ---- the pure parts -------------------------------------------------------------------------------------------------

describe('CSV', () => {
  it('reads quoted cells, doubled quotes, CRLF, a BOM, and drops blank lines', () => {
    expect(parseCsv('﻿Name,Email\r\n"Lee, Ann","ann@x.test"\r\n\r\n"Say ""hi""",bob@x.test\n')).toEqual([
      ['Name', 'Email'], ['Lee, Ann', 'ann@x.test'], ['Say "hi"', 'bob@x.test'],
    ]);
  });

  it('reads a line break inside quotes and a semicolon file', () => {
    expect(parseCsv('a,b\n"one\ntwo",3')).toEqual([['a', 'b'], ['one\ntwo', '3']]);
    expect(parseCsv('Name;Email\nAnn;ann@x.test')).toEqual([['Name', 'Email'], ['Ann', 'ann@x.test']]);
  });

  it('writes cells a spreadsheet will not run as formulas', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)");
  });
});

describe('column guesses and the plan', () => {
  it('guesses built-in fields by their usual names, extra fields by label, and new for the rest', () => {
    expect(guessMapping(['E-mail', 'First Name', 'Last Name', 'Organization', 'Job Title', 'Plan', 'Email'], [{ key: 'plan', label: 'Plan', type: 'text' }]))
      .toEqual(['email', 'first_name', 'last_name', 'company', 'title', 'field:plan', 'skip']);
    expect(guessMapping(['Email', 'Favourite colour'], [])).toEqual(['email', 'new']);
  });

  it('makes unique keys from labels', () => {
    expect(keyOf('Deal size ($)', [])).toBe('deal_size');
    expect(keyOf('Email', [])).toBe('email_2');
    expect(keyOf('Plan', ['plan'])).toBe('plan_2');
  });

  it('plans rows: joins first and last names, checks values, skips bad rows, keeps the last duplicate', () => {
    const table = parseCsv('Email,First,Last,Seats,Colour\nANN@x.test,Ann,Lee,3,red\n,No,Email,1,\nnot-an-email,X,Y,1,\nbob@x.test,Bob,,lots,\nann@x.test,Annie,,,blue');
    const plan = planImport(table, ['email', 'first_name', 'last_name', 'field:seats', 'new'], [{ key: 'seats', label: 'Seats', type: 'number' }]);
    expect(plan.newFields).toEqual([{ header: 'Colour', key: 'colour' }]);
    expect(plan.bad).toEqual([
      { row: 3, reason: 'no email address' },
      { row: 4, reason: 'not an email address: not-an-email' },
      { row: 5, reason: 'Seats: not a number' },
    ]);
    expect(plan.duplicates).toBe(1);
    expect(plan.rows).toEqual([{ row: 6, email: 'ann@x.test', values: { name: 'Annie' }, fields: { colour: 'blue' } }]);
  });
});

// ---- the object -----------------------------------------------------------------------------------------------------

const toBinding = (v: unknown): SQLInputValue => (v instanceof ArrayBuffer ? new Uint8Array(v) : (v as SQLInputValue));

function storage() {
  const db = new DatabaseSync(':memory:');
  const exec = (query: string, ...bindings: unknown[]) => {
    const statement = db.prepare(query);
    const values = bindings.map(toBinding);
    const rows = statement.columns().length ? (statement.all(...values) as Record<string, unknown>[]) : (statement.run(...values), []);
    return { toArray: () => rows, one: () => rows[0] };
  };
  return { sql: { exec }, transactionSync: <T>(fn: () => T): T => fn() };
}

const account = (id: string, role = 'member', kind = 'native', org = 'org-1') => ({ id: `acct-${id}`, principalId: `u-${id}`, organizationId: org, displayName: id, role, kind, state: 'active', createdAt: '' });
const callerOf = (id: string, role = 'member', kind = 'native', org = 'org-1') =>
  ({ user: { id: `u-${id}`, email: `${id}@x.test` }, token: `t-${id}`, authKind: 'session', ip: '', organizationId: org, account: account(id, role, kind, org) }) as unknown as CallerContext;
const ADMIN = callerOf('ann', 'admin'), MEMBER = callerOf('bob'), GUEST = callerOf('gus', 'member', 'guest'), OTHER = callerOf('cy', 'member', 'native', 'org-2');

function world() {
  const published: PublishInput[] = [];
  const env = { EVENTS: { idFromName: (n: string) => n, get: () => ({ publish: async (e: PublishInput) => { published.push(e); return { seq: published.length, id: 'e' }; } }) } };
  const people = new People({ storage: storage() } as unknown as DurableObjectState, env as never);
  const call = async <T = Record<string, unknown>>(who: CallerContext, method: string, path: string, body?: unknown): Promise<{ s: number; j: T; text: string; headers: Headers }> => {
    const res = await people.handle(new Request(`https://flow.test${path}`, { method, ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) }), who);
    const text = await res.text();
    let j: T;
    try { j = JSON.parse(text) as T; } catch { j = {} as T; }
    return { s: res.status, j, text, headers: res.headers };
  };
  return { people, call, published };
}

describe('People object', () => {
  it('starts with the three default stages and no people', async () => {
    const { call } = world();
    const stages = await call<{ stages: StageDTO[] }>(MEMBER, 'GET', '/v1/people/stages');
    expect(stages.j.stages.map((s) => s.name)).toEqual(['Lead', 'Prospect', 'Customer']);
    expect((await call<{ people: PersonDTO[]; total: number }>(MEMBER, 'GET', '/v1/people')).j).toEqual({ people: [], total: 0 });
  });

  it('adds a person, updates them by email without clearing values, and publishes people.changed', async () => {
    const { call, published } = world();
    const a = await call<{ person: PersonDTO; created: boolean }>(MEMBER, 'POST', '/v1/people', { email: 'Ann@Acme.test', name: 'Ann Lee', company: 'Acme' });
    expect(a.s).toBe(201);
    expect(a.j.person).toMatchObject({ email: 'ann@acme.test', name: 'Ann Lee', company: 'Acme', stageId: null, source: 'manual', createdBy: 'acct-bob', lists: [] });
    const b = await call<{ person: PersonDTO; created: boolean }>(MEMBER, 'POST', '/v1/people', { email: 'ann@acme.test', title: 'CTO' });
    expect(b.s).toBe(200);
    expect(b.j.created).toBe(false);
    expect(b.j.person).toMatchObject({ id: a.j.person.id, name: 'Ann Lee', company: 'Acme', title: 'CTO' });
    expect(published.map((e) => [e.type, e.audience, (e.data as { counts: unknown }).counts])).toEqual([
      ['people.changed', 'org', { added: 1, updated: 0, deleted: 0 }],
      ['people.changed', 'org', { added: 0, updated: 1, deleted: 0 }],
    ]);
  });

  it('adds many at once, onto a list, with a stage for the new ones', async () => {
    const { call } = world();
    const stages = (await call<{ stages: StageDTO[] }>(MEMBER, 'GET', '/v1/people/stages')).j.stages;
    const list = (await call<{ list: ListDTO }>(MEMBER, 'POST', '/v1/people/lists', { name: 'Leads 2026' })).j.list;
    const r = await call<{ added: PersonDTO[]; updated: PersonDTO[] }>(MEMBER, 'POST', '/v1/people', {
      people: [{ email: 'a@x.test', name: 'A' }, { email: 'b@x.test', name: 'B' }, { email: 'a@x.test', company: 'Same person' }],
      listId: list.id, stageId: stages[0]!.id,
    });
    expect(r.j.added.map((p) => [p.email, p.stageId, p.lists])).toEqual([['a@x.test', stages[0]!.id, [list.id]], ['b@x.test', stages[0]!.id, [list.id]]]);
    expect(r.j.updated).toEqual([]);
    const lists = (await call<{ lists: ListDTO[]; total: number }>(MEMBER, 'GET', '/v1/people/lists')).j;
    expect(lists).toMatchObject({ total: 2, lists: [{ id: list.id, count: 2 }] });
  });

  it('pages, searches, filters by list and stage, and sorts', async () => {
    const { call } = world();
    const [lead] = (await call<{ stages: StageDTO[] }>(MEMBER, 'GET', '/v1/people/stages')).j.stages;
    const list = (await call<{ list: ListDTO }>(MEMBER, 'POST', '/v1/people/lists', { name: 'L' })).j.list;
    await call(MEMBER, 'POST', '/v1/people', { people: [{ email: 'c@x.test', name: 'Cy', company: 'Zed' }, { email: 'a@x.test', name: 'Ann', company: 'Acme', stageId: lead!.id }, { email: 'b@x.test', name: 'Bob' }] });
    const ids = (await call<{ people: PersonDTO[] }>(MEMBER, 'GET', '/v1/people')).j.people;
    expect(ids.map((p) => p.name)).toEqual(['Ann', 'Bob', 'Cy']);
    await call(MEMBER, 'POST', `/v1/people/lists/${list.id}/members`, { ids: [ids[2]!.id] });
    const page = await call<{ people: PersonDTO[]; total: number; next?: string }>(MEMBER, 'GET', '/v1/people?limit=2&sort=name&dir=desc');
    expect(page.j.people.map((p) => p.name)).toEqual(['Cy', 'Bob']);
    expect(page.j).toMatchObject({ total: 3, next: '2' });
    expect((await call<{ people: PersonDTO[] }>(MEMBER, 'GET', '/v1/people?cursor=2&limit=2&sort=name&dir=desc')).j.people.map((p) => p.name)).toEqual(['Ann']);
    expect((await call<{ people: PersonDTO[] }>(MEMBER, 'GET', '/v1/people?q=acm')).j.people.map((p) => p.name)).toEqual(['Ann']);
    expect((await call<{ people: PersonDTO[] }>(MEMBER, 'GET', `/v1/people?list=${list.id}`)).j.people.map((p) => p.name)).toEqual(['Cy']);
    expect((await call<{ people: PersonDTO[] }>(MEMBER, 'GET', `/v1/people?stage=${lead!.id}`)).j.people.map((p) => p.name)).toEqual(['Ann']);
    expect((await call<{ people: PersonDTO[] }>(MEMBER, 'GET', '/v1/people?stage=none')).j.people.map((p) => p.name)).toEqual(['Bob', 'Cy']);
  });

  it('patches a person (empty clears), refuses an email someone else has, and deletes', async () => {
    const { call } = world();
    const a = (await call<{ person: PersonDTO }>(MEMBER, 'POST', '/v1/people', { email: 'a@x.test', name: 'A', company: 'Acme' })).j.person;
    await call(MEMBER, 'POST', '/v1/people', { email: 'b@x.test' });
    const p = await call<{ person: PersonDTO }>(MEMBER, 'PATCH', `/v1/people/${a.id}`, { company: '', notes: 'Met at the fair' });
    expect(p.j.person.company).toBeUndefined();
    expect(p.j.person.notes).toBe('Met at the fair');
    expect((await call(MEMBER, 'PATCH', `/v1/people/${a.id}`, { email: 'b@x.test' })).s).toBe(409);
    expect((await call(MEMBER, 'PATCH', `/v1/people/${a.id}`, { stageId: 'nope' })).s).toBe(400);
    expect((await call(MEMBER, 'DELETE', `/v1/people/${a.id}`)).s).toBe(200);
    expect((await call(MEMBER, 'GET', `/v1/people/${a.id}`)).s).toBe(404);
  });

  it('keeps people when their list is deleted, and does bulk actions', async () => {
    const { call } = world();
    const [, prospect] = (await call<{ stages: StageDTO[] }>(MEMBER, 'GET', '/v1/people/stages')).j.stages;
    const list = (await call<{ list: ListDTO }>(MEMBER, 'POST', '/v1/people/lists', { name: 'L' })).j.list;
    const added = (await call<{ added: PersonDTO[] }>(MEMBER, 'POST', '/v1/people', { people: [{ email: 'a@x.test' }, { email: 'b@x.test' }], listId: list.id })).j.added;
    const ids = added.map((p) => p.id);
    expect((await call(MEMBER, 'POST', '/v1/people/bulk', { action: 'set_stage', ids, stageId: prospect!.id })).j).toEqual({ changed: 2 });
    expect((await call(MEMBER, 'POST', '/v1/people/bulk', { action: 'remove_from_list', ids: [ids[0]], listId: list.id })).j).toEqual({ changed: 1 });
    expect((await call(MEMBER, 'DELETE', `/v1/people/lists/${list.id}`)).s).toBe(200);
    const all = (await call<{ people: PersonDTO[] }>(MEMBER, 'GET', '/v1/people')).j.people;
    expect(all.map((p) => [p.stageId, p.lists])).toEqual([[prospect!.id, []], [prospect!.id, []]]);
    expect((await call(MEMBER, 'POST', '/v1/people/bulk', { action: 'delete', ids })).j).toEqual({ changed: 2 });
  });

  it('lets admins change stages (rename keeps the id, a deleted stage moves its people) and members only read them', async () => {
    const { call } = world();
    const [lead, prospect, customer] = (await call<{ stages: StageDTO[] }>(MEMBER, 'GET', '/v1/people/stages')).j.stages;
    const p = (await call<{ person: PersonDTO }>(MEMBER, 'POST', '/v1/people', { email: 'a@x.test', stageId: prospect!.id })).j.person;
    expect((await call(MEMBER, 'PUT', '/v1/people/stages', { stages: [{ name: 'x' }] })).s).toBe(403);
    const r = await call<{ stages: StageDTO[] }>(ADMIN, 'PUT', '/v1/people/stages', {
      stages: [{ id: lead!.id, name: 'New lead' }, { id: customer!.id, name: 'Customer' }, { name: 'Lost', color: '#999999' }],
      moves: { [prospect!.id]: lead!.id },
    });
    expect(r.j.stages.map((s) => [s.name, s.count])).toEqual([['New lead', 1], ['Customer', 0], ['Lost', 0]]);
    expect(r.j.stages[0]!.id).toBe(lead!.id);
    expect((await call<{ person: PersonDTO }>(MEMBER, 'GET', `/v1/people/${p.id}`)).j.person.stageId).toBe(lead!.id);
  });

  it('lets admins define extra fields, checks values against them, and removes values with a field', async () => {
    const { call } = world();
    expect((await call(MEMBER, 'PUT', '/v1/people/fields', { fields: [] })).s).toBe(403);
    const f = await call<{ fields: { key: string }[] }>(ADMIN, 'PUT', '/v1/people/fields', { fields: [{ label: 'Seats', type: 'number' }, { label: 'Plan', type: 'choice', options: ['Free', 'Pro'] }] });
    expect(f.j.fields.map((x) => x.key)).toEqual(['seats', 'plan']);
    expect((await call(MEMBER, 'POST', '/v1/people', { email: 'a@x.test', fields: { seats: 'many' } })).s).toBe(400);
    expect((await call(MEMBER, 'POST', '/v1/people', { email: 'a@x.test', fields: { nope: 1 } })).s).toBe(400);
    const p = (await call<{ person: PersonDTO }>(MEMBER, 'POST', '/v1/people', { email: 'a@x.test', fields: { seats: '12', plan: 'pro' } })).j.person;
    expect(p.fields).toEqual({ seats: 12, plan: 'Pro' });
    expect((await call(ADMIN, 'PUT', '/v1/people/fields', { fields: [{ key: 'seats', label: 'Seats', type: 'text' }] })).s).toBe(400);
    await call(ADMIN, 'PUT', '/v1/people/fields', { fields: [{ key: 'plan', label: 'Plan', type: 'choice', options: ['Free', 'Pro'] }] });
    expect((await call<{ person: PersonDTO }>(MEMBER, 'GET', `/v1/people/${p.id}`)).j.person.fields).toEqual({ plan: 'Pro' });
  });

  it('previews an import without writing, then imports: new fields, a new list, a stage for new people, the report', async () => {
    const { call, published } = world();
    const [lead] = (await call<{ stages: StageDTO[] }>(MEMBER, 'GET', '/v1/people/stages')).j.stages;
    await call(MEMBER, 'POST', '/v1/people', { email: 'known@x.test', name: 'Known', company: 'Old Co' });
    const csv = 'Email,Name,Company,Booth\nknown@x.test,,New Co,Fair\nnew@x.test,New Person,,Web\nbroken,,,\n';
    const pre = await call<ImportReport>(MEMBER, 'POST', '/v1/people/import/preview', { csv, newListName: 'Fair 2026', stageId: lead!.id });
    expect(pre.j).toMatchObject({ added: 1, updated: 1, skipped: 1, bad: [{ row: 4, reason: 'not an email address: broken' }], newFields: [{ header: 'Booth', key: 'booth' }] });
    expect(pre.j.columns.map((c) => c.target)).toEqual(['email', 'name', 'company', 'new']);
    expect((await call<{ total: number }>(MEMBER, 'GET', '/v1/people')).j.total).toBe(1);
    published.length = 0;
    const done = await call<ImportReport>(MEMBER, 'POST', '/v1/people/import', { csv, newListName: 'Fair 2026', stageId: lead!.id });
    expect(done.j).toMatchObject({ added: 1, updated: 1, skipped: 1 });
    const all = (await call<{ people: PersonDTO[] }>(MEMBER, 'GET', '/v1/people')).j.people;
    expect(all.map((p) => [p.email, p.name, p.company, p.stageId, p.fields, p.lists, p.source])).toEqual([
      ['known@x.test', 'Known', 'New Co', null, { booth: 'Fair' }, [done.j.listId], 'manual'],
      ['new@x.test', 'New Person', undefined, lead!.id, { booth: 'Web' }, [done.j.listId], 'import'],
    ]);
    expect(published.map((e) => e.type)).toEqual(['people.changed', 'people.lists.changed']);
    expect((await call<{ report: ImportReport }>(MEMBER, 'GET', '/v1/people/import/last')).j.report).toMatchObject({ added: 1, updated: 1 });
  });

  it('takes a mapping, and refuses one without an email column', async () => {
    const { call } = world();
    const csv = 'Who,Address\nAnn,ann@x.test\n';
    expect((await call(MEMBER, 'POST', '/v1/people/import', { csv, mapping: ['name', 'skip'] })).s).toBe(400);
    const r = await call<ImportReport>(MEMBER, 'POST', '/v1/people/import', { csv, mapping: ['name', 'email'] });
    expect(r.j).toMatchObject({ added: 1 });
  });

  it('exports CSV, all or one list', async () => {
    const { call } = world();
    const list = (await call<{ list: ListDTO }>(MEMBER, 'POST', '/v1/people/lists', { name: 'VIP' })).j.list;
    await call(MEMBER, 'POST', '/v1/people', { people: [{ email: 'a@x.test', name: 'Lee, Ann' }], listId: list.id });
    await call(MEMBER, 'POST', '/v1/people', { email: 'b@x.test', name: '=cmd' });
    const all = await call(MEMBER, 'GET', '/v1/people/export');
    expect(all.headers.get('content-type')).toContain('text/csv');
    const lines = all.text.trim().split('\r\n');
    expect(lines[0]).toBe('Email,Name,Company,Title,Phone,Website,Timezone,Avatar URL,Notes,Stage,Lists,Source,Created,Updated,Opted out');
    expect(lines[1]).toMatch(/^b@x\.test,'=cmd,/);
    expect(lines[2]).toMatch(/^a@x\.test,"Lee, Ann",,,,,,,,,VIP,/);
    const vip = await call(MEMBER, 'GET', `/v1/people/export?list=${list.id}`);
    expect(vip.text.trim().split('\r\n')).toHaveLength(2);
    expect(vip.headers.get('content-disposition')).toContain('VIP.csv');
  });

  it('keeps a website, a time zone and an avatar URL, checked and cleaned', async () => {
    const { call } = world();
    const a = await call<{ person: PersonDTO }>(MEMBER, 'POST', '/v1/people', { email: 'a@x.test', website: 'acme.test/about', timezone: 'america/new_york', avatarUrl: 'https://cdn.test/a.png' });
    expect(a.j.person).toMatchObject({ website: 'https://acme.test/about', timezone: 'America/New_York', avatarUrl: 'https://cdn.test/a.png' });
    expect((await call(MEMBER, 'POST', '/v1/people', { email: 'b@x.test', timezone: 'Mars/Olympus' })).s).toBe(400);
    expect((await call(MEMBER, 'POST', '/v1/people', { email: 'b@x.test', avatarUrl: 'javascript:alert(1)' })).s).toBe(400);
    const cleared = await call<{ person: PersonDTO }>(MEMBER, 'PATCH', `/v1/people/${a.j.person.id}`, { website: '' });
    expect(cleared.j.person.website).toBeUndefined();
    expect(cleared.j.person.timezone).toBe('America/New_York');
  });

  it('imports them from a user list, by their usual column names, and exports them', async () => {
    const { call } = world();
    const csv = 'userId,displayName,email,avatarUrl,timezone,website\nu1,Abdullah,ab@x.test,https://app.test/v1/avatars/1,UTC,ab.dev\nu2,Rayan,ra@x.test,https://app.test/v1/avatars/2,Nowhere/Land,\n';
    const pre = await call<ImportReport>(MEMBER, 'POST', '/v1/people/import/preview', { csv });
    expect(pre.j.columns.map((c) => c.target)).toEqual(['new', 'name', 'email', 'avatarUrl', 'timezone', 'website']);
    expect(pre.j.bad).toEqual([{ row: 3, reason: 'Timezone: not a time zone (write it as America/New_York, Europe/London or UTC)' }]);
    await call(MEMBER, 'POST', '/v1/people/import', { csv, mapping: ['skip', 'name', 'email', 'avatarUrl', 'timezone', 'website'] });
    const [p] = (await call<{ people: PersonDTO[] }>(MEMBER, 'GET', '/v1/people')).j.people;
    expect(p).toMatchObject({ name: 'Abdullah', avatarUrl: 'https://app.test/v1/avatars/1', timezone: 'UTC', website: 'https://ab.dev/' });
    const out = (await call(MEMBER, 'GET', '/v1/people/export')).text.split('\r\n');
    expect(out[0]).toBe('Email,Name,Company,Title,Phone,Website,Timezone,Avatar URL,Notes,Stage,Lists,Source,Created,Updated,Opted out');
    expect(out[1]).toMatch(/^ab@x\.test,Abdullah,,,,https:\/\/ab\.dev\/,UTC,https:\/\/app\.test\/v1\/avatars\/1,/);
  });

  it('takes a free-text source and a created date, and keeps its own when they are left out', async () => {
    const { call } = world();
    const a = (await call<{ person: PersonDTO }>(MEMBER, 'POST', '/v1/people', { email: 'a@x.test', source: 'website', createdAt: '2026-08-19T15:05:01.284Z' })).j.person;
    expect(a).toMatchObject({ source: 'website', createdAt: '2026-08-19T15:05:01.284Z' });
    expect(Date.parse(a.updatedAt)).toBeGreaterThan(Date.parse(a.createdAt));
    const b = (await call<{ person: PersonDTO }>(MEMBER, 'POST', '/v1/people', { email: 'b@x.test' })).j.person;
    expect(b.source).toBe('manual');
    expect((await call(MEMBER, 'POST', '/v1/people', { email: 'c@x.test', createdAt: '2999-01-01' })).s).toBe(400);
    expect((await call(MEMBER, 'POST', '/v1/people', { email: 'c@x.test', createdAt: 'last tuesday' })).s).toBe(400);
    const p = (await call<{ person: PersonDTO }>(MEMBER, 'PATCH', `/v1/people/${a.id}`, { source: 'conference', createdAt: '2026-07-30' })).j.person;
    expect(p).toMatchObject({ source: 'conference', createdAt: '2026-07-30T00:00:00.000Z' });
    expect((await call<{ person: PersonDTO }>(MEMBER, 'PATCH', `/v1/people/${a.id}`, { source: '' })).j.person.source).toBe('conference');
  });

  it('imports a source and a created date from a user list, and exports them with the change time', async () => {
    const { call } = world();
    const csv = 'email,displayName,userCreated,source\nab@x.test,Abdullah,2026-08-19T15:05:01.284Z,\nra@x.test,Rayan,7/30/2026,website\nzz@x.test,Zed,soon,\n';
    const pre = await call<ImportReport>(MEMBER, 'POST', '/v1/people/import/preview', { csv });
    expect(pre.j.columns.map((c) => c.target)).toEqual(['email', 'name', 'createdAt', 'source']);
    expect(pre.j.bad).toEqual([{ row: 4, reason: 'Created: not a date in the past (write it as 2026-08-19 or 2026-08-19T15:05:00Z)' }]);
    await call(MEMBER, 'POST', '/v1/people/import', { csv });
    const all = (await call<{ people: PersonDTO[] }>(MEMBER, 'GET', '/v1/people?sort=created')).j.people;
    expect(all.map((p) => [p.name, p.source, p.createdAt])).toEqual([
      ['Rayan', 'website', '2026-07-30T00:00:00.000Z'],
      ['Abdullah', 'import', '2026-08-19T15:05:01.284Z'],
    ]);
    const out = (await call(MEMBER, 'GET', '/v1/people/export')).text.split('\r\n');
    expect(out[0]).toBe('Email,Name,Company,Title,Phone,Website,Timezone,Avatar URL,Notes,Stage,Lists,Source,Created,Updated,Opted out');
    expect(out[1]).toMatch(/^ab@x\.test,Abdullah,.*,import,2026-08-19T15:05:01\.284Z,\d{4}-\d{2}-\d{2}T/);
  });

  it('adds the new columns to a store made before them', async () => {
    const st = storage();
    st.sql.exec(`CREATE TABLE people (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL DEFAULT '', company TEXT, title TEXT,
      phone TEXT, notes TEXT, stage_id TEXT, fields TEXT NOT NULL DEFAULT '{}', source TEXT NOT NULL, created_by TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`);
    st.sql.exec("INSERT INTO people (id, email, source, created_at, updated_at) VALUES ('p_old', 'old@x.test', 'manual', 1, 1)");
    const people = new People({ storage: st } as unknown as DurableObjectState, {} as never);
    const res = await people.handle(new Request('https://flow.test/v1/people/p_old', { method: 'PATCH', body: JSON.stringify({ timezone: 'UTC' }) }), MEMBER);
    expect(((await res.json()) as { person: PersonDTO }).person).toMatchObject({ email: 'old@x.test', timezone: 'UTC' });
    // A second start finds them there.
    new People({ storage: st } as unknown as DurableObjectState, {} as never);
  });

  it('refuses guests and callers from another organization, and describes people and lists to members', async () => {
    const { people, call } = world();
    const a = (await call<{ person: PersonDTO }>(MEMBER, 'POST', '/v1/people', { email: 'a@x.test', name: 'Ann' })).j.person;
    expect((await call(GUEST, 'GET', '/v1/people')).s).toBe(403);
    expect((await call(OTHER, 'GET', '/v1/people')).s).toBe(403);
    expect(people.describe(MEMBER, [], 'person', a.id)).toEqual({ title: 'Ann', summary: 'a@x.test', role: 'editor' });
    expect(people.describe(GUEST, [], 'person', a.id)).toBeNull();
    expect(people.describe(OTHER, [], 'person', a.id)).toBeNull();
  });

  it('runs its tools on the organization\'s object, by stage and list name', async () => {
    const { people } = world();
    const seen: string[] = [];
    const env = { PEOPLE: { idFromName: (n: string) => { seen.push(n); return n; }, get: () => people } };
    const apps = appToolContexts(env, async () => MEMBER, 'https://app.example');
    expect(Object.keys(apps)).toContain('people');
    const run = (name: string, input: Record<string, unknown>) => runnerOf('mcp', name)!.run({ apps } as never, input) as Promise<Record<string, any>>;
    await run('create_people_list', { name: 'Fair 2026' });
    const added = await run('add_people', { people: [{ email: 'ann@x.test', name: 'Ann', company: 'Acme' }], list: 'fair 2026', stage: 'Lead' });
    expect(added.added).toEqual([{ id: expect.any(String), email: 'ann@x.test', name: 'Ann', company: 'Acme', stage: 'Lead', lists: ['Fair 2026'], source: 'manual', created_at: expect.any(String), updated_at: expect.any(String), url: expect.stringMatching(/^https:\/\/app\.example\/contacts\/\?person=p_/) }]);
    const id = added.added[0].id as string;
    expect((await run('update_person', { id, stage: 'Customer' })).person.stage).toBe('Customer');
    expect((await run('list_people', { stage: 'customer' })).people.map((p: { email: string }) => p.email)).toEqual(['ann@x.test']);
    expect((await run('find_person', { q: 'acme' })).total).toBe(1);
    const pre = await run('import_people_csv', { csv: 'Email,Name\nbob@x.test,Bob\n', list: 'Fair 2026', preview: true });
    expect(pre).toMatchObject({ preview: true, added: 1, updated: 0 });
    expect((await run('list_people_lists', {})).lists).toEqual([{ id: expect.any(String), name: 'Fair 2026', people: 1 }]);
    await expect(run('list_people', { list: 'Nope' })).rejects.toThrow(/No list named Nope/);
    expect(seen.every((n) => n === 'org-1')).toBe(true);
    // A reference resolves by the organization.
    expect(await describeInApp(env, { organizationId: 'org-1', app: 'people', kind: 'person', id }, MEMBER, [])).toMatchObject({ title: 'Ann', role: 'editor' });
  });
});
