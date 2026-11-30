// The People screen's pure helpers: what the import dialog offers for a column, how a target reads, the address of a
// view, and a value shown in the table.
import type { FieldDef, FieldValue, Person, Stage } from './api';

/** The targets a column can go to, in the order the import dialog lists them. */
export function targetOptions(fields: FieldDef[]): { value: string; label: string }[] {
  return [
    { value: 'email', label: 'Email' },
    { value: 'name', label: 'Name' },
    { value: 'first_name', label: 'First name' },
    { value: 'last_name', label: 'Last name' },
    { value: 'company', label: 'Company' },
    { value: 'title', label: 'Title' },
    { value: 'phone', label: 'Phone' },
    { value: 'website', label: 'Website' },
    { value: 'timezone', label: 'Timezone' },
    { value: 'avatarUrl', label: 'Avatar URL' },
    { value: 'source', label: 'Source' },
    { value: 'createdAt', label: 'Created date' },
    { value: 'optedOut', label: 'Opted out' },
    { value: 'notes', label: 'Notes' },
    ...fields.map((f) => ({ value: `field:${f.key}`, label: f.label })),
    { value: 'new', label: 'New field' },
    { value: 'skip', label: "Don't import" },
  ];
}

/** Whether a mapping can be imported: one email column, and no target twice (`new` and skip aside); else why not. */
export function mappingProblem(mapping: string[]): string | null {
  if (!mapping.includes('email')) return 'Pick the column that holds the email address.';
  const once = mapping.filter((t) => t !== 'new' && t !== 'skip');
  const twice = once.find((t, i) => once.indexOf(t) !== i);
  return twice ? 'Two columns go to the same field.' : null;
}

/** What People's view in the address holds: the switch, and the open person or list. */
export interface PeopleLocation { view: 'contacts' | 'people'; person: string | null; list: string | null }

export function readLocation(search: string): PeopleLocation {
  const p = new URLSearchParams(search);
  const person = p.get('person'), list = p.get('people_list');
  return { view: p.get('view') === 'people' || person || list ? 'people' : 'contacts', person, list };
}

/** The address search for a location, keeping other parameters (the organization) as they are. */
export function writeLocation(search: string, loc: PeopleLocation): string {
  const p = new URLSearchParams(search);
  for (const k of ['view', 'person', 'people_list', 'contact']) p.delete(k);
  if (loc.view === 'people') {
    p.set('view', 'people');
    if (loc.list) p.set('people_list', loc.list);
    if (loc.person) p.set('person', loc.person);
  }
  const s = p.toString();
  return s ? `?${s}` : '';
}

export const stageName = (stages: Stage[], id: string | null): string => (id ? stages.find((s) => s.id === id)?.name ?? '' : '');

export const showValue = (v: FieldValue | undefined): string => (v === null || v === undefined ? '' : String(v));

/** "Added 3 Nov 2026 by Ann · changed 29 Nov 2026": the created date (which an import may set) and the last change. */
export function addedLine(p: Person, nameOf: (accountId: string) => string | undefined): string {
  const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  const who = p.createdBy ? nameOf(p.createdBy) : undefined;
  return `Added ${day(p.createdAt)}${who ? ` by ${who}` : ''} · changed ${day(p.updatedAt)}`;
}

/** How a source reads in the panel: the automatic ones in words, any other as it was written. */
export function sourceLabel(source: string): string {
  if (source === 'manual') return 'Added by hand';
  if (source === 'import') return 'Import';
  if (source === 'agent') return 'An agent';
  if (source.startsWith('app:')) return `The ${source.slice(4)} app`;
  return source;
}
