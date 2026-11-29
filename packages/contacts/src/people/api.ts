// The People API on the edge Worker (/v1/people, packages/edge/src/routes/people.ts; docs/specs/people.md §6), through the
// same request helper as Contacts: the suite's session cookie and the organization chosen in the suite bar.
import { request } from '../api';

export type FieldValue = string | number | null;
export type FieldType = 'text' | 'number' | 'date' | 'url' | 'choice';
export interface FieldDef { key: string; label: string; type: FieldType; options?: string[] }

export interface Person {
  id: string;
  email: string;
  name: string;
  company?: string;
  title?: string;
  phone?: string;
  website?: string;
  timezone?: string;
  avatarUrl?: string;
  notes?: string;
  stageId: string | null;
  fields: Record<string, FieldValue>;
  lists: string[];
  source: string;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PeopleList { id: string; name: string; description?: string; count: number; createdAt: string; updatedAt: string }
export interface Stage { id: string; name: string; color?: string; count: number }

export interface ImportColumn { header: string; sample: string[]; target: string }
export interface ImportReport {
  columns: ImportColumn[];
  added: number;
  updated: number;
  skipped: number;
  duplicates: number;
  bad: { row: number; reason: string }[];
  newFields: { header: string; key: string }[];
  listId?: string;
  at?: string;
}
export interface ImportInput {
  csv: string;
  mapping?: string[];
  listId?: string;
  newListName?: string;
  stageId?: string;
  stageFor?: 'new' | 'all';
}

export interface PageQuery { q?: string; list?: string; stage?: string; sort?: string; dir?: 'asc' | 'desc'; cursor?: string; limit?: number }
export interface Page { people: Person[]; total: number; next?: string }

/** The editable values of a person: the built-in fields as strings, the stage, and extra field values. */
export interface PersonPatch {
  email?: string;
  name?: string;
  company?: string;
  title?: string;
  phone?: string;
  website?: string;
  timezone?: string;
  avatarUrl?: string;
  /** Where they came from, in a word or two; an empty one keeps what is there. */
  source?: string;
  /** When they were first known: a date (YYYY-MM-DD) or an ISO time. */
  createdAt?: string;
  notes?: string;
  stageId?: string | null;
  fields?: Record<string, FieldValue>;
}

const q = (p: Record<string, string | number | undefined>) => {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(p)) if (v !== undefined && v !== '') s.set(k, String(v));
  const t = s.toString();
  return t ? `?${t}` : '';
};
const enc = encodeURIComponent;

export const peopleApi = {
  page: (p: PageQuery) => request<Page>('GET', `/v1/people${q({ ...p })}`),
  get: async (id: string) => (await request<{ person: Person }>('GET', `/v1/people/${enc(id)}`)).person,
  add: (p: PersonPatch & { email: string; listId?: string }) => request<{ person: Person; created: boolean }>('POST', '/v1/people', p),
  update: async (id: string, p: PersonPatch) => (await request<{ person: Person }>('PATCH', `/v1/people/${enc(id)}`, p)).person,
  remove: (id: string) => request<{ ok: true }>('DELETE', `/v1/people/${enc(id)}`),
  bulk: (b: { action: 'set_stage'; ids: string[]; stageId: string | null } | { action: 'add_to_list' | 'remove_from_list'; ids: string[]; listId: string } | { action: 'delete'; ids: string[] }) =>
    request<{ changed: number }>('POST', '/v1/people/bulk', b),
  lists: () => request<{ lists: PeopleList[]; total: number }>('GET', '/v1/people/lists'),
  addList: async (name: string) => (await request<{ list: PeopleList }>('POST', '/v1/people/lists', { name })).list,
  renameList: async (id: string, name: string) => (await request<{ list: PeopleList }>('PATCH', `/v1/people/lists/${enc(id)}`, { name })).list,
  removeList: (id: string) => request<{ ok: true }>('DELETE', `/v1/people/lists/${enc(id)}`),
  addMembers: (id: string, ids: string[]) => request<{ added: number }>('POST', `/v1/people/lists/${enc(id)}/members`, { ids }),
  removeMembers: (id: string, ids: string[]) => request<{ removed: number }>('DELETE', `/v1/people/lists/${enc(id)}/members`, { ids }),
  stages: async () => (await request<{ stages: Stage[] }>('GET', '/v1/people/stages')).stages,
  putStages: async (stages: { id?: string; name: string; color?: string }[], moves: Record<string, string | null>) =>
    (await request<{ stages: Stage[] }>('PUT', '/v1/people/stages', { stages, moves })).stages,
  fields: async () => (await request<{ fields: FieldDef[] }>('GET', '/v1/people/fields')).fields,
  putFields: async (fields: { key?: string; label: string; type: FieldType; options?: string[] }[]) =>
    (await request<{ fields: FieldDef[] }>('PUT', '/v1/people/fields', { fields })).fields,
  preview: (b: ImportInput) => request<ImportReport>('POST', '/v1/people/import/preview', b),
  import: (b: ImportInput) => request<ImportReport>('POST', '/v1/people/import', b),
  /** Where the browser downloads a CSV of everyone, or of one list. */
  exportUrl: (list?: string) => `/v1/people/export${q({ list })}`,
};
