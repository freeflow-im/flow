// FreeFlow Contacts: the suite bar, then a switch between My contacts and People (docs/specs/people.md §11).
// My contacts: a search box, the merged list grouped by source on the left, the open contact's card on the right with its
// addresses as chips (a member's opens a DM in Chat, any other is copied), add, edit and delete for the person's own
// contacts (a photo too, or many at once from a vCard file), and the switch that shares them with the organization. People: the organization's leads, prospects and
// customers (people/PeopleView.tsx), kept apart from the person's own contacts.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, Copy, MessageSquare, Plus, Trash2, Upload } from 'lucide-react';
import { intent } from '@flow/suite-bar';
import { contactsApi, ContactsApiError, setContactsWorkspace, type ContactFields } from './api';
import { Avatar } from './components/Avatar';
import { ContactsSuiteBar } from './components/ContactsSuiteBar';
import { GuestsChatOnly, NoOrganization } from './components/NoOrganization';
import { useOrganizations } from './hooks/organization';
import { chipAction, groupContacts, type Contact } from './lib/contacts';
import { PeopleView } from './people/PeopleView';
import { readLocation, writeLocation, type PeopleLocation } from './people/lib';

const blank: ContactFields = { name: '', emails: [], phone: '', orgName: '', notes: '' };
const fieldsOf = (c: Contact): ContactFields => ({ name: c.name, emails: c.emails, phone: c.phone ?? '', orgName: c.orgName ?? '', notes: c.notes ?? '' });
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function App() {
  const qc = useQueryClient();
  const organizations = useOrganizations();
  const org = organizations.active?.id ?? null;
  setContactsWorkspace(org);
  const shownOrg = useRef(org);
  useEffect(() => {
    if (shownOrg.current === org) return;
    shownOrg.current = org;
    void qc.resetQueries({ queryKey: ['contacts'] });
  }, [org, qc]);

  const list = useQuery({ queryKey: ['contacts', 'list', org], queryFn: contactsApi.list, enabled: !!org });
  const shared = useQuery({ queryKey: ['contacts', 'shared', org], queryFn: contactsApi.shared, enabled: !!org });
  const [q, setQ] = useState('');
  const [peopleQ, setPeopleQ] = useState('');
  const [loc, setLoc] = useState<PeopleLocation>(() => readLocation(window.location.search));
  const go = (next: PeopleLocation) => {
    setLoc(next);
    window.history.replaceState(null, '', `${window.location.pathname}${writeLocation(window.location.search, next)}`);
  };
  useEffect(() => {
    const onPop = () => setLoc(readLocation(window.location.search));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const people = loc.view === 'people';
  const nameOf = (accountId: string) => contacts.find((c) => c.accountId === accountId)?.name;
  const [openId, setOpenId] = useState<string | null>(() => new URLSearchParams(window.location.search).get('contact'));
  const [editing, setEditing] = useState<{ id: string | null; fields: ContactFields } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const contacts = list.data ?? [];
  const groups = useMemo(() => groupContacts(contacts, q), [contacts, q]);
  const open = contacts.find((c) => c.id === openId) ?? null;

  const refresh = () => qc.invalidateQueries({ queryKey: ['contacts'] });
  const save = useMutation({
    mutationFn: (e: { id: string | null; fields: ContactFields }) => (e.id ? contactsApi.update(e.id, e.fields) : contactsApi.add(e.fields)),
    onSuccess: (c) => { setEditing(null); setOpenId(c.id); void refresh(); },
    onError: (e) => setNotice(errorText(e)),
  });
  const remove = useMutation({ mutationFn: contactsApi.remove, onSuccess: () => { setOpenId(null); void refresh(); }, onError: (e) => setNotice(errorText(e)) });
  const photo = useMutation({
    mutationFn: (p: { id: string; image: File | null }) => (p.image ? contactsApi.setPhoto(p.id, p.image) : contactsApi.removePhoto(p.id)),
    onSuccess: () => void refresh(),
    onError: (e) => setNotice(errorText(e)),
  });
  const importVcf = useMutation({
    mutationFn: async (file: File) => contactsApi.importVCards(await file.text()),
    onSuccess: (r) => {
      const n = r.added + r.updated;
      setNotice(`Imported ${n} contact${n === 1 ? '' : 's'}${r.updated ? ` (${r.updated} already here, updated)` : ''}${r.photos ? `, ${r.photos} with a photo` : ''}${r.skipped ? `; ${r.skipped} skipped` : ''}${r.photoFailed.length ? `. No photo could be read for ${r.photoFailed.join(', ')}.` : '.'}`);
      if (r.contacts[0]) setOpenId(r.contacts[0].id);
      void refresh();
    },
    onError: (e) => setNotice(errorText(e)),
  });
  const vcfInput = useRef<HTMLInputElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const share = useMutation({ mutationFn: contactsApi.share, onSuccess: () => void refresh(), onError: (e) => setNotice(errorText(e)) });

  async function onChip(address: string) {
    const action = chipAction(address, contacts);
    if (action.kind === 'copy') {
      await navigator.clipboard?.writeText(action.address).catch(() => {});
      setNotice(`Copied ${action.address}`);
      return;
    }
    try {
      intent.create('chat-message', { channel: await contactsApi.dm(org!, action.userId) });
    } catch (e) {
      setNotice(errorText(e));
    }
  }

  const search = people
    ? { value: peopleQ, onChange: setPeopleQ, onSubmit: setPeopleQ, placeholder: 'Search people' }
    : { value: q, onChange: setQ, onSubmit: setQ, placeholder: 'Search contacts' };
  // A guest's request is refused (403 guest): guests use Chat only (docs/specs/workspace-admin.md §6.5).
  const guest = list.error instanceof ContactsApiError && list.error.code === 'guest';
  return (
    <div className="flex h-full flex-col">
      <ContactsSuiteBar search={search} guest={guest} />
      {guest ? (
        <GuestsChatOnly />
      ) : organizations.ready && !org ? (
        <NoOrganization />
      ) : (
        <>
        <nav className="flex shrink-0 gap-1 border-b border-hairline px-3 py-1.5" aria-label="Contacts or People" data-testid="contacts-switch">
          {([['contacts', 'My contacts'], ['people', 'People']] as const).map(([view, label]) => (
            <button
              key={view}
              className={`rounded-md px-3 py-1 text-sm ${loc.view === view ? 'bg-primary-tint font-semibold text-primary-deep' : 'text-muted hover:bg-hover'}`}
              aria-current={loc.view === view ? 'page' : undefined}
              onClick={() => go({ view, person: null, list: null })}
              data-testid={`switch-${view}`}
            >
              {label}
            </button>
          ))}
        </nav>
        {people && org ? (
          <PeopleView
            org={org}
            isAdmin={organizations.active?.role === 'owner' || organizations.active?.role === 'admin'}
            q={peopleQ}
            onQuery={setPeopleQ}
            list={loc.list}
            person={loc.person}
            onOpen={(l) => go({ view: 'people', ...l })}
            nameOf={nameOf}
          />
        ) : (
        <div className="flex min-h-0 flex-1">
          <aside className="flex w-80 shrink-0 flex-col border-r border-hairline bg-panel">
            <div className="flex items-center gap-2 p-3">
              <input className="min-w-0 flex-1 rounded-md border border-border bg-white px-2 py-1 text-sm" placeholder="Search contacts" value={q} onChange={(e) => setQ(e.target.value)} data-testid="contacts-search" />
              <button className="rounded-md p-1.5 text-primary hover:bg-hover" title="Add a contact" onClick={() => setEditing({ id: null, fields: blank })}>
                <Plus className="size-5" />
              </button>
              <button className="rounded-md p-1.5 text-primary hover:bg-hover disabled:opacity-50" title="Import contacts from a vCard (.vcf) file" disabled={importVcf.isPending} onClick={() => vcfInput.current?.click()} data-testid="import-vcard">
                <Upload className="size-5" />
              </button>
              <input ref={vcfInput} type="file" accept=".vcf,.vcard,text/vcard,text/x-vcard" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) importVcf.mutate(f); }} />
            </div>
            <label className="flex items-center gap-2 px-3 pb-3 text-xs text-muted">
              <input type="checkbox" checked={!!shared.data} disabled={!shared.isSuccess || share.isPending} onChange={(e) => share.mutate(e.target.checked)} data-testid="share-toggle" />
              Share my contacts with the organization
            </label>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {list.isError && <p className="p-3 text-sm text-danger">{errorText(list.error)}</p>}
              {list.isSuccess && groups.length === 0 && <p className="p-3 text-sm text-muted">{q ? 'No one matches.' : 'No contacts yet.'}</p>}
              {groups.map((g) => (
                <section key={g.source}>
                  <h2 className="px-3 pt-3 pb-1 text-xs font-semibold uppercase tracking-wide text-faint">{g.label}</h2>
                  {g.contacts.map((c) => (
                    <button key={c.id} onClick={() => { setOpenId(c.id); setEditing(null); }} className={`block w-full px-3 py-1.5 text-left text-sm hover:bg-hover ${c.id === openId ? 'bg-selected-blue' : ''}`}>
                      <span className="flex items-center gap-2">
                        <Avatar name={c.name} photoUrl={c.photoUrl} size={28} />
                        <span className="min-w-0">
                          <span className="block truncate">{c.name}</span>
                          <span className="block truncate text-xs text-muted">{c.owner ? `${c.owner.name}’s · ` : ''}{c.emails[0] ?? c.orgName ?? ''}</span>
                        </span>
                      </span>
                    </button>
                  ))}
                </section>
              ))}
            </div>
          </aside>
          <main className="min-w-0 flex-1 overflow-y-auto p-6">
            {notice && (
              <p className="mb-4 rounded-md bg-warn-bg px-3 py-2 text-sm" onClick={() => setNotice(null)}>
                {notice}
              </p>
            )}
            {editing ? (
              <ContactForm initial={editing.fields} busy={save.isPending} onCancel={() => setEditing(null)} onSave={(fields) => save.mutate({ id: editing.id, fields })} />
            ) : open ? (
              <div className="max-w-lg">
                <div className="mb-4 flex items-center gap-3">
                  {open.source === 'own' ? (
                    <button className="group relative shrink-0 rounded-full" title={open.photoUrl ? 'Change the photo' : 'Add a photo'} disabled={photo.isPending} onClick={() => photoInput.current?.click()} data-testid="change-photo">
                      <Avatar name={open.name} photoUrl={open.photoUrl} size={64} />
                      <span className="absolute inset-0 flex items-center justify-center rounded-full bg-black/40 text-white opacity-0 group-hover:opacity-100">
                        <Camera className="size-5" />
                      </span>
                    </button>
                  ) : (
                    <Avatar name={open.name} photoUrl={open.photoUrl} size={64} />
                  )}
                  <input ref={photoInput} type="file" accept="image/png,image/jpeg,image/gif,image/webp" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) photo.mutate({ id: open.id, image: f }); }} />
                  <div className="min-w-0 flex-1">
                    <h1 className="truncate text-lg font-semibold">{open.name}</h1>
                    <p className="text-xs text-muted">{open.source === 'own' ? 'My contact' : open.source === 'member' ? 'Member of the organization' : open.source === 'shared' ? `Shared by ${open.owner?.name ?? 'a member'}` : 'Someone you wrote to'}</p>
                  </div>
                  {open.source === 'own' && (
                    <>
                      {open.photoUrl && <button className="rounded-md px-2 py-1 text-sm text-muted hover:bg-hover" disabled={photo.isPending} onClick={() => photo.mutate({ id: open.id, image: null })} data-testid="remove-photo">Remove photo</button>}
                      <button className="rounded-md border border-border px-2 py-1 text-sm hover:bg-hover" onClick={() => setEditing({ id: open.id, fields: fieldsOf(open) })}>Edit</button>
                      <button className="rounded-md p-1.5 text-danger hover:bg-hover" title="Delete" onClick={() => window.confirm(`Delete ${open.name}?`) && remove.mutate(open.id)}>
                        <Trash2 className="size-4" />
                      </button>
                    </>
                  )}
                </div>
                <div className="mb-4 flex flex-wrap gap-2">
                  {open.emails.map((e) => {
                    const dm = chipAction(e, contacts).kind === 'dm';
                    return (
                      <button key={e} onClick={() => void onChip(e)} title={dm ? 'Message in Chat' : 'Copy the address'} className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-sm hover:bg-hover">
                        {dm ? <MessageSquare className="size-3.5 text-primary" /> : <Copy className="size-3.5 text-muted" />}
                        {e}
                      </button>
                    );
                  })}
                </div>
                <dl className="space-y-2 text-sm">
                  {open.phone && <div><dt className="text-xs text-muted">Phone</dt><dd>{open.phone}</dd></div>}
                  {open.orgName && <div><dt className="text-xs text-muted">Organization</dt><dd>{open.orgName}</dd></div>}
                  {open.notes && <div><dt className="text-xs text-muted">Notes</dt><dd className="whitespace-pre-wrap">{open.notes}</dd></div>}
                </dl>
              </div>
            ) : (
              <p className="text-sm text-muted">Choose someone on the left, or add a contact.</p>
            )}
          </main>
        </div>
        )}
        </>
      )}
    </div>
  );
}

