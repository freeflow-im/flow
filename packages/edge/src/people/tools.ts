// The People tools (docs/specs/people.md §7), at /mcp and in the assistant: registered here, which the object module imports,
// and run on the organization's People object through `ctx.apps.people` (apps.ts), the same HTTP API the routes forward to.
// people:read lists, searches and reads the lists, stages and fields; people:write adds, changes and imports people and
// changes list members. A stage or a list may be named by its name or its id.
import { z } from 'zod';
import type { AppToolContext } from '../apps';
import { register } from '../registry';
import type { FieldDef } from './model';
import type { ImportReport, ListDTO, PersonDTO, StageDTO } from './object';

/** An error the agent should see as it is. */
export class PeopleToolError extends Error {}

interface PeopleTool {
  name: string;
  title: string;
  description: string;
  shape: Record<string, z.ZodType>;
  scopes: string[];
  annotations: Record<string, boolean>;
  run(ctx: AppToolContext, input: Record<string, unknown>): Promise<Record<string, unknown>>;
}

async function call<T>(ctx: AppToolContext, method: string, path: string, body?: unknown): Promise<T> {
  const res = await ctx.fetch(`/v1/people${path}`, { method, ...(body !== undefined ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}) });
  if (res.ok) return (await res.json()) as T;
  const err = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
  throw new PeopleToolError(err?.error?.message ?? `People answered ${res.status}`);
}

/** The organization's stages and lists, to name them in answers and to find one by its name. */
async function catalog(ctx: AppToolContext): Promise<{ stages: StageDTO[]; lists: ListDTO[] }> {
  const [{ stages }, { lists }] = await Promise.all([
    call<{ stages: StageDTO[] }>(ctx, 'GET', '/stages'),
    call<{ lists: ListDTO[] }>(ctx, 'GET', '/lists'),
  ]);
  return { stages, lists };
}

const find = <T extends { id: string; name: string }>(items: T[], what: string, ref: unknown): T => {
  const s = String(ref).trim().toLowerCase();
  const hit = items.find((i) => i.id === ref) ?? items.find((i) => i.name.toLowerCase() === s);
  if (!hit) throw new PeopleToolError(`No ${what} named ${String(ref)}. The ${what}s are: ${items.map((i) => i.name).join(', ') || 'none yet'} (list_people_lists).`);
  return hit;
};

/** A person as the tools return them: the stage and lists by name, and where they open. */
const out = (ctx: AppToolContext, p: PersonDTO, c: { stages: StageDTO[]; lists: ListDTO[] }) => ({
  id: p.id, email: p.email, ...(p.name ? { name: p.name } : {}),
  ...(p.company ? { company: p.company } : {}), ...(p.title ? { title: p.title } : {}), ...(p.phone ? { phone: p.phone } : {}),
  ...(p.website ? { website: p.website } : {}), ...(p.timezone ? { timezone: p.timezone } : {}), ...(p.avatarUrl ? { avatar_url: p.avatarUrl } : {}),
  ...(p.notes ? { notes: p.notes } : {}),
  stage: p.stageId ? c.stages.find((s) => s.id === p.stageId)?.name ?? null : null,
  lists: p.lists.map((l) => c.lists.find((x) => x.id === l)?.name ?? l),
  ...(Object.keys(p.fields).length ? { fields: p.fields } : {}),
  source: p.source, created_at: p.createdAt, updated_at: p.updatedAt,
  ...(p.optedOut ? { opted_out: true, opted_out_how: p.optedOutHow } : {}),
  url: `${ctx.origin}/contacts/?person=${encodeURIComponent(p.id)}`,
});

const PersonShape = z.object({
  email: z.string().email().max(320).describe('Their email address: how a person is known, so a known address updates them.'),
  name: z.string().max(200).optional().describe('Their name.'),
  company: z.string().max(200).optional().describe('Where they work.'),
  title: z.string().max(200).optional().describe('Their job title.'),
  phone: z.string().max(60).optional().describe('A phone number.'),
  website: z.string().max(2000).optional().describe('Their website (example.com or a full address).'),
  timezone: z.string().max(64).optional().describe('Their time zone, as an IANA name: America/New_York, Europe/London, UTC.'),
  avatar_url: z.string().max(2000).optional().describe('The address of their picture (http or https).'),
  source: z.string().max(60).optional().describe('Where they came from, in a word or two (website, conference, referral). Left out: how they were added.'),
  created_at: z.string().max(40).optional().describe('When they were first known, for people from another system: a date (2026-08-19) or an ISO time. Left out: now.'),
  notes: z.string().max(10_000).optional().describe('Notes about them.'),
  fields: z.record(z.string(), z.union([z.string(), z.number(), z.null()])).optional().describe('Values of the organization\'s extra fields, by key (list_people_lists).'),
});

