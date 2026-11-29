// FreeFlow People (docs/specs/people.md): the organization's leads, prospects and customers. One object per organization
// (`idFromName(organizationId)`), added by its manifest (@flow/shared's APP_MANIFESTS, `people`); its screen is a view of
// the Contacts app, and it is separate from the people's own contacts (§2).
//
// A person is one row per email address; lists are groups of people (a person can be on none); the organization has one
// set of stages, and a person has one or none. Every member may see and change the people; admins also change the stages
// and the extra fields (§5). Guests are refused at the route (routes/people.ts). Each write publishes `people.changed` or
// `people.lists.changed` to the organization (§9).
import { DurableObject } from 'cloudflare:workers';
import { Hono, type Context } from 'hono';
import type { z } from 'zod';
import type { Role } from '@flow/shared';
import { GRANTS_DDL } from '@flow/shared/grants';
import type { CallerContext, ObjectBindings } from '../org/routes/compat';
import { ApiError } from '../errors';
import {
  AddPeopleBody, BAD_ROWS_SHOWN, BulkBody, DEFAULT_STAGES, FieldsBody, ImportBody, ListInput, ListPatch, MAX_FIELDS, MAX_IMPORT_ROWS,
  MAX_LISTS, MAX_PEOPLE, MembersBody, PAGE_LIMIT, PersonPatch, StagesBody, checkFieldValues, checkMapping, csvCell, guessMapping,
  keyOf, parseCsv, planImport, type ColumnTarget, type FieldDef, type FieldValue, type ImportInput, type PersonInput,
} from './model';
import './tools';
import { renderMarkdown, renderEmailHtml } from '../broadcast/render';
import { MailError, sendMail, type MailEnv } from '../mail';
import {
  BATCH, BATCH_PAUSE_MS, IMAGE_MAX_BYTES, IMAGE_TYPES, LATER_MS, NEWSLETTER_DDL, PreviewBody, RESEND_GAP_MS, SendBody, TEST_GAP_MS,
  TestBody, footerFor, newSecret, newsletterMail, signUnsubscribe, unsubscribeUrl, verifyUnsubscribe, type NewsletterDTO, type NewsletterStatus,
} from './newsletter';

export interface PeopleEnv extends MailEnv {
  /** The organization's event log: `people.changed`, `people.lists.changed`. */
  EVENTS?: DurableObjectNamespace<import('../events/object').Events>;
  /** Images pasted into a newsletter (§13), served with no session at /v1/newsletter-images/<org>/<token>. */
  BLOBS?: R2Bucket;
}

/** A person as the API answers it. */
export interface PersonDTO {
  id: string;
  email: string;
  name: string;
  company?: string;
  title?: string;
  phone?: string;
  website?: string;
  /** An IANA time zone name. */
  timezone?: string;
  avatarUrl?: string;
  notes?: string;
  /** Opted out of email (§13): never emailed from any list. When and how, when they have. */
  optedOut: boolean;
  optedOutAt?: string;
  optedOutHow?: OptOutHow;
  stageId: string | null;
  fields: Record<string, FieldValue>;
  /** The ids of the lists they are on. */
  lists: string[];
  source: string;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

/** How a person came to opt out: their unsubscribe link, a hard bounce, or a member's or import's choice. */
export type OptOutHow = 'unsubscribe' | 'bounce' | 'manual' | 'import';

export interface ListDTO { id: string; name: string; description?: string; count: number; createdBy: string | null; createdAt: string; updatedAt: string }
export interface StageDTO { id: string; name: string; color?: string; count: number }

/** The import's answer, for the preview and for the write. */
export interface ImportReport {
  columns: { header: string; sample: string[]; target: ColumnTarget }[];
  added: number;
  updated: number;
  skipped: number;
  duplicates: number;
  bad: { row: number; reason: string }[];
  newFields: { header: string; key: string }[];
  listId?: string;
  at?: string;
}

/** The tables, in order; append-only. */
export const PEOPLE_DDL: readonly string[] = [
  'CREATE TABLE IF NOT EXISTS people_state (key TEXT PRIMARY KEY, value TEXT NOT NULL)',
  `CREATE TABLE IF NOT EXISTS people (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL DEFAULT '', company TEXT, title TEXT,
    phone TEXT, notes TEXT, stage_id TEXT, fields TEXT NOT NULL DEFAULT '{}', source TEXT NOT NULL, created_by TEXT,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`,
  'CREATE INDEX IF NOT EXISTS people_name ON people (name COLLATE NOCASE)',
  'CREATE INDEX IF NOT EXISTS people_stage ON people (stage_id)',
  'CREATE INDEX IF NOT EXISTS people_updated ON people (updated_at)',
  `CREATE TABLE IF NOT EXISTS lists (id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT, created_by TEXT,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS list_members (list_id TEXT NOT NULL, person_id TEXT NOT NULL, added_by TEXT, added_at INTEGER NOT NULL,
    PRIMARY KEY (list_id, person_id))`,
  'CREATE INDEX IF NOT EXISTS list_members_person ON list_members (person_id)',
  'CREATE TABLE IF NOT EXISTS stages (id TEXT PRIMARY KEY, name TEXT NOT NULL, position INTEGER NOT NULL, color TEXT)',
  "CREATE TABLE IF NOT EXISTS fields (key TEXT PRIMARY KEY, label TEXT NOT NULL, type TEXT NOT NULL, options TEXT NOT NULL DEFAULT '[]', position INTEGER NOT NULL)",
  // For limiting a list to named people later (§5), without a migration.
  ...GRANTS_DDL,
];

/** Columns added to `people` after it was first made: each is added once, where the table lacks it. */
const PEOPLE_COLUMNS: readonly [string, string][] = [
  ['website', 'TEXT'], ['timezone', 'TEXT'], ['avatar_url', 'TEXT'], ['opted_out_at', 'INTEGER'], ['opted_out_how', 'TEXT'],
];

const SORTS: Record<string, string> = {
  name: 'name COLLATE NOCASE', email: 'email', company: 'company COLLATE NOCASE', stage: 'stage_pos', updated: 'updated_at', created: 'created_at',
};

const hex = (n: number) => [...crypto.getRandomValues(new Uint8Array(n))].map((x) => x.toString(16).padStart(2, '0')).join('');
const newId = (prefix: string) => `${prefix}_${hex(6)}`;
const iso = (ms: number) => new Date(ms).toISOString();

const badRequest = (message: string) => new ApiError(400, 'bad_request', message);
const notFound = (what: string) => new ApiError(404, 'not_found', `no such ${what}`);
const forbidden = (message: string) => new ApiError(403, 'forbidden', message);

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body);
  if (r.success) return r.data;
  const issue = r.error.issues[0];
  throw badRequest(issue ? `${issue.path.join('.') || 'body'}: ${issue.message}` : 'invalid body');
}

interface PersonRow {
  id: string; email: string; name: string; company: string | null; title: string | null; phone: string | null; notes: string | null;
  website: string | null; timezone: string | null; avatar_url: string | null; opted_out_at: number | null; opted_out_how: string | null;
  stage_id: string | null; fields: string; source: string; created_by: string | null; created_at: number; updated_at: number;
}

