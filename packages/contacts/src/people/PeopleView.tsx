// People (docs/specs/people.md §11.2): the organization's leads, prospects and customers. On the left "All people" and the
// lists; in the middle a table to search, filter by stage, sort, pick rows from and act on; on the right the open person,
// edited in place. Add person, Import (ImportDialog) and, for admins, Settings (stages and extra fields).
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Mail, MoreHorizontal, Plus, Settings, Trash2, Upload, UserRound, X } from 'lucide-react';
import { peopleApi, type FieldDef, type Person, type PersonPatch, type PeopleList, type Stage } from './api';
import { addedLine, showValue, sourceLabel, stageName } from './lib';
import { ImportDialog } from './ImportDialog';
import { SettingsDialog } from './SettingsDialog';
import { NewsletterComposer } from './NewsletterComposer';
import { SentEmails } from './SentEmails';
import { suite } from '../suite';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const SORTS = [
  { key: 'name', label: 'Name' },
  { key: 'email', label: 'Email' },
  { key: 'company', label: 'Company' },
  { key: 'stage', label: 'Stage' },
  { key: 'updated', label: 'Updated' },
] as const;

export function PeopleView({ org, isAdmin, q, onQuery, list, person, onOpen, nameOf }: {
  org: string;
  isAdmin: boolean;
  q: string;
  onQuery(q: string): void;
  /** The list shown, or null for all people. */
  list: string | null;
  /** The open person. */
  person: string | null;
  onOpen(loc: { list: string | null; person: string | null }): void;
  nameOf(accountId: string): string | undefined;
}) {
  const qc = useQueryClient();
  const search = useDeferredValue(q.trim());
  const [stage, setStage] = useState('');
  const [sort, setSort] = useState<{ key: string; dir: 'asc' | 'desc' }>({ key: 'name', dir: 'asc' });
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [settings, setSettings] = useState(false);
  const [composing, setComposing] = useState(false);
  const [sentOpen, setSentOpen] = useState(false);
  const me = useQuery({ queryKey: ['suite', 'me'], queryFn: suite.me });

  const lists = useQuery({ queryKey: ['people', org, 'lists'], queryFn: peopleApi.lists });
  const stages = useQuery({ queryKey: ['people', org, 'stages'], queryFn: peopleApi.stages });
  const fields = useQuery({ queryKey: ['people', org, 'fields'], queryFn: peopleApi.fields });
  const pageKey = ['people', org, 'page', { search, list, stage, sort }] as const;
  const people = useInfiniteQuery({
    queryKey: pageKey,
    queryFn: ({ pageParam }) => peopleApi.page({ q: search, list: list ?? undefined, stage: stage || undefined, sort: sort.key, dir: sort.dir, cursor: pageParam, limit: 100 }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next,
  });
  const rows = useMemo(() => people.data?.pages.flatMap((p) => p.people) ?? [], [people.data]);
  const total = people.data?.pages[0]?.total ?? 0;
  const refresh = () => qc.invalidateQueries({ queryKey: ['people', org] });
  useEffect(() => setPicked(new Set()), [list, search, stage]);

  // Load the next page when the end of the table comes into view.
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = end.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((e) => { if (e[0]?.isIntersecting && people.hasNextPage && !people.isFetchingNextPage) void people.fetchNextPage(); });
    io.observe(el);
    return () => io.disconnect();
  }, [people]);

  const bulk = useMutation({
    mutationFn: peopleApi.bulk,
    onSuccess: (r) => { setNotice(`${r.changed} ${r.changed === 1 ? 'person' : 'people'} changed`); setPicked(new Set()); void refresh(); },
    onError: (e) => setNotice(errorText(e)),
  });
  const newList = useMutation({
    mutationFn: peopleApi.addList,
    onSuccess: (l) => { void refresh(); onOpen({ list: l.id, person: null }); },
    onError: (e) => setNotice(errorText(e)),
  });

  const stageList = stages.data ?? [];
  const listList = lists.data?.lists ?? [];
  const shownList = listList.find((l) => l.id === list) ?? null;
  const allPicked = rows.length > 0 && rows.every((r) => picked.has(r.id));
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const ids = [...picked];

  return (
    <div className="flex min-h-0 flex-1">
      <aside className="flex w-64 shrink-0 flex-col border-r border-hairline bg-panel" data-testid="people-lists">
        <div className="min-h-0 flex-1 overflow-y-auto py-2">
          <ListButton active={!list} label="All people" count={lists.data?.total} onClick={() => onOpen({ list: null, person: null })} />
          <h2 className="px-3 pt-4 pb-1 text-xs font-semibold uppercase tracking-wide text-faint">Lists</h2>
          {listList.map((l) => <ListButton key={l.id} active={l.id === list} label={l.name} count={l.count} onClick={() => onOpen({ list: l.id, person: null })} />)}
          {lists.isSuccess && listList.length === 0 && <p className="px-3 py-1 text-xs text-muted">No lists yet.</p>}
        </div>
        <button
          className="m-3 inline-flex items-center justify-center gap-1.5 rounded-md border border-border bg-white px-3 py-1.5 text-sm hover:bg-hover"
          onClick={() => { const name = window.prompt('Name of the new list'); if (name?.trim()) newList.mutate(name.trim()); }}
          data-testid="people-new-list"
        >
          <Plus className="size-4" /> New list
        </button>
      </aside>

      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-2 border-b border-hairline px-4 py-2">
          <h1 className="mr-2 truncate text-base font-semibold" data-testid="people-title">{shownList ? shownList.name : 'All people'}</h1>
          <span className="text-xs text-muted">{total} {total === 1 ? 'person' : 'people'}</span>
          {shownList && (
            <ListMenu
              list={shownList}
              isAdmin={isAdmin}
              onEmail={() => setComposing(true)}
              onSent={() => setSentOpen(true)}
              onDone={(gone) => { void refresh(); if (gone) onOpen({ list: null, person: null }); }}
              onError={setNotice}
            />
          )}
          {shownList && isAdmin && (
            <button className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-sm hover:bg-hover" onClick={() => setComposing(true)} data-testid="people-email-list">
              <Mail className="size-4" /> Email this list
            </button>
          )}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <input className="w-56 rounded-md border border-border bg-white px-2 py-1 text-sm" placeholder="Search people" value={q} onChange={(e) => onQuery(e.target.value)} data-testid="people-search" />
            <select className="rounded-md border border-border bg-white px-2 py-1 text-sm" value={stage} onChange={(e) => setStage(e.target.value)} aria-label="Stage" data-testid="people-stage-filter">
              <option value="">Any stage</option>
              {stageList.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              <option value="none">No stage</option>
            </select>
            <button className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1 text-sm font-semibold text-white hover:bg-primary-deep" onClick={() => setAdding(true)} data-testid="people-add">
              <Plus className="size-4" /> Add person
            </button>
            <button className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1 text-sm hover:bg-hover" onClick={() => setImporting(true)} data-testid="people-import">
              <Upload className="size-4" /> Import
            </button>
            <a className="rounded-md p-1.5 text-muted hover:bg-hover" href={peopleApi.exportUrl(list ?? undefined)} title="Download as CSV" data-testid="people-export">
              <Download className="size-4" />
            </a>
            {isAdmin && (
              <button className="rounded-md p-1.5 text-muted hover:bg-hover" title="Stages and fields" onClick={() => setSettings(true)} data-testid="people-settings">
                <Settings className="size-4" />
              </button>
            )}
          </div>
        </div>

        {notice && (
          <button className="mx-4 mt-2 rounded-md bg-warn-bg px-3 py-1.5 text-left text-sm" onClick={() => setNotice(null)} data-testid="people-notice">{notice}</button>
        )}

        {picked.size > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b border-hairline bg-selected-blue px-4 py-1.5 text-sm" data-testid="people-bulk">
            <span className="font-semibold">{picked.size} selected</span>
            <select className="rounded-md border border-border bg-white px-2 py-0.5" value="" onChange={(e) => e.target.value && bulk.mutate({ action: 'add_to_list', ids, listId: e.target.value })} aria-label="Add to list">
              <option value="">Add to list…</option>
              {listList.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
            <select className="rounded-md border border-border bg-white px-2 py-0.5" value="" onChange={(e) => e.target.value && bulk.mutate({ action: 'set_stage', ids, stageId: e.target.value === 'none' ? null : e.target.value })} aria-label="Set stage">
              <option value="">Set stage…</option>
              {stageList.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              <option value="none">No stage</option>
            </select>
            {list && <button className="rounded-md border border-border bg-white px-2 py-0.5 hover:bg-hover" onClick={() => bulk.mutate({ action: 'remove_from_list', ids, listId: list })}>Remove from this list</button>}
            <button
              className="rounded-md border border-border bg-white px-2 py-0.5 text-danger hover:bg-hover"
              onClick={() => window.confirm(`Delete ${picked.size} ${picked.size === 1 ? 'person' : 'people'} from People? This cannot be undone.`) && bulk.mutate({ action: 'delete', ids })}
            >
              Delete
            </button>
            <button className="ml-auto rounded-md p-1 hover:bg-hover" title="Clear the selection" onClick={() => setPicked(new Set())}><X className="size-4" /></button>
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-auto">
          {people.isError && <p className="p-4 text-sm text-danger">{errorText(people.error)}</p>}
          {people.isSuccess && total === 0 && !search && !stage ? (
            <Empty inList={!!list} onImport={() => setImporting(true)} onAdd={() => setAdding(true)} />
          ) : (
            <table className="w-full border-collapse text-sm" data-testid="people-table">
              <thead className="sticky top-0 bg-white text-left text-xs text-muted">
                <tr className="border-b border-hairline">
                  <th className="w-8 px-3 py-2"><input type="checkbox" aria-label="Select all" checked={allPicked} onChange={() => setPicked(allPicked ? new Set() : new Set(rows.map((r) => r.id)))} /></th>
                  {SORTS.map((s) => (
                    <th key={s.key} className="px-2 py-2 font-medium">
                      <button className="hover:text-ink" onClick={() => setSort((o) => ({ key: s.key, dir: o.key === s.key && o.dir === 'asc' ? 'desc' : 'asc' }))}>
                        {s.label}{sort.key === s.key ? (sort.dir === 'asc' ? ' ↑' : ' ↓') : ''}
                      </button>
                    </th>
                  ))}
                  <th className="px-2 py-2 font-medium">Lists</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => (
                  <tr key={p.id} className={`cursor-pointer border-b border-hairline hover:bg-hover ${p.id === person ? 'bg-selected-blue' : ''}`} onClick={() => onOpen({ list, person: p.id })} data-testid="people-row">
                    <td className="px-3 py-1.5" onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={`Select ${p.name || p.email}`} checked={picked.has(p.id)} onChange={() => toggle(p.id)} /></td>
                    <td className="max-w-48 truncate px-2 py-1.5">
                      <span className="flex items-center gap-2">
                        <Avatar person={p} size="size-6" />
                        <span className="truncate">{p.name || <span className="text-faint">—</span>}</span>
                      </span>
                    </td>
                    <td className="max-w-56 truncate px-2 py-1.5 text-muted">
                      {p.email}
                      {p.optedOut && <span className="ml-1.5 rounded bg-track px-1.5 py-0.5 text-[11px] text-muted" title="Opted out of email">opted out</span>}
                    </td>
                    <td className="max-w-40 truncate px-2 py-1.5">{p.company ?? ''}</td>
                    <td className="px-2 py-1.5"><StageBadge stages={stageList} id={p.stageId} /></td>
                    <td className="whitespace-nowrap px-2 py-1.5 text-xs text-muted">{new Date(p.updatedAt).toLocaleDateString()}</td>
                    <td className="max-w-48 truncate px-2 py-1.5 text-xs text-muted">{p.lists.map((l) => listList.find((x) => x.id === l)?.name).filter(Boolean).join(', ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {people.isSuccess && rows.length === 0 && (search || stage) && <p className="p-4 text-sm text-muted">No one matches.</p>}
          <div ref={end} className="h-6" />
          {people.hasNextPage && (
            <button className="m-3 rounded-md border border-border px-3 py-1 text-sm hover:bg-hover" disabled={people.isFetchingNextPage} onClick={() => void people.fetchNextPage()}>
              {people.isFetchingNextPage ? 'Loading…' : 'Load more'}
            </button>
          )}
        </div>
      </section>

      {person && (
        <PersonPanel
          isAdmin={isAdmin}
          key={person}
          id={person}
          stages={stageList}
          lists={listList}
          fields={fields.data ?? []}
          nameOf={nameOf}
          onClose={() => onOpen({ list, person: null })}
          onChanged={() => void refresh()}
          onDeleted={() => { void refresh(); onOpen({ list, person: null }); }}
          onError={setNotice}
        />
      )}

      {adding && (
        <AddPersonDialog
          list={shownList}
          onClose={() => setAdding(false)}
          onAdded={(p) => { setAdding(false); void refresh(); onOpen({ list, person: p.id }); }}
        />
      )}
      {importing && (
        <ImportDialog
          lists={listList}
          stages={stageList}
          fields={fields.data ?? []}
          defaultList={list}
          onClose={() => setImporting(false)}
          onImported={(listId) => { void refresh(); if (listId) onOpen({ list: listId, person: null }); }}
        />
      )}
      {settings && <SettingsDialog stages={stageList} fields={fields.data ?? []} onClose={() => setSettings(false)} onSaved={() => void refresh()} />}
      {composing && shownList && (
        <NewsletterComposer
          list={shownList}
          defaultFrom={me.data?.displayName ?? ''}
          onClose={() => setComposing(false)}
          onSent={() => { setComposing(false); setSentOpen(true); }}
        />
      )}
      {sentOpen && shownList && <SentEmails list={shownList} org={org} isAdmin={isAdmin} nameOf={nameOf} onClose={() => setSentOpen(false)} />}
    </div>
  );
}

function ListButton({ active, label, count, onClick }: { active: boolean; label: string; count?: number; onClick(): void }) {
  return (
    <button className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-hover ${active ? 'bg-selected-blue font-semibold' : ''}`} onClick={onClick}>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count !== undefined && <span className="text-xs text-muted">{count}</span>}
    </button>
  );
}

function ListMenu({ list, isAdmin, onEmail, onSent, onDone, onError }: {
  list: PeopleList; isAdmin: boolean; onEmail(): void; onSent(): void; onDone(gone: boolean): void; onError(m: string): void;
}) {
  const [open, setOpen] = useState(false);
  const act = async (fn: () => Promise<unknown>, gone = false) => {
    setOpen(false);
    try { await fn(); onDone(gone); } catch (e) { onError(errorText(e)); }
  };
  return (
    <div className="relative">
      <button className="rounded-md p-1 text-muted hover:bg-hover" title="List actions" onClick={() => setOpen(!open)} data-testid="people-list-menu"><MoreHorizontal className="size-4" /></button>
      {open && (
        <div className="absolute left-0 z-10 mt-1 w-48 rounded-md border border-border bg-white py-1 text-sm shadow-lg">
          <button className="block w-full px-3 py-1.5 text-left hover:bg-hover" onClick={() => { const name = window.prompt('New name', list.name); if (name?.trim()) void act(() => peopleApi.renameList(list.id, name.trim())); }}>Rename</button>
          {isAdmin && <button className="block w-full px-3 py-1.5 text-left hover:bg-hover" onClick={() => { setOpen(false); onEmail(); }}>Email this list</button>}
          <button className="block w-full px-3 py-1.5 text-left hover:bg-hover" onClick={() => { setOpen(false); onSent(); }} data-testid="people-sent-emails">Emails sent</button>
          <a className="block px-3 py-1.5 hover:bg-hover" href={peopleApi.exportUrl(list.id)}>Download as CSV</a>
          <button className="block w-full px-3 py-1.5 text-left text-danger hover:bg-hover" onClick={() => window.confirm(`Delete the list ${list.name}? The people on it stay in People.`) && void act(() => peopleApi.removeList(list.id), true)}>Delete list</button>
        </div>
      )}
    </div>
  );
}

function StageBadge({ stages, id }: { stages: Stage[]; id: string | null }) {
  const name = stageName(stages, id);
  if (!name) return <span className="text-faint">—</span>;
  const color = stages.find((s) => s.id === id)?.color;
  return <span className="inline-block rounded-full bg-primary-tint px-2 py-0.5 text-xs text-primary-deep" style={color ? { background: `${color}22`, color } : undefined}>{name}</span>;
}

function Empty({ inList, onImport, onAdd }: { inList: boolean; onImport(): void; onAdd(): void }) {
  return (
    <div className="flex flex-col items-center gap-3 p-12 text-center" data-testid="people-empty">
      <UserRound className="size-10 text-faint" strokeWidth={1.5} />
      <p className="text-sm text-muted">{inList ? 'No one is on this list yet.' : "Your organization's leads, prospects and customers go here."}</p>
      <div className="flex gap-2">
        <button className="rounded-md bg-primary px-3 py-1.5 text-sm font-semibold text-white" onClick={onImport}>Import a CSV</button>
        <button className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-hover" onClick={onAdd}>Add a person</button>
      </div>
    </div>
  );
}

/** One editable value: shown as text, saved when it loses focus with a changed value. */
function Editable({ label, value, onSave, multiline = false, type = 'text', link, hint, list }: {
  label: string; value: string; onSave(v: string): void; multiline?: boolean; type?: string;
  /** An address to open beside the label. */ link?: string;
  /** A line under the value. */ hint?: string;
  /** A datalist of suggestions. */ list?: string;
}) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const save = () => { if (v.trim() !== value) onSave(v.trim()); };
  const cls = 'mt-0.5 w-full rounded-md border border-transparent px-1.5 py-1 hover:border-border focus:border-primary focus:outline-none';
  return (
    <label className="block text-sm">
      <span className="flex items-center gap-2 text-xs text-muted">
        {label}
        {link && <a className="text-primary hover:underline" href={link} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>Open</a>}
      </span>
      {multiline
        ? <textarea className={cls} rows={3} value={v} onChange={(e) => setV(e.target.value)} onBlur={save} />
        : <input className={cls} type={type} list={list} value={v} onChange={(e) => setV(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />}
      {hint && <span className="block px-1.5 text-xs text-faint">{hint}</span>}
    </label>
  );
}

function PersonPanel({ id, stages, lists, fields, isAdmin, nameOf, onClose, onChanged, onDeleted, onError }: {
  id: string; stages: Stage[]; lists: PeopleList[]; fields: FieldDef[]; isAdmin: boolean; nameOf(a: string): string | undefined;
  onClose(): void; onChanged(): void; onDeleted(): void; onError(m: string): void;
}) {
  const qc = useQueryClient();
  const person = useQuery({ queryKey: ['people', 'person', id], queryFn: () => peopleApi.get(id) });
  const save = useMutation({
    mutationFn: (p: PersonPatch) => peopleApi.update(id, p),
    onSuccess: (p) => { qc.setQueryData(['people', 'person', id], p); onChanged(); },
    onError: (e) => onError(errorText(e)),
  });
  const member = useMutation({
    mutationFn: async ({ listId, on }: { listId: string; on: boolean }): Promise<unknown> => (on ? peopleApi.addMembers(listId, [id]) : peopleApi.removeMembers(listId, [id])),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['people', 'person', id] }); onChanged(); },
    onError: (e) => onError(errorText(e)),
  });
  const remove = useMutation({ mutationFn: () => peopleApi.remove(id), onSuccess: onDeleted, onError: (e) => onError(errorText(e)) });
  const p = person.data;
  return (
    <aside className="flex w-96 shrink-0 flex-col border-l border-hairline bg-white" data-testid="person-panel">
      <div className="flex items-center gap-2 border-b border-hairline px-4 py-2">
        {p ? <Avatar person={p} size="size-8" /> : <UserRound className="size-6 text-faint" strokeWidth={1.5} />}
        <h2 className="min-w-0 flex-1 truncate font-semibold">{p ? p.name || p.email : ''}</h2>
        <button className="rounded-md p-1.5 text-danger hover:bg-hover" title="Delete" onClick={() => p && window.confirm(`Delete ${p.name || p.email} from People? This cannot be undone.`) && remove.mutate()} data-testid="person-delete">
          <Trash2 className="size-4" />
        </button>
        <button className="rounded-md p-1.5 hover:bg-hover" title="Close" onClick={onClose}><X className="size-4" /></button>
      </div>
      {person.isError && <p className="p-4 text-sm text-danger">{errorText(person.error)}</p>}
      {p && (
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-4">
          <label className="block text-sm">
            <span className="text-xs text-muted">Stage</span>
            <select className="mt-0.5 block w-full rounded-md border border-border px-1.5 py-1" value={p.stageId ?? ''} onChange={(e) => save.mutate({ stageId: e.target.value || null })} data-testid="person-stage">
              <option value="">No stage</option>
              {stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <Editable label="Name" value={p.name} onSave={(v) => save.mutate({ name: v })} />
          <Editable label="Email" type="email" value={p.email} onSave={(v) => v && save.mutate({ email: v })} />
          <Editable label="Company" value={p.company ?? ''} onSave={(v) => save.mutate({ company: v })} />
          <Editable label="Title" value={p.title ?? ''} onSave={(v) => save.mutate({ title: v })} />
          <Editable label="Phone" value={p.phone ?? ''} onSave={(v) => save.mutate({ phone: v })} />
          <Editable label="Website" type="url" value={p.website ?? ''} onSave={(v) => save.mutate({ website: v })} link={p.website} />
          <Editable label="Timezone" value={p.timezone ?? ''} onSave={(v) => save.mutate({ timezone: v })} hint={p.timezone ? localTime(p.timezone) : 'America/New_York, Europe/London, UTC'} list="people-timezones" />
          <datalist id="people-timezones">{TIME_ZONES.map((z) => <option key={z} value={z} />)}</datalist>
          <Editable label="Avatar URL" type="url" value={p.avatarUrl ?? ''} onSave={(v) => save.mutate({ avatarUrl: v })} />
          {fields.map((f) => f.type === 'choice' ? (
            <label key={f.key} className="block text-sm">
              <span className="text-xs text-muted">{f.label}</span>
              <select className="mt-0.5 block w-full rounded-md border border-border px-1.5 py-1" value={showValue(p.fields[f.key])} onChange={(e) => save.mutate({ fields: { [f.key]: e.target.value || null } })}>
                <option value="">—</option>
                {(f.options ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            </label>
          ) : (
            <Editable key={f.key} label={f.label} type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : f.type === 'url' ? 'url' : 'text'} value={showValue(p.fields[f.key])} onSave={(v) => save.mutate({ fields: { [f.key]: v || null } })} />
          ))}
          <Editable label="Source" value={sourceLabel(p.source)} onSave={(v) => v && save.mutate({ source: v })} hint="Where they came from: website, conference, referral…" />
          <Editable label="Created" type="date" value={p.createdAt.slice(0, 10)} onSave={(v) => v && save.mutate({ createdAt: v })} />
          <Editable label="Notes" multiline value={p.notes ?? ''} onSave={(v) => save.mutate({ notes: v })} />
          <OptOut person={p} isAdmin={isAdmin} onChange={(on) => save.mutate({ optedOut: on })} />
          <div className="pt-2">
            <span className="text-xs text-muted">Lists</span>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {p.lists.map((l) => (
                <span key={l} className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-xs">
                  {lists.find((x) => x.id === l)?.name ?? l}
                  <button title="Take off this list" onClick={() => member.mutate({ listId: l, on: false })}><X className="size-3" /></button>
                </span>
              ))}
              <select className="rounded-full border border-dashed border-border px-2 py-0.5 text-xs" value="" onChange={(e) => e.target.value && member.mutate({ listId: e.target.value, on: true })} aria-label="Add to a list">
                <option value="">+ Add to list</option>
                {lists.filter((l) => !p.lists.includes(l.id)).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </div>
          </div>
          <p className="pt-3 text-xs text-faint">{addedLine(p, nameOf)}</p>
        </div>
      )}
    </aside>
  );
}

function AddPersonDialog({ list, onClose, onAdded }: { list: PeopleList | null; onClose(): void; onAdded(p: Person): void }) {
  const [f, setF] = useState({ email: '', name: '', company: '', title: '', phone: '' });
  const [onList, setOnList] = useState(!!list);
  const add = useMutation({ mutationFn: () => peopleApi.add({ ...f, ...(onList && list ? { listId: list.id } : {}) }), onSuccess: (r) => onAdded(r.person) });
  const input = (key: keyof typeof f, label: string, type = 'text') => (
    <label className="block text-sm">
      <span className="text-xs text-muted">{label}</span>
      <input className="mt-0.5 w-full rounded-md border border-border px-2 py-1" type={type} value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })} autoFocus={key === 'email'} />
    </label>
  );
  return (
    <Dialog title="Add a person" onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); add.mutate(); }} data-testid="add-person-form">
        {input('email', 'Email', 'email')}
        {input('name', 'Name')}
        {input('company', 'Company')}
        {input('title', 'Title')}
        {input('phone', 'Phone')}
        {list && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={onList} onChange={(e) => setOnList(e.target.checked)} /> Add to {list.name}</label>}
        {add.isError && <p className="text-sm text-danger">{errorText(add.error)}</p>}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="rounded-md border border-border px-3 py-1 text-sm">Cancel</button>
          <button type="submit" disabled={add.isPending || !f.email.trim()} className="rounded-md bg-primary px-3 py-1 text-sm font-semibold text-white disabled:opacity-50">Add</button>
        </div>
      </form>
    </Dialog>
  );
}

/** The person's picture from their avatar URL, else their initials; a picture that does not load falls back too. */
function Avatar({ person, size }: { person: Person; size: string }) {
  const [broken, setBroken] = useState(false);
  const initials = (person.name || person.email).split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');
  if (person.avatarUrl && !broken) {
    return <img src={person.avatarUrl} alt="" className={`${size} shrink-0 rounded-full object-cover`} referrerPolicy="no-referrer" onError={() => setBroken(true)} />;
  }
  return <span className={`${size} inline-flex shrink-0 items-center justify-center rounded-full bg-primary-tint text-[10px] font-semibold text-primary-deep`}>{initials}</span>;
}

/** The time where they are now, from their time zone: "3:42 PM where they are". */
function localTime(tz: string): string {
  try { return `${new Intl.DateTimeFormat(undefined, { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(new Date())} where they are`; } catch { return ''; }
}

/** Time zone suggestions: the runtime's list where it has one. */
const TIME_ZONES: string[] = (() => {
  try { return (Intl as unknown as { supportedValuesOf(k: string): string[] }).supportedValuesOf('timeZone'); } catch { return ['UTC']; }
})();

const OPT_OUT_HOW: Record<string, string> = { unsubscribe: 'used the unsubscribe link', bounce: 'their address bounced', manual: 'set by a member', import: 'from an import' };

/** Opted out of email (§13): off by default. Any member turns it on; turning it off again is for owners and admins. */
function OptOut({ person, isAdmin, onChange }: { person: Person; isAdmin: boolean; onChange(on: boolean): void }) {
  const when = person.optedOutAt ? new Date(person.optedOutAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  return (
    <div className="rounded-md border border-hairline px-2 py-1.5 text-sm" data-testid="person-opt-out">
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={person.optedOut}
          disabled={person.optedOut && !isAdmin}
          onChange={(e) => {
            if (e.target.checked) onChange(true);
            else if (window.confirm(`Email ${person.name || person.email} from lists again? Only do this if they asked to get email again.`)) onChange(false);
          }}
        />
        Opted out of email
      </label>
      <p className="mt-0.5 pl-6 text-xs text-faint">
        {person.optedOut
          ? `Since ${when}: ${OPT_OUT_HOW[person.optedOutHow ?? 'manual']}.${isAdmin ? '' : ' Only an owner or admin can turn this off.'}`
          : 'They get the emails sent to their lists.'}
      </p>
    </div>
  );
}

/** A centred dialog over the page; Escape or the backdrop closes it. */
export function Dialog({ title, onClose, children, wide = false }: { title: string; onClose(): void; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`flex max-h-[90vh] w-full flex-col rounded-lg bg-white shadow-2xl ${wide ? 'max-w-3xl' : 'max-w-md'}`} role="dialog" aria-label={title}>
        <div className="flex items-center border-b border-hairline px-4 py-3">
          <h2 className="flex-1 font-semibold">{title}</h2>
          <button className="rounded-md p-1 hover:bg-hover" title="Close" onClick={onClose}><X className="size-4" /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">{children}</div>
      </div>
    </div>
  );
}