export const PEOPLE_TOOLS: PeopleTool[] = [
  {
    name: 'list_people',
    title: 'List people',
    description: "The organization's people in FreeFlow People (its leads, prospects and customers, separate from the user's own contacts): a page of them, filtered by a list, a stage or text in their name, email or company. Each has an id, email, name, company, stage, lists and the extra fields. Use cursor to get the next page.",
    shape: {
      q: z.string().max(200).optional().describe('Text in their name, email address or company.'),
      list: z.string().max(120).optional().describe('Only the people on this list: its name or id.'),
      stage: z.string().max(60).optional().describe('Only the people at this stage: its name or id, or "none" for no stage.'),
      sort: z.enum(['name', 'email', 'company', 'stage', 'updated', 'created']).optional().describe('The order (name by default).'),
      descending: z.boolean().optional().describe('Newest or last first.'),
      limit: z.number().int().min(1).max(200).optional().describe('How many (100 by default, at most 200).'),
      cursor: z.string().max(20).optional().describe('The next page: the cursor the last answer gave.'),
    },
    scopes: ['people:read'],
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    async run(ctx, input) {
      const c = await catalog(ctx);
      const q = new URLSearchParams();
      if (input.q) q.set('q', String(input.q));
      if (input.list) q.set('list', find(c.lists, 'list', input.list).id);
      if (input.stage) q.set('stage', String(input.stage).toLowerCase() === 'none' ? 'none' : find(c.stages, 'stage', input.stage).id);
      if (input.sort) q.set('sort', String(input.sort));
      if (input.descending) q.set('dir', 'desc');
      if (input.limit) q.set('limit', String(input.limit));
      if (input.cursor) q.set('cursor', String(input.cursor));
      const page = await call<{ people: PersonDTO[]; total: number; next?: string }>(ctx, 'GET', `?${q}`);
      return { people: page.people.map((p) => out(ctx, p, c)), total: page.total, ...(page.next ? { cursor: page.next } : {}) };
    },
  },
  {
    name: 'find_person',
    title: 'Find a person',
    description: "Finds people in the organization's People (leads, prospects, customers) whose name, email address or company contains q. At most 50.",
    shape: { q: z.string().trim().min(1).max(200).describe('A name, an email address or part of one, or a company.') },
    scopes: ['people:read'],
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    async run(ctx, input) {
      const c = await catalog(ctx);
      const page = await call<{ people: PersonDTO[]; total: number }>(ctx, 'GET', `?limit=50&q=${encodeURIComponent(String(input.q))}`);
      return { people: page.people.map((p) => out(ctx, p, c)), total: page.total };
    },
  },
  {
    name: 'list_people_lists',
    title: 'List People lists, stages and fields',
    description: "The organization's People lists (with how many people each has), its stages in order (with their counts), and its extra fields (key, label, type, options), with the number of people in all.",
    shape: {},
    scopes: ['people:read'],
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    async run(ctx) {
      const [{ lists, total }, { stages }, { fields }] = await Promise.all([
        call<{ lists: ListDTO[]; total: number }>(ctx, 'GET', '/lists'),
        call<{ stages: StageDTO[] }>(ctx, 'GET', '/stages'),
        call<{ fields: FieldDef[] }>(ctx, 'GET', '/fields'),
      ]);
      return {
        total,
        lists: lists.map((l) => ({ id: l.id, name: l.name, ...(l.description ? { description: l.description } : {}), people: l.count })),
        stages: stages.map((s) => ({ id: s.id, name: s.name, people: s.count })),
        fields,
      };
    },
  },
  {
    name: 'add_people',
    title: 'Add people',
    description: "Adds people to the organization's People, or updates them: a person is known by their email address, so a known address updates that person (a value left out never clears one). Up to 500 at once. Optionally puts them all on a list and gives the new ones a stage. Only when the user asks.",
    shape: {
      people: z.array(PersonShape).min(1).max(500).describe('The people.'),
      list: z.string().max(120).optional().describe('A list to put them all on: its name or id.'),
      stage: z.string().max(60).optional().describe('A stage for the new people: its name or id.'),
    },
    scopes: ['people:write'],
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    async run(ctx, input) {
      const c = await catalog(ctx);
      const r = await call<{ added: PersonDTO[]; updated: PersonDTO[] }>(ctx, 'POST', '', {
        people: (input.people as Record<string, unknown>[]).map(({ avatar_url, created_at, ...p }) => ({
          ...p, ...(avatar_url !== undefined ? { avatarUrl: avatar_url } : {}), ...(created_at !== undefined ? { createdAt: created_at } : {}),
        })),
        ...(input.list ? { listId: find(c.lists, 'list', input.list).id } : {}),
        ...(input.stage ? { stageId: find(c.stages, 'stage', input.stage).id } : {}),
      });
      const after = await catalog(ctx);
      return { added: r.added.map((p) => out(ctx, p, after)), updated: r.updated.map((p) => out(ctx, p, after)) };
    },
  },
  {
    name: 'update_person',
    title: 'Change a person',
    description: "Changes one person in the organization's People: any of their fields, their stage, or an extra field's value. An empty string clears a field; a null extra field value clears it. Only when the user asks.",
    shape: {
      id: z.string().min(1).max(40).describe('The person\'s id (from list_people or find_person).'),
      email: z.string().email().max(320).optional().describe('A new email address.'),
      name: z.string().max(200).optional(),
      company: z.string().max(200).optional(),
      title: z.string().max(200).optional(),
      phone: z.string().max(60).optional(),
      website: z.string().max(2000).optional().describe('Their website.'),
      timezone: z.string().max(64).optional().describe('Their time zone, as an IANA name.'),
      avatar_url: z.string().max(2000).optional().describe('The address of their picture.'),
      source: z.string().max(60).optional().describe('Where they came from, in a word or two.'),
      created_at: z.string().max(40).optional().describe('When they were first known: a date or an ISO time.'),
      opted_out: z.boolean().optional().describe('True when they asked not to get email from the organization\'s lists. Turning it off again needs an owner or admin.'),
      notes: z.string().max(10_000).optional(),
      stage: z.string().max(60).optional().describe('Their stage: its name or id, or "none".'),
      fields: z.record(z.string(), z.union([z.string(), z.number(), z.null()])).optional().describe('Extra field values by key.'),
    },
    scopes: ['people:write'],
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    async run(ctx, input) {
      const c = await catalog(ctx);
      const { id, stage, avatar_url, created_at, opted_out, ...rest } = input;
      const body: Record<string, unknown> = {
        ...rest, ...(avatar_url !== undefined ? { avatarUrl: avatar_url } : {}), ...(created_at !== undefined ? { createdAt: created_at } : {}),
        ...(opted_out !== undefined ? { optedOut: opted_out } : {}),
      };
      if (stage !== undefined) body.stageId = String(stage).toLowerCase() === 'none' ? null : find(c.stages, 'stage', stage).id;
      const { person } = await call<{ person: PersonDTO }>(ctx, 'PATCH', `/${encodeURIComponent(String(id))}`, body);
      return { person: out(ctx, person, c) };
    },
  },
  {
    name: 'create_people_list',
    title: 'Create a People list',
    description: "Creates a list in the organization's People, to group people (a person can be on many lists, or none). Only when the user asks.",
    shape: {
      name: z.string().trim().min(1).max(120).describe('The list\'s name.'),
      description: z.string().max(1000).optional().describe('What the list is for.'),
    },
    scopes: ['people:write'],
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    async run(ctx, input) {
      const { list } = await call<{ list: ListDTO }>(ctx, 'POST', '/lists', input);
      return { list: { id: list.id, name: list.name }, url: `${ctx.origin}/contacts/?people_list=${encodeURIComponent(list.id)}` };
    },
  },
  {
    name: 'add_to_people_list',
    title: 'Add people to a list',
    description: "Puts people (by id) on one of the organization's People lists. Only when the user asks.",
    shape: {
      list: z.string().min(1).max(120).describe('The list: its name or id.'),
      ids: z.array(z.string().min(1).max(40)).min(1).max(1000).describe('The people\'s ids.'),
    },
    scopes: ['people:write'],
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    async run(ctx, input) {
      const list = find((await catalog(ctx)).lists, 'list', input.list);
      return { list: list.name, ...(await call<{ added: number }>(ctx, 'POST', `/lists/${list.id}/members`, { ids: input.ids })) };
    },
  },
  {
    name: 'remove_from_people_list',
    title: 'Take people off a list',
    description: "Takes people (by id) off one of the organization's People lists. They stay in People. Only when the user asks.",
    shape: {
      list: z.string().min(1).max(120).describe('The list: its name or id.'),
      ids: z.array(z.string().min(1).max(40)).min(1).max(1000).describe('The people\'s ids.'),
    },
    scopes: ['people:write'],
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    async run(ctx, input) {
      const list = find((await catalog(ctx)).lists, 'list', input.list);
      return { list: list.name, ...(await call<{ removed: number }>(ctx, 'DELETE', `/lists/${list.id}/members`, { ids: input.ids })) };
    },
  },
  {
    name: 'import_people_csv',
    title: 'Import people from CSV',
    description: "Imports people into the organization's People from the text of a CSV file (the first row names the columns; at most 10,000 rows). Columns are matched to fields by their names unless mapping is given; an email column is required; a known email updates that person, and empty cells never clear a value. Columns that match no field become new text fields. Set preview to see what it would do without writing. Read a file first (read_file) to get its text. Only when the user asks.",
    shape: {
      csv: z.string().min(1).max(5 * 1024 * 1024).describe('The CSV file\'s text.'),
      mapping: z.array(z.string().max(60)).max(200).optional().describe('One target per column, in order: email, name, company, title, phone, website, timezone, avatarUrl, source, createdAt, optedOut, notes, first_name, last_name, field:<key>, new or skip.'),
      list: z.string().max(120).optional().describe('An existing list to put everyone on: its name or id.'),
      new_list_name: z.string().max(120).optional().describe('Or a new list to make and put everyone on.'),
      stage: z.string().max(60).optional().describe('A stage to give: its name or id.'),
      stage_for: z.enum(['new', 'all']).optional().describe('Give the stage to new people only (the default) or to everyone in the file.'),
      preview: z.boolean().optional().describe('Only say what it would do.'),
    },
    scopes: ['people:write'],
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    async run(ctx, input) {
      const c = await catalog(ctx);
      const body = {
        csv: input.csv,
        ...(input.mapping ? { mapping: input.mapping } : {}),
        ...(input.list ? { listId: find(c.lists, 'list', input.list).id } : {}),
        ...(input.new_list_name ? { newListName: input.new_list_name } : {}),
        ...(input.stage ? { stageId: find(c.stages, 'stage', input.stage).id } : {}),
        ...(input.stage_for ? { stageFor: input.stage_for } : {}),
      };
      const r = await call<ImportReport>(ctx, 'POST', input.preview ? '/import/preview' : '/import', body);
      return {
        ...(input.preview ? { preview: true } : {}),
        added: r.added, updated: r.updated, skipped: r.skipped, duplicates: r.duplicates,
        columns: r.columns.map((col) => ({ header: col.header, goes_to: col.target })),
        ...(r.bad.length ? { bad_rows: r.bad } : {}), ...(r.newFields.length ? { new_fields: r.newFields } : {}),
        ...(r.listId ? { url: `${ctx.origin}/contacts/?people_list=${encodeURIComponent(r.listId)}` } : {}),
      };
    },
  },
];

// The registry: each tool at /mcp and in the assistant, on the organization's People object.
for (const t of PEOPLE_TOOLS) {
  register<{ apps?: Record<string, AppToolContext> }>('people', t.name, {
    run: async (ctx, input) => {
      const people = ctx.apps?.people;
      if (!people) throw new PeopleToolError('People is not available here.');
      return t.run(people, input);
    },
    shape: t.shape,
    title: t.title,
    description: t.description,
    scopes: t.scopes,
    annotations: t.annotations,
    refusal: (e) => e instanceof PeopleToolError,
    failure: () => 'People could not do that just now. Try again in a moment.',
    needs: 'people',
  });
}
