// People (docs/specs/people.md): the pure parts, kept apart from the object so they test without one. The input checks,
// the extra fields' values, a CSV reader, the column guesses and the import plan.
import { z } from 'zod';

// ---- limits (§3.4) ------------------------------------------------------------------------------------------------------

export const MAX_PEOPLE = 100_000;
export const MAX_LISTS = 500;
export const MAX_STAGES = 20;
export const MAX_FIELDS = 50;
export const PAGE_LIMIT = 200;
export const MAX_BATCH = 500;
export const MAX_IDS = 1000;
export const MAX_IMPORT_ROWS = 10_000;
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
/** How many bad rows a preview or a report lists; the count covers them all. */
export const BAD_ROWS_SHOWN = 50;

export const DEFAULT_STAGES = ['Lead', 'Prospect', 'Customer'] as const;

// ---- the built-in fields --------------------------------------------------------------------------------------------

/** The fields every person has, as an import maps columns to them. `name` and `email` are fixed (§3.3). */
export const BUILT_IN = ['email', 'name', 'company', 'title', 'phone', 'website', 'timezone', 'avatarUrl', 'source', 'createdAt', 'optedOut', 'notes'] as const;

/** A yes or no written in a spreadsheet cell, or null when it is neither. */
export function yesNo(s: string): boolean | null {
  const t = s.trim().toLowerCase();
  if (['yes', 'y', 'true', '1', 'x', 'opted out', 'unsubscribed', 'out'].includes(t)) return true;
  if (['no', 'n', 'false', '0', '', 'subscribed', 'in'].includes(t)) return false;
  return null;
}

/** How long a source may be: a short label (`website`, `conference`, `import`). */
export const MAX_SOURCE = 60;

/**
 * A date and time someone wrote (an ISO time, `2026-08-19`, `8/19/2026`, or anything Date reads) as epoch ms; null when
 * it is not one, or before 1970, or more than a day ahead (a creation date is never in the future).
 */
export function dateTime(s: string, now = Date.now()): number | null {
  const t = s.trim();
  if (!t || t.length > 40) return null;
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
  const ms = us ? Date.parse(`${us[3]}-${us[1]!.padStart(2, '0')}-${us[2]!.padStart(2, '0')}T00:00:00Z`)
    : /^\d{4}-\d{2}-\d{2}$/.test(t) ? Date.parse(`${t}T00:00:00Z`) : Date.parse(t);
  return Number.isFinite(ms) && ms >= 0 && ms <= now + 86_400_000 ? ms : null;
}
export type BuiltIn = (typeof BUILT_IN)[number];

/** A web address as stored: http or https, a bare `example.com` given https; null when it is not one. */
export function webAddress(s: string): string | null {
  const t = s.trim();
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(t) ? t : /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(t) ? `https://${t}` : t;
  if (!/^https?:\/\/[^\s/]+\.[^\s]*$|^https?:\/\/localhost(:\d+)?(\/\S*)?$/i.test(withScheme) || withScheme.length > 2000) return null;
  try { return new URL(withScheme).toString(); } catch { return null; }
}

/** A time zone as stored: its IANA name (`America/Los_Angeles`, `UTC`), as the runtime spells it; null when it is not one. */
export function timeZone(s: string): string | null {
  const t = s.trim();
  if (!t || t.length > 64) return null;
  try { return new Intl.DateTimeFormat('en-US', { timeZone: t }).resolvedOptions().timeZone; } catch { return null; }
}

/** A built-in value checked and cleaned: website and avatar URL are web addresses, timezone an IANA name; null: refused. */
export function builtInValue(field: Exclude<BuiltIn, 'email'>, raw: string): string | null {
  const v = raw.trim();
  switch (field) {
    case 'website':
    case 'avatarUrl': return webAddress(v);
    case 'timezone': return timeZone(v);
    case 'source': return v.slice(0, MAX_SOURCE) || null;
    case 'createdAt': { const ms = dateTime(v); return ms === null ? null : new Date(ms).toISOString(); }
    case 'optedOut': { const b = yesNo(v); return b === null ? null : String(b); }
    case 'notes': return v.slice(0, 10_000);
    case 'phone': return v.slice(0, 60);
    default: return v.slice(0, 200);
  }
}