const toPerson = (r: PersonRow, lists: string[]): PersonDTO => ({
  id: r.id, email: r.email, name: r.name,
  ...(r.company ? { company: r.company } : {}), ...(r.title ? { title: r.title } : {}),
  ...(r.phone ? { phone: r.phone } : {}), ...(r.website ? { website: r.website } : {}), ...(r.timezone ? { timezone: r.timezone } : {}),
  ...(r.avatar_url ? { avatarUrl: r.avatar_url } : {}), ...(r.notes ? { notes: r.notes } : {}),
  optedOut: r.opted_out_at !== null && r.opted_out_at !== undefined,
  ...(r.opted_out_at ? { optedOutAt: iso(r.opted_out_at), optedOutHow: (r.opted_out_how ?? 'manual') as OptOutHow } : {}),
  stageId: r.stage_id, fields: JSON.parse(r.fields) as Record<string, FieldValue>, lists, source: r.source,
  createdBy: r.created_by, createdAt: iso(r.created_at), updatedAt: iso(r.updated_at),
});

/** Whether a caller may change the stages and the extra fields. */
const isAdmin = (caller: CallerContext) => caller.account?.role === 'owner' || caller.account?.role === 'admin';

/** The name a newsletter is from by default: the sender's. */
const senderName = (caller: CallerContext): string => (caller.account?.displayName || caller.user?.email || 'FreeFlow').replace(/[<>@"\r\n]/g, '').slice(0, 80) || 'FreeFlow';

/** Where replies to a newsletter go: the sender's own address. */
const replyTo = (caller: CallerContext): string | null => caller.account?.address || caller.account?.linkedAddress || caller.user?.email || null;

/** Where a newsletter image is kept in R2. */
export const newsletterImageKey = (org: string, token: string): string => `people-newsletter/${org}/${token}`;

/** How a write says where a person came from (§3.1): an agent's write, an app's, else the person's own. */
function sourceOf(caller: CallerContext, fallback: string): string {
  if (caller.app) return `app:${caller.app}`;
  if (caller.via || caller.account?.agentMode || caller.account?.kind === 'personal_agent') return 'agent';
  return fallback;
}

type Bindings = ObjectBindings;
const json = async (c: Context) => c.req.json().catch(() => { throw badRequest('the body is not JSON'); });

/** What changed in one write, for `people.changed`. */
interface Change { added: string[]; updated: string[]; deleted: string[] }

export class People extends DurableObject<PeopleEnv> {
  private readonly sql: SqlStorage;
  private readonly app = new Hono<{ Bindings: Bindings }>();

  constructor(ctx: DurableObjectState, env: PeopleEnv) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    for (const ddl of PEOPLE_DDL) this.sql.exec(ddl);
    for (const ddl of NEWSLETTER_DDL) this.sql.exec(ddl);
    const have = new Set(this.sql.exec('PRAGMA table_info(people)').toArray().map((r) => String(r.name)));
    for (const [column, type] of PEOPLE_COLUMNS) if (!have.has(column)) this.sql.exec(`ALTER TABLE people ADD COLUMN ${column} ${type}`);
    if (!this.sql.exec('SELECT 1 FROM stages LIMIT 1').toArray().length) {
      DEFAULT_STAGES.forEach((name, i) => this.sql.exec('INSERT INTO stages (id, name, position) VALUES (?, ?, ?)', newId('s'), name, i));
    }
    this.routes();
  }

  state(key: string): string | null {
    return (this.sql.exec('SELECT value FROM people_state WHERE key = ?', key).toArray()[0]?.value as string | undefined) ?? null;
  }

  setState(key: string, value: string): void {
    this.sql.exec('INSERT INTO people_state (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', key, value);
  }

  /** A request from routes/people.ts or a tool (apps.ts), for a member of the organization this object belongs to. */
  async handle(request: Request, caller: CallerContext): Promise<Response> {
    const org = caller.account?.organizationId || caller.organizationId;
    if (!caller.account || !org) return Response.json({ error: { code: 'no_account', message: 'join an organization to use People' } }, { status: 403 });
    if (caller.account.kind === 'guest') return Response.json({ error: { code: 'guest', message: "guests use Chat only; People is for the organization's members" } }, { status: 403 });
    const stored = this.state('organization_id');
    if (!stored) this.setState('organization_id', org);
    else if (stored !== org) {
      console.error(`[people] object of organization ${stored} was called for organization ${org}`);
      return Response.json({ error: { code: 'forbidden', message: 'not this organization' } }, { status: 403 });
    }
    return this.app.fetch(request, { caller } satisfies Bindings);
  }

  /** A person or a list described for a reference's chip (GET /v1/references, apps.ts); null for nothing to see. */
  describe(caller: CallerContext, _channelIds: string[], kind: string, id: string): { title: string; summary?: string; role: Role } | null {
    const org = this.state('organization_id');
    const account = caller.account;
    if (!account || account.kind === 'guest' || !org || (account.organizationId || caller.organizationId) !== org) return null;
    if (kind === 'person') {
      const r = this.personRow(id);
      return r ? { title: r.name || r.email, summary: r.email, role: 'editor' } : null;
    }
    if (kind === 'list') {
      const l = this.sql.exec('SELECT name FROM lists WHERE id = ?', id).toArray()[0];
      return l ? { title: String(l.name), role: 'editor' } : null;
    }
    return null;
  }

  // ---- reads --------------------------------------------------------------------------------------------------------

  private personRow(id: string): PersonRow | null {
    return (this.sql.exec('SELECT * FROM people WHERE id = ?', id).toArray()[0] as unknown as PersonRow | undefined) ?? null;
  }

  private listsOf(ids: string[]): Map<string, string[]> {
    const out = new Map<string, string[]>(ids.map((id) => [id, []]));
    for (let i = 0; i < ids.length; i += 90) {
      const chunk = ids.slice(i, i + 90);
      const rows = this.sql.exec(`SELECT person_id, list_id FROM list_members WHERE person_id IN (${chunk.map(() => '?').join(',')})`, ...chunk).toArray();
      for (const r of rows) out.get(String(r.person_id))?.push(String(r.list_id));
    }
    return out;
  }

  private people(rows: PersonRow[]): PersonDTO[] {
    const lists = this.listsOf(rows.map((r) => r.id));
    return rows.map((r) => toPerson(r, lists.get(r.id) ?? []));
  }

  private person(id: string): PersonDTO {
    const r = this.personRow(id);
    if (!r) throw notFound('person');
    return this.people([r])[0]!;
  }

  private fieldDefs(): FieldDef[] {
    return this.sql.exec('SELECT key, label, type, options FROM fields ORDER BY position').toArray().map((r) => {
      const options = JSON.parse(String(r.options)) as string[];
      return { key: String(r.key), label: String(r.label), type: r.type as FieldDef['type'], ...(options.length ? { options } : {}) };
    });
  }

  private stageIds(): Set<string> {
    return new Set(this.sql.exec('SELECT id FROM stages').toArray().map((r) => String(r.id)));
  }

  private stages(): StageDTO[] {
    return this.sql.exec(`SELECT s.id, s.name, s.color, (SELECT COUNT(*) FROM people p WHERE p.stage_id = s.id) AS n FROM stages s ORDER BY s.position`).toArray()
      .map((r) => ({ id: String(r.id), name: String(r.name), ...(r.color ? { color: String(r.color) } : {}), count: Number(r.n) }));
  }

  private lists(): ListDTO[] {
    return this.sql.exec(`SELECT l.*, (SELECT COUNT(*) FROM list_members m WHERE m.list_id = l.id) AS n FROM lists l ORDER BY l.name COLLATE NOCASE`).toArray()
      .map((r) => ({
        id: String(r.id), name: String(r.name), ...(r.description ? { description: String(r.description) } : {}), count: Number(r.n),
        createdBy: (r.created_by as string | null) ?? null, createdAt: iso(Number(r.created_at)), updatedAt: iso(Number(r.updated_at)),
      }));
  }

  private requireList(id: string): void {
    if (!this.sql.exec('SELECT 1 FROM lists WHERE id = ?', id).toArray().length) throw notFound('list');
  }

  private requireStage(id: string | null | undefined): void {
    if (id && !this.stageIds().has(id)) throw badRequest(`stageId: no such stage ${id} (the stages are listed by GET /v1/people/stages)`);
  }

  /** How many rows the last statement changed. */
  private changed(): number {
    return Number(this.sql.exec('SELECT changes() AS n').toArray()[0]?.n ?? 0);
  }

  private count(): number {
    return Number(this.sql.exec('SELECT COUNT(*) AS n FROM people').toArray()[0]?.n ?? 0);
  }

  /** One page of people: `q` in name, email or company; a list; a stage (`none` for no stage); sorted; from a cursor. */
  private page(query: Record<string, string | undefined>): { people: PersonDTO[]; total: number; next?: string } {
    const where: string[] = [];
    const args: (string | number)[] = [];
    const q = (query.q ?? '').trim().toLowerCase();
    if (q) {
      const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      where.push(`(lower(name) LIKE ? ESCAPE '\\' OR email LIKE ? ESCAPE '\\' OR lower(company) LIKE ? ESCAPE '\\')`);
      args.push(like, like, like);
    }
    if (query.list) { where.push('id IN (SELECT person_id FROM list_members WHERE list_id = ?)'); args.push(query.list); }
    if (query.stage === 'none') where.push('stage_id IS NULL');
    else if (query.stage) { where.push('stage_id = ?'); args.push(query.stage); }
    const filter = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const sort = SORTS[query.sort ?? 'name'] ?? SORTS.name!;
    const dir = query.dir === 'desc' ? 'DESC' : 'ASC';
    const limit = Math.min(PAGE_LIMIT, Math.max(1, Math.floor(Number(query.limit) || 100)));
    const offset = Math.max(0, Math.floor(Number(query.cursor) || 0));
    const total = Number(this.sql.exec(`SELECT COUNT(*) AS n FROM people ${filter}`, ...args).toArray()[0]?.n ?? 0);
    const rows = this.sql.exec(
      `SELECT people.*, (SELECT position FROM stages WHERE stages.id = people.stage_id) AS stage_pos FROM people ${filter}
       ORDER BY ${sort} ${dir}, id LIMIT ? OFFSET ?`, ...args, limit, offset,
    ).toArray() as unknown as PersonRow[];
    return { people: this.people(rows), total, ...(offset + rows.length < total ? { next: String(offset + rows.length) } : {}) };
  }

  // ---- writes -------------------------------------------------------------------------------------------------------

  /**
   * Adds or updates people by email (§6): a new email is a new person, a known one is updated with the values given
   * (an empty or missing value never clears one there). Optionally puts them all on a list and gives new people a stage.
   */
  private upsert(inputs: PersonInput[], caller: CallerContext, source: string, opts: { listId?: string; stageId?: string; stageFor?: 'new' | 'all' } = {}): Change & { ids: string[] } {
    const defs = this.fieldDefs();
    const stages = this.stageIds();
    if (opts.listId) this.requireList(opts.listId);
    if (opts.stageId && !stages.has(opts.stageId)) throw badRequest(`stageId: no such stage ${opts.stageId}`);
    const checked = inputs.map((p, i) => {
      if (p.stageId && !stages.has(p.stageId)) throw badRequest(`people.${i}.stageId: no such stage ${p.stageId}`);
      const f = checkFieldValues(p.fields ?? {}, defs);
      if (!f.ok) throw badRequest(inputs.length > 1 ? `people.${i}.${f.error}` : f.error);
      return { ...p, fields: f.values };
    });
    const known = new Map<string, PersonRow>();
    for (let i = 0; i < checked.length; i += 90) {
      const chunk = checked.slice(i, i + 90).map((p) => p.email);
      for (const r of this.sql.exec(`SELECT * FROM people WHERE email IN (${chunk.map(() => '?').join(',')})`, ...chunk).toArray()) known.set(String(r.email), r as unknown as PersonRow);
    }
    const fresh = new Set(checked.filter((p) => !known.has(p.email)).map((p) => p.email)).size;
    if (fresh && this.count() + fresh > MAX_PEOPLE) throw badRequest(`at most ${MAX_PEOPLE} people in an organization`);
    const change: Change & { ids: string[] } = { added: [], updated: [], deleted: [], ids: [] };
    const optOutHow: OptOutHow = source === 'import' ? 'import' : 'manual';
    const now = Date.now(), by = caller.account?.id ?? null;
    this.ctx.storage.transactionSync(() => {
      for (const p of checked) {
        const had = known.get(p.email);
        const stage = p.stageId !== undefined ? p.stageId : opts.stageId && (!had || opts.stageFor === 'all') ? opts.stageId : undefined;
        if (!had) {
          const id = newId('p');
          const fields = Object.fromEntries(Object.entries(p.fields).filter(([, v]) => v !== null));
          this.sql.exec(
            'INSERT INTO people (id, email, name, company, title, phone, website, timezone, avatar_url, notes, stage_id, fields, source, created_by, created_at, updated_at, opted_out_at, opted_out_how) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            id, p.email, p.name ?? '', p.company || null, p.title || null, p.phone || null, p.website || null, p.timezone || null, p.avatarUrl || null,
            p.notes || null, stage ?? null, JSON.stringify(fields), p.source || source, by, p.createdAt ?? now, now,
            p.optedOut ? now : null, p.optedOut ? optOutHow : null,
          );
          known.set(p.email, this.personRow(id)!);
          change.added.push(id);
          change.ids.push(id);
        } else {
          const fields = { ...(JSON.parse(had.fields) as Record<string, FieldValue>) };
          for (const [k, v] of Object.entries(p.fields)) if (v !== null) fields[k] = v;
          const keep = (v: string | undefined, old: string | null) => (v ? v : old);
          this.sql.exec(
            'UPDATE people SET name = ?, company = ?, title = ?, phone = ?, website = ?, timezone = ?, avatar_url = ?, notes = ?, stage_id = ?, fields = ?, source = ?, created_at = ?, updated_at = ? WHERE id = ?',
            p.name || had.name, keep(p.company, had.company), keep(p.title, had.title), keep(p.phone, had.phone),
            keep(p.website, had.website), keep(p.timezone, had.timezone), keep(p.avatarUrl, had.avatar_url), keep(p.notes, had.notes),
            stage !== undefined ? stage : had.stage_id, JSON.stringify(fields), p.source || had.source, p.createdAt ?? had.created_at, now, had.id,
          );
          // An add or import can turn an opt-out on, never off: an unsubscribe must not be undone by re-importing a list.
          if (p.optedOut && !had.opted_out_at) this.sql.exec('UPDATE people SET opted_out_at = ?, opted_out_how = ? WHERE id = ?', now, optOutHow, had.id);
          if (!change.updated.includes(had.id) && !change.added.includes(had.id)) change.updated.push(had.id);
          if (!change.ids.includes(had.id)) change.ids.push(had.id);
        }
      }
      if (opts.listId) this.addMembers(opts.listId, change.ids, by, now);
    });
    return change;
  }

  private addMembers(listId: string, ids: string[], by: string | null, now = Date.now()): number {
    let n = 0;
    for (const id of ids) {
      this.sql.exec('INSERT INTO list_members (list_id, person_id, added_by, added_at) SELECT ?, id, ?, ? FROM people WHERE id = ? ON CONFLICT DO NOTHING', listId, by, now, id);
      n += this.changed();
    }
    if (n) this.sql.exec('UPDATE lists SET updated_at = ? WHERE id = ?', now, listId);
    return n;
  }

  private removeMembers(listId: string, ids: string[]): number {
    let n = 0;
    for (const id of ids) {
      this.sql.exec('DELETE FROM list_members WHERE list_id = ? AND person_id = ?', listId, id);
      n += this.changed();
    }
    if (n) this.sql.exec('UPDATE lists SET updated_at = ? WHERE id = ?', Date.now(), listId);
    return n;
  }

  private deletePeople(ids: string[]): string[] {
    const gone: string[] = [];
    this.ctx.storage.transactionSync(() => {
      for (const id of ids) {
        this.sql.exec('DELETE FROM people WHERE id = ?', id);
        if (!this.changed()) continue;
        this.sql.exec('DELETE FROM list_members WHERE person_id = ?', id);
        gone.push(id);
      }
    });
    return gone;
  }

  private patch(id: string, b: PersonPatch, caller: CallerContext): PersonDTO {
    const had = this.personRow(id);
    if (!had) throw notFound('person');
    if (b.optedOut === false && had.opted_out_at && !isAdmin(caller)) {
      throw forbidden("only the organization's owners and admins can email someone again who opted out");
    }
    this.requireStage(b.stageId);
    if (b.email && b.email !== had.email && this.sql.exec('SELECT 1 FROM people WHERE email = ?', b.email).toArray().length) {
      throw new ApiError(409, 'conflict', `${b.email} is already someone else in People`);
    }
    const fields = { ...(JSON.parse(had.fields) as Record<string, FieldValue>) };
    if (b.fields) {
      const f = checkFieldValues(b.fields, this.fieldDefs());
      if (!f.ok) throw badRequest(f.error);
      for (const [k, v] of Object.entries(f.values)) if (v === null) delete fields[k]; else fields[k] = v;
    }
    // In a patch, an empty string clears the value (unlike an import, §8.4).
    const set = (v: string | undefined, old: string | null) => (v === undefined ? old : v || null);
    this.sql.exec(
      'UPDATE people SET email = ?, name = ?, company = ?, title = ?, phone = ?, website = ?, timezone = ?, avatar_url = ?, notes = ?, stage_id = ?, fields = ?, source = ?, created_at = ?, updated_at = ? WHERE id = ?',
      b.email ?? had.email, b.name ?? had.name, set(b.company, had.company), set(b.title, had.title), set(b.phone, had.phone),
      set(b.website, had.website), set(b.timezone, had.timezone), set(b.avatarUrl, had.avatar_url), set(b.notes, had.notes),
      // A source is never empty: an empty one keeps what is there.
      b.stageId !== undefined ? b.stageId : had.stage_id, JSON.stringify(fields), b.source || had.source, b.createdAt ?? had.created_at, Date.now(), id,
    );
    if (b.optedOut === true && !had.opted_out_at) this.setOptOut(id, true, 'manual');
    if (b.optedOut === false && had.opted_out_at) this.setOptOut(id, false);
    return this.person(id);
  }

  /** Turns a person's opt-out on (with how) or off; true when it changed. */
  setOptOut(id: string, on: boolean, how: OptOutHow = 'manual'): boolean {
    if (on) this.sql.exec('UPDATE people SET opted_out_at = ?, opted_out_how = ?, updated_at = ? WHERE id = ? AND opted_out_at IS NULL', Date.now(), how, Date.now(), id);
    else this.sql.exec('UPDATE people SET opted_out_at = NULL, opted_out_how = NULL, updated_at = ? WHERE id = ? AND opted_out_at IS NOT NULL', Date.now(), id);
    return this.changed() > 0;
  }

  // ---- import (§8) --------------------------------------------------------------------------------------------------

  private importPlan(input: ImportInput) {
    const table = parseCsv(input.csv);
    if (table.length < 2) throw badRequest('csv: the file needs a header row and at least one row of people');
    if (table.length - 1 > MAX_IMPORT_ROWS) throw badRequest(`csv: at most ${MAX_IMPORT_ROWS} rows in one import`);
    const header = table[0]!;
    const width = Math.max(...table.map((r) => r.length));
    while (header.length < width) header.push('');
    const defs = this.fieldDefs();
    let targets: ColumnTarget[];
    if (input.mapping) {
      const m = checkMapping(input.mapping, width, defs);
      if (!m.ok) throw badRequest(m.error);
      targets = m.targets;
    } else targets = guessMapping(header, defs);
    if (defs.length + targets.filter((t) => t === 'new').length > MAX_FIELDS) throw badRequest(`at most ${MAX_FIELDS} extra fields; skip some columns`);
    if (input.listId) this.requireList(input.listId);
    this.requireStage(input.stageId);
    const plan = planImport(table, targets, defs);
    const known = new Set<string>();
    const emails = plan.rows.map((r) => r.email);
    for (let i = 0; i < emails.length; i += 90) {
      const chunk = emails.slice(i, i + 90);
      for (const r of this.sql.exec(`SELECT email FROM people WHERE email IN (${chunk.map(() => '?').join(',')})`, ...chunk).toArray()) known.add(String(r.email));
    }
    const columns = header.map((h, i) => ({ header: h, sample: table.slice(1, 4).map((r) => (r[i] ?? '').slice(0, 80)), target: targets[i]! }));
    const report: ImportReport = {
      columns, added: plan.rows.length - known.size, updated: known.size, skipped: plan.bad.length, duplicates: plan.duplicates,
      bad: plan.bad.slice(0, BAD_ROWS_SHOWN), newFields: plan.newFields,
    };
    return { plan, report };
  }

  private runImport(input: ImportInput, caller: CallerContext): { report: ImportReport; change: Change } {
    const { plan, report } = this.importPlan(input);
    if (!plan.rows.length) throw badRequest('csv: no row has a usable email address; nothing was imported');
    const now = Date.now();
    const base = this.fieldDefs().length;
    plan.newFields.forEach((f, i) => {
      this.sql.exec('INSERT INTO fields (key, label, type, options, position) VALUES (?, ?, ?, ?, ?)', f.key, f.header.slice(0, 80), 'text', '[]', base + i);
    });
    let listId = input.listId;
    if (input.newListName) {
      if (this.lists().length >= MAX_LISTS) throw badRequest(`at most ${MAX_LISTS} lists`);
      listId = newId('l');
      this.sql.exec('INSERT INTO lists (id, name, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', listId, input.newListName, caller.account?.id ?? null, now, now);
    }
    // A created date comes from the file as an ISO time (builtInValue); the store keeps epoch ms.
    const inputs: PersonInput[] = plan.rows.map(({ email, values: { createdAt, optedOut, ...values }, fields }) => ({
      email, ...values, ...(createdAt ? { createdAt: Date.parse(createdAt) } : {}), ...(optedOut === 'true' ? { optedOut: true } : {}), fields,
    }));
    const change = this.upsert(inputs, caller, sourceOf(caller, 'import'), { ...(listId ? { listId } : {}), ...(input.stageId ? { stageId: input.stageId } : {}), stageFor: input.stageFor ?? 'new' });
    const done: ImportReport = { ...report, added: change.added.length, updated: change.updated.length, ...(listId ? { listId } : {}), at: iso(now) };
    this.setState('last_import', JSON.stringify(done));
    return { report: done, change };
  }

  private exportCsv(listId: string | undefined): string {
    if (listId) this.requireList(listId);
    const defs = this.fieldDefs();
    const stageName = new Map(this.stages().map((s) => [s.id, s.name]));
    const listName = new Map(this.lists().map((l) => [l.id, l.name]));
    const rows = (listId
      ? this.sql.exec('SELECT * FROM people WHERE id IN (SELECT person_id FROM list_members WHERE list_id = ?) ORDER BY name COLLATE NOCASE, id', listId)
      : this.sql.exec('SELECT * FROM people ORDER BY name COLLATE NOCASE, id')).toArray() as unknown as PersonRow[];
    const lists = this.listsOf(rows.map((r) => r.id));
    const head = ['Email', 'Name', 'Company', 'Title', 'Phone', 'Website', 'Timezone', 'Avatar URL', 'Notes', 'Stage', 'Lists', ...defs.map((d) => d.label), 'Source', 'Created', 'Updated', 'Opted out'];
    const lines = [head.map(csvCell).join(',')];
    for (const r of rows) {
      const fields = JSON.parse(r.fields) as Record<string, FieldValue>;
      lines.push([
        r.email, r.name, r.company ?? '', r.title ?? '', r.phone ?? '', r.website ?? '', r.timezone ?? '', r.avatar_url ?? '', r.notes ?? '', r.stage_id ? stageName.get(r.stage_id) ?? '' : '',
        (lists.get(r.id) ?? []).map((l) => listName.get(l) ?? '').filter(Boolean).join('; '),
        ...defs.map((d) => (fields[d.key] === undefined || fields[d.key] === null ? '' : String(fields[d.key]))), r.source, iso(r.created_at), iso(r.updated_at), r.opted_out_at ? 'yes' : '',
      ].map(csvCell).join(','));
    }
    return `${lines.join('\r\n')}\r\n`;
  }

  // ---- stages and fields (admins, §3.2–§3.3) -------------------------------------------------------------------------

  private putStages(b: z.infer<typeof StagesBody>): StageDTO[] {
    const had = this.stageIds();
    const kept = new Set(b.stages.map((s) => s.id).filter((id): id is string => !!id));
    for (const id of kept) if (!had.has(id)) throw badRequest(`stages: no such stage ${id}; leave id out for a new stage`);
    if (kept.size !== b.stages.filter((s) => s.id).length) throw badRequest('stages: a stage is listed twice');
    const names = b.stages.map((s) => s.name.toLowerCase());
    if (new Set(names).size !== names.length) throw badRequest('stages: two stages have the same name');
    for (const [from, to] of Object.entries(b.moves ?? {})) {
      if (!had.has(from) || kept.has(from)) throw badRequest(`moves: ${from} is not a stage being deleted`);
      if (to && !kept.has(to)) throw badRequest(`moves: ${to} is not a stage that stays`);
    }
    this.ctx.storage.transactionSync(() => {
      for (const id of had) {
        if (kept.has(id)) continue;
        this.sql.exec('UPDATE people SET stage_id = ? WHERE stage_id = ?', b.moves?.[id] ?? null, id);
        this.sql.exec('DELETE FROM stages WHERE id = ?', id);
      }
      b.stages.forEach((s, i) => {
        if (s.id) this.sql.exec('UPDATE stages SET name = ?, position = ?, color = ? WHERE id = ?', s.name, i, s.color ?? null, s.id);
        else this.sql.exec('INSERT INTO stages (id, name, position, color) VALUES (?, ?, ?, ?)', newId('s'), s.name, i, s.color ?? null);
      });
    });
    return this.stages();
  }

  private putFields(b: z.infer<typeof FieldsBody>): FieldDef[] {
    const had = new Map(this.fieldDefs().map((d) => [d.key, d]));
    const taken = [...had.keys()];
    const next: FieldDef[] = b.fields.map((f) => {
      if (f.type === 'choice' && !f.options?.length) throw badRequest(`fields: ${f.label} is a choice and needs options`);
      if (f.key) {
        const old = had.get(f.key);
        if (!old) throw badRequest(`fields: no such field ${f.key}; leave key out for a new field`);
        if (old.type !== f.type) throw badRequest(`fields: ${f.label} cannot change type (${old.type} → ${f.type}); make a new field instead`);
        return { key: f.key, label: f.label, type: f.type, ...(f.options ? { options: f.options } : {}) };
      }
      const key = keyOf(f.label, taken);
      taken.push(key);
      return { key, label: f.label, type: f.type, ...(f.options ? { options: f.options } : {}) };
    });
    const keys = next.map((f) => f.key);
    if (new Set(keys).size !== keys.length) throw badRequest('fields: a field is listed twice');
    const gone = [...had.keys()].filter((k) => !keys.includes(k));
    this.ctx.storage.transactionSync(() => {
      for (const k of gone) {
        this.sql.exec('DELETE FROM fields WHERE key = ?', k);
        // Keys are made by keyOf: lower-case letters, digits and `_`, so they are safe in a JSON path.
        this.sql.exec("UPDATE people SET fields = json_remove(fields, '$.' || ?) WHERE json_type(fields, '$.' || ?) IS NOT NULL", k, k);
      }
      next.forEach((f, i) => this.sql.exec(
        'INSERT INTO fields (key, label, type, options, position) VALUES (?, ?, ?, ?, ?) ON CONFLICT (key) DO UPDATE SET label = excluded.label, options = excluded.options, position = excluded.position',
        f.key, f.label, f.type, JSON.stringify(f.options ?? []), i,
      ));
    });
    return this.fieldDefs();
  }

  // ---- the routes ---------------------------------------------------------------------------------------------------

  private routes(): void {
    const app = this.app;
    const caller = (c: Context<{ Bindings: Bindings }>) => c.env.caller!;
    const admin = (c: Context<{ Bindings: Bindings }>, what = 'change the stages and extra fields') => {
      if (!isAdmin(caller(c))) throw forbidden(`only the organization's owners and admins ${what}`);
    };
    app.onError((err) => {
      if (err instanceof ApiError) return Response.json({ error: { code: err.code, message: err.message } }, { status: err.statusCode });
      console.error(`[people] ${(err as Error).stack ?? err}`);
      return Response.json({ error: { code: 'internal', message: 'internal error' } }, { status: 500 });
    });

    // The static paths first, so `:id` never swallows them.
    app.get('/v1/people/lists', (c) => c.json({ lists: this.lists(), total: this.count() }));
    app.post('/v1/people/lists', async (c) => {
      const b = parse(ListInput, await json(c));
      if (this.lists().length >= MAX_LISTS) throw badRequest(`at most ${MAX_LISTS} lists`);
      const id = newId('l'), now = Date.now();
      this.sql.exec('INSERT INTO lists (id, name, description, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)', id, b.name, b.description || null, caller(c).account?.id ?? null, now, now);
      await this.publishLists(caller(c), id, 'created');
      return c.json({ list: this.lists().find((l) => l.id === id) }, 201);
    });
    app.patch('/v1/people/lists/:id', async (c) => {
      const id = c.req.param('id');
      this.requireList(id);
      const b = parse(ListPatch, await json(c));
      if (b.name !== undefined) this.sql.exec('UPDATE lists SET name = ?, updated_at = ? WHERE id = ?', b.name, Date.now(), id);
      if (b.description !== undefined) this.sql.exec('UPDATE lists SET description = ?, updated_at = ? WHERE id = ?', b.description || null, Date.now(), id);
      await this.publishLists(caller(c), id, 'renamed');
      return c.json({ list: this.lists().find((l) => l.id === id) });
    });
    app.delete('/v1/people/lists/:id', async (c) => {
      const id = c.req.param('id');
      this.requireList(id);
      // The people stay (§3.1): only the group goes.
      this.sql.exec('DELETE FROM list_members WHERE list_id = ?', id);
      this.sql.exec('DELETE FROM lists WHERE id = ?', id);
      await this.publishLists(caller(c), id, 'deleted');
      return c.json({ ok: true });
    });
    app.post('/v1/people/lists/:id/members', async (c) => {
      const id = c.req.param('id');
      this.requireList(id);
      const added = this.addMembers(id, parse(MembersBody, await json(c)).ids, caller(c).account?.id ?? null);
      if (added) await this.publishLists(caller(c), id, 'members');
      return c.json({ added });
    });
    app.delete('/v1/people/lists/:id/members', async (c) => {
      const id = c.req.param('id');
      this.requireList(id);
      const removed = this.removeMembers(id, parse(MembersBody, await json(c)).ids);
      if (removed) await this.publishLists(caller(c), id, 'members');
      return c.json({ removed });
    });

    app.get('/v1/people/stages', (c) => c.json({ stages: this.stages() }));
    app.put('/v1/people/stages', async (c) => {
      admin(c);
      return c.json({ stages: this.putStages(parse(StagesBody, await json(c))) });
    });
    app.get('/v1/people/fields', (c) => c.json({ fields: this.fieldDefs() }));
    app.put('/v1/people/fields', async (c) => {
      admin(c);
      return c.json({ fields: this.putFields(parse(FieldsBody, await json(c))) });
    });

    app.post('/v1/people/import/preview', async (c) => c.json(this.importPlan(parse(ImportBody, await json(c))).report));
    app.post('/v1/people/import', async (c) => {
      const { report, change } = this.runImport(parse(ImportBody, await json(c)), caller(c));
      await this.publishPeople(caller(c), change);
      if (report.listId) await this.publishLists(caller(c), report.listId, 'members');
      return c.json(report);
    });
    app.get('/v1/people/import/last', (c) => {
      const last = this.state('last_import');
      return c.json({ report: last ? JSON.parse(last) as ImportReport : null });
    });
    app.get('/v1/people/export', (c) => {
      const list = c.req.query('list') || undefined;
      const name = list ? (this.lists().find((l) => l.id === list)?.name ?? 'list') : 'people';
      return new Response(this.exportCsv(list), {
        headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${name.replace(/[^A-Za-z0-9 _-]/g, '').trim() || 'people'}.csv"` },
      });
    });

    app.post('/v1/people/bulk', async (c) => {
      const b = parse(BulkBody, await json(c));
      const who = caller(c);
      if (b.action === 'delete') {
        const deleted = this.deletePeople(b.ids);
        await this.publishPeople(who, { added: [], updated: [], deleted });
        return c.json({ changed: deleted.length });
      }
      if (b.action === 'set_stage') {
        this.requireStage(b.stageId);
        const now = Date.now();
        const updated = b.ids.filter((id) => {
          this.sql.exec('UPDATE people SET stage_id = ?, updated_at = ? WHERE id = ?', b.stageId, now, id);
          return this.changed() > 0;
        });
        await this.publishPeople(who, { added: [], updated, deleted: [] });
        return c.json({ changed: updated.length });
      }
      this.requireList(b.listId);
      const n = b.action === 'add_to_list' ? this.addMembers(b.listId, b.ids, who.account?.id ?? null) : this.removeMembers(b.listId, b.ids);
      if (n) await this.publishLists(who, b.listId, 'members');
      return c.json({ changed: n });
    });

    // Newsletters (§13): owners and admins compose and send; every member sees what was sent.
    app.get('/v1/people/newsletters', (c) => c.json({ newsletters: this.newsletters(c.req.query('list') || undefined) }));
    app.post('/v1/people/newsletters/preview', async (c) => {
      admin(c, 'email a list');
      const b = parse(PreviewBody, await json(c));
      const who = caller(c);
      const listName = b.listId ? this.listName(b.listId) : 'example';
      const counts = b.listId ? this.audience(b.listId) : { eligible: 0, optedOut: 0 };
      return c.json({
        html: renderEmailHtml({ markdown: b.markdown, footer: footerFor(b.fromName ?? senderName(who), listName), footerLink: { text: 'Unsubscribe', url: `${new URL(c.req.url).origin}/v1/unsubscribe/preview` } }),
        recipients: counts.eligible, optedOut: counts.optedOut,
      });
    });
    app.post('/v1/people/newsletters/test', async (c) => {
      admin(c, 'email a list');
      const b = parse(TestBody, await json(c));
      const who = caller(c);
      const to = who.user?.email || who.account?.address || who.account?.linkedAddress;
      if (!to) throw badRequest('your account has no address to send a test to');
      const key = `newsletter_test:${who.account?.id}`;
      if (Date.now() - Number(this.state(key) ?? 0) < TEST_GAP_MS) throw new ApiError(429, 'rate_limited', 'one test email every 15 seconds');
      this.setState(key, String(Date.now()));
      const origin = new URL(c.req.url).origin;
      const mail = newsletterMail({ subject: `[Test] ${b.subject}`, markdown: b.markdown, fromName: b.fromName ?? senderName(who), replyTo: replyTo(who), listName: b.listId ? this.listName(b.listId) : 'example' },
        renderMarkdown(b.markdown), to, `${origin}/v1/unsubscribe/preview`);
      await sendMail(this.env, mail);
      return c.json({ sentTo: to });
    });
    app.post('/v1/people/newsletters', async (c) => {
      admin(c, 'email a list');
      const b = parse(SendBody, await json(c));
      const n = await this.startNewsletter(b, caller(c), new URL(c.req.url).origin);
      return c.json({ newsletter: n }, 202);
    });
    app.get('/v1/people/newsletters/:id', (c) => c.json({ newsletter: this.newsletter(c.req.param('id'), true) }));
    app.post('/v1/people/newsletters/:id/cancel', (c) => {
      admin(c, 'stop a send');
      const id = c.req.param('id');
      this.newsletter(id);
      this.sql.exec("UPDATE newsletter_recipients SET status = 'skipped', error = 'cancelled' WHERE newsletter_id = ? AND status = 'pending'", id);
      this.sql.exec("UPDATE newsletters SET status = 'cancelled', finished_at = ? WHERE id = ? AND status = 'sending'", Date.now(), id);
      this.countNewsletter(id);
      return c.json({ newsletter: this.newsletter(id) });
    });
    app.post('/v1/people/newsletter-images', async (c) => {
      admin(c, 'email a list');
      const type = (c.req.header('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
      const ext = IMAGE_TYPES[type];
      if (!ext) throw new ApiError(400, 'unsupported_image', 'that image type cannot be shown in an email; use PNG, JPEG, GIF or WebP');
      const bytes = await c.req.arrayBuffer();
      if (bytes.byteLength > IMAGE_MAX_BYTES) throw new ApiError(400, 'image_too_large', `email images are at most ${IMAGE_MAX_BYTES / 1024 / 1024} MB`);
      if (!this.env.BLOBS) throw new ApiError(503, 'unavailable', 'image storage is not available here');
      const org = this.state('organization_id')!;
      const token = `${[...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, '0')).join('')}.${ext}`;
      await this.env.BLOBS.put(newsletterImageKey(org, token), bytes, { httpMetadata: { contentType: type, cacheControl: 'public, max-age=31536000, immutable' } });
      return c.json({ url: `${new URL(c.req.url).origin}/v1/newsletter-images/${encodeURIComponent(org)}/${token}` }, 201);
    });

    app.get('/v1/people', (c) => c.json(this.page(c.req.query())));
    app.post('/v1/people', async (c) => {
      const b = parse(AddPeopleBody, await json(c));
      const who = caller(c);
      const many = 'people' in b;
      const inputs = many ? b.people : [(({ listId: _l, ...p }) => p)(b)];
      const change = this.upsert(inputs, who, sourceOf(who, 'manual'), { ...(b.listId ? { listId: b.listId } : {}), ...(many && b.stageId ? { stageId: b.stageId } : {}) });
      await this.publishPeople(who, change);
      if (b.listId) await this.publishLists(who, b.listId, 'members');
      if (!many) {
        const id = change.ids[0]!;
        return c.json({ person: this.person(id), created: change.added.includes(id) }, change.added.length ? 201 : 200);
      }
      const byId = new Map(change.ids.map((id) => [id, this.person(id)]));
      return c.json({ added: change.added.map((id) => byId.get(id)!), updated: change.updated.map((id) => byId.get(id)!) }, change.added.length ? 201 : 200);
    });
    app.get('/v1/people/:id', (c) => c.json({ person: this.person(c.req.param('id')) }));
    app.patch('/v1/people/:id', async (c) => {
      const person = this.patch(c.req.param('id'), parse(PersonPatch, await json(c)), caller(c));
      await this.publishPeople(caller(c), { added: [], updated: [person.id], deleted: [] });
      return c.json({ person });
    });
    app.delete('/v1/people/:id', async (c) => {
      const deleted = this.deletePeople([c.req.param('id')]);
      if (!deleted.length) throw notFound('person');
      await this.publishPeople(caller(c), { added: [], updated: [], deleted });
      return c.json({ ok: true });
    });
  }

  // ---- newsletters (§13) --------------------------------------------------------------------------------------------

  private listName(id: string): string {
    const r = this.sql.exec('SELECT name FROM lists WHERE id = ?', id).toArray()[0];
    if (!r) throw notFound('list');
    return String(r.name);
  }

  /** Who on a list can be emailed now, and how many are skipped because they opted out. */
  private audience(listId: string): { eligible: number; optedOut: number } {
    const r = this.sql.exec(`SELECT SUM(p.opted_out_at IS NULL) AS eligible, SUM(p.opted_out_at IS NOT NULL) AS out
      FROM list_members m JOIN people p ON p.id = m.person_id WHERE m.list_id = ?`, listId).toArray()[0];
    return { eligible: Number(r?.eligible ?? 0), optedOut: Number(r?.out ?? 0) };
  }

  private toNewsletter(r: Record<string, unknown>, withBody = false): NewsletterDTO {
    const pending = Number(this.sql.exec("SELECT COUNT(*) AS n FROM newsletter_recipients WHERE newsletter_id = ? AND status = 'pending'", r.id as string).toArray()[0]?.n ?? 0);
    return {
      id: String(r.id), listId: String(r.list_id), listName: String(r.list_name), subject: String(r.subject), fromName: String(r.from_name),
      status: r.status as NewsletterStatus, total: Number(r.total), sent: Number(r.sent), failed: Number(r.failed), skipped: Number(r.skipped), pending,
      ...(r.error ? { error: String(r.error) } : {}), createdBy: (r.created_by as string | null) ?? null, createdAt: iso(Number(r.created_at)),
      ...(r.finished_at ? { finishedAt: iso(Number(r.finished_at)) } : {}), ...(withBody ? { markdown: String(r.markdown) } : {}),
    };
  }

  private newsletter(id: string, withBody = false): NewsletterDTO {
    const r = this.sql.exec('SELECT * FROM newsletters WHERE id = ?', id).toArray()[0];
    if (!r) throw notFound('newsletter');
    return this.toNewsletter(r, withBody);
  }

  private newsletters(listId?: string): NewsletterDTO[] {
    const rows = listId
      ? this.sql.exec('SELECT * FROM newsletters WHERE list_id = ? ORDER BY created_at DESC LIMIT 50', listId).toArray()
      : this.sql.exec('SELECT * FROM newsletters ORDER BY created_at DESC LIMIT 50').toArray();
    return rows.map((r) => this.toNewsletter(r));
  }

  /** The counts of a newsletter from its recipients' rows; finished when none is pending. */
  private countNewsletter(id: string): void {
    const c = this.sql.exec(`SELECT SUM(status = 'sent') AS sent, SUM(status = 'failed') AS failed, SUM(status = 'skipped') AS skipped,
      SUM(status = 'pending') AS pending FROM newsletter_recipients WHERE newsletter_id = ?`, id).toArray()[0];
    this.sql.exec('UPDATE newsletters SET sent = ?, failed = ?, skipped = ? WHERE id = ?', Number(c?.sent ?? 0), Number(c?.failed ?? 0), Number(c?.skipped ?? 0), id);
    if (!Number(c?.pending ?? 0)) this.sql.exec("UPDATE newsletters SET status = 'sent', error = NULL, finished_at = ? WHERE id = ? AND status = 'sending'", Date.now(), id);
  }

  /** The secret the organization's unsubscribe links are signed with, made the first time. */
  private unsubscribeSecret(): string {
    let s = this.state('unsubscribe_secret');
    if (!s) { s = newSecret(); this.setState('unsubscribe_secret', s); }
    return s;
  }

  /**
   * Records a newsletter and one row per person on the list who has not opted out, then starts the alarm that sends
   * them. Refused when the list was emailed a moment ago (a double click) or nobody on it can be emailed.
   */
  private async startNewsletter(b: { listId: string; subject: string; markdown: string; fromName?: string }, who: CallerContext, origin: string): Promise<NewsletterDTO> {
    const listName = this.listName(b.listId);
    const now = Date.now();
    const recent = this.sql.exec('SELECT 1 FROM newsletters WHERE list_id = ? AND created_at > ?', b.listId, now - RESEND_GAP_MS).toArray();
    if (recent.length) throw new ApiError(429, 'rate_limited', 'this list was emailed a moment ago; wait two minutes before sending to it again');
    const people = this.sql.exec(`SELECT p.id, p.email, p.opted_out_at FROM list_members m JOIN people p ON p.id = m.person_id WHERE m.list_id = ?`, b.listId).toArray();
    const eligible = people.filter((p) => p.opted_out_at === null);
    if (!eligible.length) throw badRequest(people.length ? 'everyone on this list has opted out of email' : 'nobody is on this list yet');
    const id = newId('n');
    this.unsubscribeSecret();
    this.ctx.storage.transactionSync(() => {
      this.sql.exec(`INSERT INTO newsletters (id, list_id, list_name, subject, markdown, from_name, reply_to, base_url, status, total, skipped, created_by, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'sending', ?, ?, ?, ?)`, id, b.listId, listName, b.subject, b.markdown, b.fromName ?? senderName(who), replyTo(who), origin,
        people.length, people.length - eligible.length, who.account?.id ?? null, now);
      for (const p of people) {
        this.sql.exec('INSERT INTO newsletter_recipients (newsletter_id, person_id, email, status, error) VALUES (?, ?, ?, ?, ?)',
          id, String(p.id), String(p.email), p.opted_out_at === null ? 'pending' : 'skipped', p.opted_out_at === null ? null : 'opted out');
      }
    });
    await this.ctx.storage.setAlarm(now);
    console.log(`[people] newsletter ${id} to list ${b.listId}: ${eligible.length} to send, ${people.length - eligible.length} opted out`);
    return this.newsletter(id);
  }

  /** Sends the next batch of pending newsletter emails, then sets the alarm again while any are left. */
  override async alarm(): Promise<void> {
    await this.sendBatch();
  }

  /** One batch (§13): each person checked again just before their email; a hard bounce opts them out. */
  async sendBatch(): Promise<{ sent: number; later: boolean }> {
    const org = this.state('organization_id');
    const rows = this.sql.exec(`SELECT r.newsletter_id, r.person_id, r.email FROM newsletter_recipients r JOIN newsletters n ON n.id = r.newsletter_id
      WHERE r.status = 'pending' AND n.status = 'sending' ORDER BY n.created_at, r.rowid LIMIT ?`, BATCH).toArray();
    if (!rows.length || !org) {
      for (const n of this.sql.exec("SELECT id FROM newsletters WHERE status = 'sending'").toArray()) this.countNewsletter(String(n.id));
      return { sent: 0, later: false };
    }
    const secret = this.unsubscribeSecret();
    const bodies = new Map<string, { n: Record<string, unknown>; html: string }>();
    const touched = new Set<string>();
    let sent = 0, later = false;
    for (const r of rows) {
      const nid = String(r.newsletter_id), pid = String(r.person_id);
      touched.add(nid);
      let b = bodies.get(nid);
      if (!b) {
        const n = this.sql.exec('SELECT * FROM newsletters WHERE id = ?', nid).toArray()[0]!;
        b = { n, html: renderMarkdown(String(n.markdown)) };
        bodies.set(nid, b);
      }
      const person = this.personRow(pid);
      if (!person || person.opted_out_at) {
        this.sql.exec("UPDATE newsletter_recipients SET status = 'skipped', error = ?, at = ? WHERE newsletter_id = ? AND person_id = ?", person ? 'opted out' : 'deleted', Date.now(), nid, pid);
        continue;
      }
      const url = unsubscribeUrl(String(b.n.base_url), org, pid, await signUnsubscribe(secret, org, pid));
      const mail = newsletterMail({ subject: String(b.n.subject), markdown: String(b.n.markdown), fromName: String(b.n.from_name), replyTo: (b.n.reply_to as string | null) ?? null, listName: String(b.n.list_name) },
        b.html, person.email, url);
      try {
        const result = await sendMail(this.env, mail);
        if (result.permanentBounces.some((a) => a.toLowerCase() === person.email)) {
          this.setOptOut(pid, true, 'bounce');
          this.sql.exec("UPDATE newsletter_recipients SET status = 'failed', error = 'bounced', at = ? WHERE newsletter_id = ? AND person_id = ?", Date.now(), nid, pid);
        } else {
          this.sql.exec("UPDATE newsletter_recipients SET status = 'sent', error = NULL, at = ? WHERE newsletter_id = ? AND person_id = ?", Date.now(), nid, pid);
          sent++;
        }
      } catch (err) {
        if (err instanceof MailError && err.later) {
          // Not now: the rest stay pending, and the newsletter says why it waits.
          this.sql.exec('UPDATE newsletters SET error = ? WHERE id = ?', `Waiting: ${err.message.slice(0, 200)}`, nid);
          later = true;
          break;
        }
        this.sql.exec("UPDATE newsletter_recipients SET status = 'failed', error = ?, at = ? WHERE newsletter_id = ? AND person_id = ?", (err as Error).message.slice(0, 300), Date.now(), nid, pid);
      }
    }
    for (const nid of touched) {
      if (!later) this.sql.exec('UPDATE newsletters SET error = NULL WHERE id = ?', nid);
      this.countNewsletter(nid);
    }
    const left = Number(this.sql.exec(`SELECT COUNT(*) AS n FROM newsletter_recipients r JOIN newsletters n ON n.id = r.newsletter_id
      WHERE r.status = 'pending' AND n.status = 'sending'`).toArray()[0]?.n ?? 0);
    if (left) await this.ctx.storage.setAlarm(Date.now() + (later ? LATER_MS : BATCH_PAUSE_MS));
    return { sent, later };
  }

  /**
   * The unsubscribe link (§13), from the Worker's public route: whether the signature is the person's, their address,
   * and with `confirm` their opt-out turned on. A test email's link (`preview`) never reaches here.
   */
  async unsubscribe(org: string, personId: string, sig: string, confirm: boolean): Promise<{ ok: false } | { ok: true; email: string; done: boolean }> {
    const secret = this.state('unsubscribe_secret');
    if (!secret || this.state('organization_id') !== org || !(await verifyUnsubscribe(secret, org, personId, sig))) return { ok: false };
    const person = this.personRow(personId);
    if (!person) return { ok: false };
    if (!confirm) return { ok: true, email: person.email, done: !!person.opted_out_at };
    if (this.setOptOut(personId, true, 'unsubscribe')) {
      console.log(`[people] ${personId} unsubscribed`);
      await this.publish({ account: null } as unknown as CallerContext, 'people.changed', { kind: 'person', id: personId },
        { added: [], updated: [personId], deleted: [], counts: { added: 0, updated: 1, deleted: 0 }, unsubscribed: true });
    }
    return { ok: true, email: person.email, done: true };
  }

  // ---- events (§9) --------------------------------------------------------------------------------------------------

  private async publish(caller: CallerContext, type: string, ref: { kind: string; id: string }, data: Record<string, unknown>): Promise<void> {
    const ns = this.env.EVENTS, org = this.state('organization_id');
    if (!ns || !org) return;
    try {
      await ns.get(ns.idFromName(org)).publish({
        type, organizationId: org, actor: caller.account?.id ?? null,
        ...(caller.via ? { via: caller.via } : {}), ...(caller.invokedBy ? { invokedBy: caller.invokedBy } : {}),
        ref: { organizationId: org, app: 'people', kind: ref.kind, id: ref.id },
        audience: 'org', ts: new Date().toISOString(), data,
      });
    } catch (err) {
      console.error(`[people] ${type}: ${(err as Error).message.slice(0, 200)}`);
    }
  }

  /** `people.changed`: the ids (at most 500 of each) and the counts. A write that changed nothing publishes nothing. */
  private async publishPeople(caller: CallerContext, change: Change): Promise<void> {
    const n = change.added.length + change.updated.length + change.deleted.length;
    if (!n) return;
    const first = change.added[0] ?? change.updated[0] ?? change.deleted[0]!;
    await this.publish(caller, 'people.changed', { kind: n === 1 ? 'person' : 'people', id: n === 1 ? first : crypto.randomUUID() }, {
      added: change.added.slice(0, 500), updated: change.updated.slice(0, 500), deleted: change.deleted.slice(0, 500),
      counts: { added: change.added.length, updated: change.updated.length, deleted: change.deleted.length },
    });
  }

  private async publishLists(caller: CallerContext, listId: string, change: 'created' | 'renamed' | 'deleted' | 'members'): Promise<void> {
    const name = this.sql.exec('SELECT name FROM lists WHERE id = ?', listId).toArray()[0]?.name;
    await this.publish(caller, 'people.lists.changed', { kind: 'list', id: listId }, { change, listId, ...(name ? { name: String(name) } : {}) });
  }
}
