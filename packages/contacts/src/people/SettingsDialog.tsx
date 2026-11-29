// People's settings, for admins (docs/specs/people.md §3.2–§3.3, §11.4): the organization's stages (rename, reorder, add,
// delete with where their people go) and its extra fields (label, type, options, reorder, delete).
import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { peopleApi, type FieldDef, type FieldType, type Stage } from './api';
import { Dialog } from './PeopleView';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const TYPES: { value: FieldType; label: string }[] = [
  { value: 'text', label: 'Text' },
  { value: 'number', label: 'Number' },
  { value: 'date', label: 'Date' },
  { value: 'url', label: 'Web address' },
  { value: 'choice', label: 'Choice' },
];

function move<T>(items: T[], i: number, by: number): T[] {
  const j = i + by;
  if (j < 0 || j >= items.length) return items;
  const out = [...items];
  [out[i], out[j]] = [out[j]!, out[i]!];
  return out;
}

export function SettingsDialog({ stages, fields, onClose, onSaved }: { stages: Stage[]; fields: FieldDef[]; onClose(): void; onSaved(): void }) {
  const [s, setS] = useState(stages.map((x) => ({ id: x.id as string | undefined, name: x.name, count: x.count })));
  const [moves, setMoves] = useState<Record<string, string | null>>({});
  const [f, setF] = useState(fields.map((x) => ({ key: x.key as string | undefined, label: x.label, type: x.type, options: (x.options ?? []).join(', ') })));
  const save = useMutation({
    mutationFn: async () => {
      await peopleApi.putStages(s.map(({ id, name }) => ({ ...(id ? { id } : {}), name: name.trim() })), moves);
      await peopleApi.putFields(f.map(({ key, label, type, options }) => ({
        ...(key ? { key } : {}), label: label.trim(), type,
        ...(type === 'choice' ? { options: options.split(',').map((o) => o.trim()).filter(Boolean) } : {}),
      })));
    },
    onSuccess: () => { onSaved(); onClose(); },
  });
  const removeStage = (i: number) => {
    const gone = s[i]!;
    if (gone.id && gone.count) {
      const rest = s.filter((_, j) => j !== i);
      const to = window.prompt(`${gone.count} ${gone.count === 1 ? 'person is' : 'people are'} at ${gone.name}. Move them to which stage? (${rest.map((x) => x.name).join(', ')}; leave empty for no stage)`, rest[0]?.name ?? '');
      if (to === null) return;
      const target = rest.find((x) => x.name.toLowerCase() === to.trim().toLowerCase());
      setMoves({ ...moves, [gone.id]: target?.id ?? null });
    }
    setS(s.filter((_, j) => j !== i));
  };
  const stageNames = s.map((x) => x.name.trim().toLowerCase());
  const invalid = s.length === 0 || stageNames.some((n) => !n) || new Set(stageNames).size !== stageNames.length
    || f.some((x) => !x.label.trim() || (x.type === 'choice' && !x.options.trim()));

  return (
    <Dialog title="People settings" onClose={onClose} wide>
      <div className="space-y-6 text-sm" data-testid="people-settings-dialog">
        <section>
          <h3 className="font-semibold">Stages</h3>
          <p className="mb-2 text-xs text-muted">Every person has one stage or none. Every list uses the same stages.</p>
          {s.map((x, i) => (
            <div key={x.id ?? `new-${i}`} className="flex items-center gap-1.5 py-0.5">
              <input className="min-w-0 flex-1 rounded-md border border-border px-2 py-1" value={x.name} onChange={(e) => setS(s.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)))} aria-label="Stage name" />
              <span className="w-16 text-right text-xs text-muted">{x.id ? `${x.count} people` : 'new'}</span>
              <button className="rounded p-1 hover:bg-hover" title="Move up" onClick={() => setS(move(s, i, -1))}><ArrowUp className="size-3.5" /></button>
              <button className="rounded p-1 hover:bg-hover" title="Move down" onClick={() => setS(move(s, i, 1))}><ArrowDown className="size-3.5" /></button>
              <button className="rounded p-1 text-danger hover:bg-hover" title="Delete" disabled={s.length === 1} onClick={() => removeStage(i)}><Trash2 className="size-3.5" /></button>
            </div>
          ))}
          <button className="mt-1 inline-flex items-center gap-1 text-primary" onClick={() => setS([...s, { id: undefined, name: '', count: 0 }])}><Plus className="size-4" /> Add a stage</button>
        </section>

        <section>
          <h3 className="font-semibold">Extra fields</h3>
          <p className="mb-2 text-xs text-muted">Fields every person can have, beside name, email, company, title, phone and notes. Deleting a field deletes its values.</p>
          {f.map((x, i) => (
            <div key={x.key ?? `new-${i}`} className="flex flex-wrap items-center gap-1.5 py-0.5">
              <input className="min-w-0 flex-1 rounded-md border border-border px-2 py-1" value={x.label} placeholder="Label" onChange={(e) => setF(f.map((y, j) => (j === i ? { ...y, label: e.target.value } : y)))} aria-label="Field label" />
              <select className="rounded-md border border-border px-1.5 py-1" value={x.type} disabled={!!x.key} title={x.key ? 'A field keeps its type' : undefined} onChange={(e) => setF(f.map((y, j) => (j === i ? { ...y, type: e.target.value as FieldType } : y)))}>
                {TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
              {x.type === 'choice' && <input className="w-56 rounded-md border border-border px-2 py-1" value={x.options} placeholder="Options, separated by commas" onChange={(e) => setF(f.map((y, j) => (j === i ? { ...y, options: e.target.value } : y)))} />}
              <button className="rounded p-1 hover:bg-hover" title="Move up" onClick={() => setF(move(f, i, -1))}><ArrowUp className="size-3.5" /></button>
              <button className="rounded p-1 hover:bg-hover" title="Move down" onClick={() => setF(move(f, i, 1))}><ArrowDown className="size-3.5" /></button>
              <button className="rounded p-1 text-danger hover:bg-hover" title="Delete" onClick={() => (!x.key || window.confirm(`Delete the field ${x.label} and every person's value for it?`)) && setF(f.filter((_, j) => j !== i))}><Trash2 className="size-3.5" /></button>
            </div>
          ))}
          {f.length === 0 && <p className="text-xs text-muted">No extra fields yet.</p>}
          <button className="mt-1 inline-flex items-center gap-1 text-primary" onClick={() => setF([...f, { key: undefined, label: '', type: 'text', options: '' }])}><Plus className="size-4" /> Add a field</button>
        </section>

        {save.isError && <p className="text-danger">{errorText(save.error)}</p>}
        <div className="flex justify-end gap-2">
          <button className="rounded-md border border-border px-3 py-1" onClick={onClose}>Cancel</button>
          <button className="rounded-md bg-primary px-3 py-1 font-semibold text-white disabled:opacity-50" disabled={invalid || save.isPending} onClick={() => save.mutate()} data-testid="people-settings-save">Save</button>
        </div>
      </div>
    </Dialog>
  );
}