function ContactForm({ initial, busy, onSave, onCancel }: { initial: ContactFields; busy: boolean; onSave(f: ContactFields): void; onCancel(): void }) {
  const [f, setF] = useState({ ...initial, emails: initial.emails.join(', ') });
  const input = (key: 'name' | 'emails' | 'phone' | 'orgName', label: string) => (
    <label className="block text-sm">
      <span className="text-xs text-muted">{label}</span>
      <input className="mt-0.5 w-full rounded-md border border-border px-2 py-1" value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })} />
    </label>
  );
  return (
    <form className="max-w-lg space-y-3" onSubmit={(e) => { e.preventDefault(); onSave({ ...f, emails: f.emails.split(/[\s,;]+/).filter(Boolean) }); }}>
      {input('name', 'Name')}
      {input('emails', 'Email addresses (separated by commas)')}
      {input('phone', 'Phone')}
      {input('orgName', 'Organization')}
      <label className="block text-sm">
        <span className="text-xs text-muted">Notes</span>
        <textarea className="mt-0.5 w-full rounded-md border border-border px-2 py-1" rows={3} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
      </label>
      <div className="flex gap-2">
        <button type="submit" disabled={busy || !f.name.trim()} className="rounded-md bg-primary px-3 py-1 text-sm font-semibold text-white disabled:opacity-50">Save</button>
        <button type="button" onClick={onCancel} className="rounded-md border border-border px-3 py-1 text-sm">Cancel</button>
      </div>
    </form>
  );
}