const BUILT_IN_PROBLEM: Partial<Record<BuiltIn, string>> = {
  website: 'not a web address',
  avatarUrl: 'not a web address (http or https)',
  timezone: 'not a time zone (write it as America/New_York, Europe/London or UTC)',
  createdAt: 'not a date in the past (write it as 2026-08-19 or 2026-08-19T15:05:00Z)',
  optedOut: 'not a yes or no',
};

const Email = z.string().trim().toLowerCase().email().max(320);
const text = (max: number) => z.string().trim().max(max);

export const FIELD_TYPES = ['text', 'number', 'date', 'url', 'choice'] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

/** An extra field as the organization defines it. */
export interface FieldDef { key: string; label: string; type: FieldType; options?: string[] }

/** A value for an extra field: a string for text, url, date and choice, a number for number; null clears it. */
export type FieldValue = string | number | null;

/** The values of the extra fields, checked against their definitions: the clean values, or the first problem. */
export function checkFieldValues(values: Record<string, unknown>, defs: FieldDef[]): { ok: true; values: Record<string, FieldValue> } | { ok: false; error: string } {
  const byKey = new Map(defs.map((d) => [d.key, d]));
  const out: Record<string, FieldValue> = {};
  for (const [key, raw] of Object.entries(values)) {
    const def = byKey.get(key);
    if (!def) return { ok: false, error: `fields.${key}: no such field (the organization's extra fields are listed by GET /v1/people/fields)` };
    if (raw === null || raw === '') { out[key] = null; continue; }
    const v = fieldValue(def, raw);
    if (v === undefined) return { ok: false, error: `fields.${key}: ${describeType(def)}` };
    out[key] = v;
  }
  return { ok: true, values: out };
}

function describeType(def: FieldDef): string {
  switch (def.type) {
    case 'number': return 'not a number';
    case 'date': return 'not a date (write it as YYYY-MM-DD)';
    case 'url': return 'not a web address (http or https)';
    case 'choice': return `not one of ${(def.options ?? []).join(', ')}`;
    default: return 'too long (at most 2000 characters)';
  }
}

/** One value for a field, as stored, or undefined when it is not one. */
export function fieldValue(def: FieldDef, raw: unknown): FieldValue | undefined {
  const s = typeof raw === 'number' ? String(raw) : typeof raw === 'string' ? raw.trim() : undefined;
  if (s === undefined) return undefined;
  switch (def.type) {
    case 'number': {
      const n = Number(s.replace(/,/g, ''));
      return s !== '' && Number.isFinite(n) ? n : undefined;
    }
    case 'date': {
      const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s) ? s : dateOf(s);
      return d && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) ? d : undefined;
    }
    case 'url':
      return /^https?:\/\/\S+$/i.test(s) && s.length <= 2000 ? s : undefined;
    case 'choice': {
      const hit = (def.options ?? []).find((o) => o.toLowerCase() === s.toLowerCase());
      return hit;
    }
    default:
      return s.length <= 2000 ? s : undefined;
  }
}

/** A date written another common way (`3/14/2026`, `14 Mar 2026`) as YYYY-MM-DD, or null. */
function dateOf(s: string): string | null {
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (us) return `${us[3]}-${us[1]!.padStart(2, '0')}-${us[2]!.padStart(2, '0')}`;
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : new Date(t).toISOString().slice(0, 10);
}

/** A key for a new field, from its label: lower-case words joined by `_`, unique among `taken`. */
export function keyOf(label: string, taken: Iterable<string>): string {
  const base = label.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'field';
  const used = new Set(taken);
  for (const b of BUILT_IN) used.add(b);
  let key = base, n = 2;
  while (used.has(key)) key = `${base}_${n++}`;
  return key;
}

// ---- request bodies ------------------------------------------------------------------------------------------------

/** A website, timezone or avatar URL: checked and cleaned (builtInValue); an empty string stays empty, to clear it. */
function checked(field: 'website' | 'timezone' | 'avatarUrl') {
  return z.string().max(2000).transform((s, ctx) => {
    if (!s.trim()) return '';
    const v = builtInValue(field, s);
    if (v === null) { ctx.addIssue({ code: 'custom', message: BUILT_IN_PROBLEM[field]! }); return z.NEVER; }
    return v;
  });
}

export const PersonInput = z.object({
  email: Email,
  name: text(200).optional(),
  company: text(200).optional(),
  title: text(200).optional(),
  phone: text(60).optional(),
  website: checked('website').optional(),
  timezone: checked('timezone').optional(),
  avatarUrl: checked('avatarUrl').optional(),
  /** Where they came from, in a word or two; left out, the write's own (manual, import, agent, app:<name>). */
  source: text(MAX_SOURCE).optional(),
  /** When they were first known (a date or an ISO time), for a person brought from another system; left out, now. */
  createdAt: z.string().max(40).transform((s, ctx) => {
    const ms = dateTime(s);
    if (ms === null) { ctx.addIssue({ code: 'custom', message: BUILT_IN_PROBLEM.createdAt! }); return z.NEVER; }
    return ms;
  }).optional(),
  notes: z.string().max(10_000).optional(),
  /** Opted out of email (§13): true turns it on. An add or import never turns it off; a patch by an admin may. */
  optedOut: z.boolean().optional(),
  stageId: z.string().max(40).nullable().optional(),
  fields: z.record(z.string(), z.union([z.string().max(2000), z.number(), z.null()])).optional(),
}).strict();
export type PersonInput = z.infer<typeof PersonInput>;

export const PersonPatch = PersonInput.partial().strict();
export type PersonPatch = z.infer<typeof PersonPatch>;

export const AddPeopleBody = z.union([
  PersonInput.extend({ listId: z.string().max(40).optional() }).strict(),
  z.object({ people: z.array(PersonInput).min(1).max(MAX_BATCH), listId: z.string().max(40).optional(), stageId: z.string().max(40).optional() }).strict(),
]);

const Ids = z.array(z.string().min(1).max(40)).min(1).max(MAX_IDS);

export const BulkBody = z.discriminatedUnion('action', [
  z.object({ action: z.literal('set_stage'), ids: Ids, stageId: z.string().max(40).nullable() }).strict(),
  z.object({ action: z.literal('add_to_list'), ids: Ids, listId: z.string().max(40) }).strict(),
  z.object({ action: z.literal('remove_from_list'), ids: Ids, listId: z.string().max(40) }).strict(),
  z.object({ action: z.literal('delete'), ids: Ids }).strict(),
]);

export const ListInput = z.object({ name: text(120).min(1), description: text(1000).optional() }).strict();
export const ListPatch = ListInput.partial().strict();
export const MembersBody = z.object({ ids: Ids }).strict();

export const StagesBody = z.object({
  stages: z.array(z.object({ id: z.string().max(40).optional(), name: text(60).min(1), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional() }).strict()).min(1).max(MAX_STAGES),
  /** Where the people of a deleted stage go: its id → a kept stage's id, or null for no stage (the default). */
  moves: z.record(z.string(), z.string().nullable()).optional(),
}).strict();

export const FieldsBody = z.object({
  fields: z.array(z.object({
    key: z.string().max(40).optional(),
    label: text(80).min(1),
    type: z.enum(FIELD_TYPES),
    options: z.array(text(80).min(1)).max(100).optional(),
  }).strict()).max(MAX_FIELDS),
}).strict();

// ---- CSV ------------------------------------------------------------------------------------------------------------

/** The rows of a CSV file (RFC 4180: quoted cells, doubled quotes, CRLF or LF), a leading BOM and blank lines dropped. */
export function parseCsv(input: string): string[][] {
  const s = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const delimiter = sniffDelimiter(s);
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (quoted) {
      if (ch === '"') {
        if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"' && cell === '') quoted = true;
    else if (ch === delimiter) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}

/** Comma, unless the first line has more semicolons or tabs (a spreadsheet saved in another locale). */
function sniffDelimiter(s: string): string {
  const nl = s.search(/\r?\n/);
  const first = nl < 0 ? s : s.slice(0, nl);
  const count = (c: string) => first.split(c).length - 1;
  const best = [',', ';', '\t'].map((c) => [c, count(c)] as const).sort((a, b) => b[1] - a[1])[0]!;
  return best[1] > 0 ? best[0] : ',';
}

/** A cell for a CSV file: quoted when it has a delimiter, a quote or a line break; a leading `=+-@` is defused for spreadsheets. */
export function csvCell(v: string): string {
  const safe = /^[=+\-@]/.test(v) ? `'${v}` : v;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

// ---- column mapping -------------------------------------------------------------------------------------------------

/**
 * Where a column goes: a built-in field, `first_name` / `last_name` (joined into the name), an extra field by key,
 * `new` (a new text field named by the header), or `skip`.
 */
export type ColumnTarget = BuiltIn | 'first_name' | 'last_name' | `field:${string}` | 'new' | 'skip';

/** A header as words: `avatarUrl`, `avatar_url` and `Avatar URL` all read `avatar url`. */
const norm = (h: string) => h.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export const BUILT_IN_LABEL: Record<Exclude<BuiltIn, 'email'>, string> = {
  name: 'Name', company: 'Company', title: 'Title', phone: 'Phone', website: 'Website', timezone: 'Timezone', avatarUrl: 'Avatar URL',
  source: 'Source', createdAt: 'Created', optedOut: 'Opted out', notes: 'Notes',
};

const GUESSES: [RegExp, ColumnTarget][] = [
  [/^(e ?mail|e ?mail address|email addresses?|mail)$/, 'email'],
  [/^(first|first name|given name|forename)$/, 'first_name'],
  [/^(last|last name|surname|family name)$/, 'last_name'],
  [/^(name|full name|display name|contact|contact name|person)$/, 'name'],
  [/^(company|company name|organi[sz]ation|organi[sz]ation name|org|account|account name|employer|business)$/, 'company'],
  [/^(title|job title|position|role|job)$/, 'title'],
  [/^(phone|phone number|mobile|mobile phone|cell|telephone|tel)$/, 'phone'],
  [/^(website|web site|web|url|homepage|home page|site|web address)$/, 'website'],
  [/^(time ?zone|tz|time zone name)$/, 'timezone'],
  [/^(avatar|avatar url|photo|photo url|picture|picture url|profile picture|profile photo|image|image url)$/, 'avatarUrl'],
  [/^(source|lead source|origin|channel|utm source|how they found us|referr?al source)$/, 'source'],
  [/^(created|created at|created on|date created|creation date|added|added on|date added|signed up|sign ?up date|signup at|user created|joined|join date|joined at|date joined)$/, 'createdAt'],
  [/^(opted out|opt out|opted out of email|email opt out|unsubscribed|do not email|dnc)$/, 'optedOut'],
  [/^(notes?|comments?|description)$/, 'notes'],
];

/** The guessed target for each header: a built-in field by its usual names, else an extra field by label, else `new`. */
export function guessMapping(headers: string[], defs: FieldDef[]): ColumnTarget[] {
  const used = new Set<ColumnTarget>();
  return headers.map((h) => {
    const n = norm(h);
    if (!n) return 'skip';
    const builtIn = GUESSES.find(([re]) => re.test(n))?.[1];
    const field = defs.find((d) => norm(d.label) === n || d.key === n.replace(/ /g, '_'));
    const target: ColumnTarget = builtIn ?? (field ? `field:${field.key}` : 'new');
    if (target !== 'new' && used.has(target)) return 'skip';
    used.add(target);
    return target;
  });
}

// ---- the import plan ------------------------------------------------------------------------------------------------

/** One row of the file as a person to write: built-in values, extra values, by the row's number in the file (1 = header). */
export interface PlannedRow {
  row: number;
  email: string;
  values: Partial<Record<Exclude<BuiltIn, 'email'>, string>>;
  fields: Record<string, FieldValue>;
}

export interface ImportPlan {
  rows: PlannedRow[];
  bad: { row: number; reason: string }[];
  /** Rows whose email an earlier row had: the later one wins. */
  duplicates: number;
  /** Columns mapped `new`: the header, and the key it will get. */
  newFields: { header: string; key: string }[];
}

/**
 * The rows to write, from the file and the mapping. `defs` are the extra fields as they are; a `new` column becomes a text
 * field whose key is made here, so the preview and the import agree on it. Empty cells are left out, never written as
 * blanks (§8.4).
 */
export function planImport(table: string[][], mapping: ColumnTarget[], defs: FieldDef[]): ImportPlan {
  const [header = [], ...body] = table;
  const taken = defs.map((d) => d.key);
  const newFields: { header: string; key: string }[] = [];
  const targets = mapping.map((t, i): ColumnTarget => {
    if (t !== 'new') return t;
    const key = keyOf(header[i] ?? `column ${i + 1}`, taken);
    taken.push(key);
    newFields.push({ header: (header[i] ?? `Column ${i + 1}`).trim() || `Column ${i + 1}`, key });
    return `field:${key}`;
  });
  const allDefs: FieldDef[] = [...defs, ...newFields.map((f) => ({ key: f.key, label: f.header, type: 'text' as const }))];
  const byKey = new Map(allDefs.map((d) => [d.key, d]));
  const rows = new Map<string, PlannedRow>();
  const bad: { row: number; reason: string }[] = [];
  let duplicates = 0;
  body.forEach((cells, i) => {
    const row = i + 2;
    const values: PlannedRow['values'] = {};
    const fields: Record<string, FieldValue> = {};
    let email = '', first = '', last = '', problem: string | null = null;
    targets.forEach((t, c) => {
      const v = (cells[c] ?? '').trim();
      if (!v || t === 'skip') return;
      if (t === 'email') email = v;
      else if (t === 'first_name') first = v;
      else if (t === 'last_name') last = v;
      else if (t.startsWith('field:')) {
        const def = byKey.get(t.slice(6));
        if (!def) return;
        const fv = fieldValue(def, v);
        if (fv === undefined) problem ??= `${def.label}: ${describeType(def)}`;
        else fields[def.key] = fv;
      } else {
        const field = t as Exclude<BuiltIn, 'email'>;
        const bv = builtInValue(field, v);
        if (bv === null) problem ??= `${BUILT_IN_LABEL[field]}: ${BUILT_IN_PROBLEM[field]}`;
        else values[field] = bv;
      }
    });
    if (!values.name && (first || last)) values.name = `${first} ${last}`.trim().slice(0, 200);
    const checked = Email.safeParse(email.replace(/^mailto:/i, '').replace(/^.*<([^>]+)>\s*$/, '$1'));
    if (!email) { bad.push({ row, reason: 'no email address' }); return; }
    if (!checked.success) { bad.push({ row, reason: `not an email address: ${email.slice(0, 80)}` }); return; }
    if (problem) { bad.push({ row, reason: problem }); return; }
    if (rows.has(checked.data)) duplicates++;
    rows.set(checked.data, { row, email: checked.data, values, fields });
  });
  return { rows: [...rows.values()], bad, duplicates, newFields };
}

export const ImportBody = z.object({
  /** The file's text. */
  csv: z.string().min(1).max(MAX_IMPORT_BYTES),
  /** One target per column, in order; guessed when left out. */
  mapping: z.array(z.string().max(60)).max(200).optional(),
  /** A list to add everyone in the file to: an existing one by id, or a new one by name. */
  listId: z.string().max(40).optional(),
  newListName: z.string().trim().min(1).max(120).optional(),
  /** A stage to give: to new people only (the default), or to everyone in the file. */
  stageId: z.string().max(40).optional(),
  stageFor: z.enum(['new', 'all']).optional(),
}).strict().refine((b) => !(b.listId && b.newListName), { message: 'give listId or newListName, not both' });
export type ImportInput = z.infer<typeof ImportBody>;

/** A mapping from the request, checked against the columns and fields: the targets, or the first problem. */
export function checkMapping(raw: string[], columns: number, defs: FieldDef[]): { ok: true; targets: ColumnTarget[] } | { ok: false; error: string } {
  if (raw.length !== columns) return { ok: false, error: `mapping: ${raw.length} targets for ${columns} columns` };
  const keys = new Set(defs.map((d) => d.key));
  const fixed = new Set<string>([...BUILT_IN, 'first_name', 'last_name', 'new', 'skip']);
  for (const t of raw) {
    if (fixed.has(t)) continue;
    if (t.startsWith('field:') && keys.has(t.slice(6))) continue;
    return { ok: false, error: `mapping: ${t} is not a field (use email, name, company, title, phone, website, timezone, avatarUrl, source, createdAt, optedOut, notes, first_name, last_name, field:<key>, new or skip)` };
  }
  const once = raw.filter((t) => t !== 'new' && t !== 'skip');
  const twice = once.find((t, i) => once.indexOf(t) !== i);
  if (twice) return { ok: false, error: `mapping: two columns go to ${twice}` };
  if (!raw.includes('email')) return { ok: false, error: 'mapping: one column must be the email address' };
  return { ok: true, targets: raw as ColumnTarget[] };
}
