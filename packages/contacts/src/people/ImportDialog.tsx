// Import people from a CSV file (docs/specs/people.md §8, §11.3): pick a file; match each column to a field (the server's
// guesses filled in); choose a list and a stage; the preview counts new, updated and skipped rows; then import and report.
// The preview and the import run the same plan on the server, so what the preview says is what the import does.
import { useEffect, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Upload } from 'lucide-react';
import { peopleApi, type FieldDef, type ImportInput, type ImportReport, type PeopleList, type Stage } from './api';
import { mappingProblem, targetOptions } from './lib';
import { Dialog } from './PeopleView';

const MAX_BYTES = 5 * 1024 * 1024;
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function ImportDialog({ lists, stages, fields, defaultList, onClose, onImported }: {
  lists: PeopleList[]; stages: Stage[]; fields: FieldDef[]; defaultList: string | null;
  onClose(): void; onImported(listId: string | undefined): void;
}) {
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [mapping, setMapping] = useState<string[] | null>(null);
  const [listChoice, setListChoice] = useState<string>(defaultList ?? '');
  const [newListName, setNewListName] = useState('');
  const [stageId, setStageId] = useState('');
  const [stageFor, setStageFor] = useState<'new' | 'all'>('new');
  const [done, setDone] = useState<ImportReport | null>(null);

  const input = (): ImportInput => ({
    csv: file!.text,
    ...(mapping ? { mapping } : {}),
    ...(listChoice === 'new' ? (newListName.trim() ? { newListName: newListName.trim() } : {}) : listChoice ? { listId: listChoice } : {}),
    ...(stageId ? { stageId, stageFor } : {}),
  });
  const preview = useMutation({ mutationFn: (b: ImportInput) => peopleApi.preview(b) });
  const run = useMutation({ mutationFn: (b: ImportInput) => peopleApi.import(b), onSuccess: (r) => { setDone(r); onImported(r.listId); } });

  // A new file: ask for the server's guesses, then keep them as the mapping to edit.
  useEffect(() => {
    if (!file) return;
    setMapping(null);
    preview.mutate({ csv: file.text }, { onSuccess: (r) => setMapping(r.columns.map((c) => c.target)) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);
  // A changed mapping or option: preview again.
  const problem = mapping ? mappingProblem(mapping) : null;
  const key = JSON.stringify([mapping, listChoice, newListName, stageId, stageFor]);
  useEffect(() => {
    if (!file || !mapping || problem) return;
    const t = setTimeout(() => preview.mutate(input()), 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const pick = async (f: File | undefined) => {
    setFileError(null);
    if (!f) return;
    if (f.size > MAX_BYTES) { setFileError('That file is larger than 5 MB. Split it into smaller files.'); return; }
    setFile({ name: f.name, text: await f.text() });
  };

  if (done) {
    return (
      <Dialog title="Import finished" onClose={onClose}>
        <div className="space-y-3 text-sm" data-testid="import-report">
          <p><strong>{done.added}</strong> added, <strong>{done.updated}</strong> updated, <strong>{done.skipped}</strong> skipped.</p>
          {done.newFields.length > 0 && <p className="text-muted">New fields: {done.newFields.map((f) => f.header).join(', ')}.</p>}
          <BadRows report={done} />
          <div className="flex justify-end"><button className="rounded-md bg-primary px-3 py-1 font-semibold text-white" onClick={onClose}>Done</button></div>
        </div>
      </Dialog>
    );
  }

  const report = preview.data;
  const options = targetOptions(fields);
  return (
    <Dialog title="Import people" onClose={onClose} wide>
      <div className="space-y-5 text-sm" data-testid="import-dialog">
        <label
          className="flex cursor-pointer flex-col items-center gap-2 rounded-lg border-2 border-dashed border-border p-6 text-center hover:bg-hover"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); void pick(e.dataTransfer.files[0]); }}
        >
          <Upload className="size-6 text-muted" />
          <span>{file ? <><strong>{file.name}</strong> — choose another file</> : 'Drop a CSV file here, or click to choose one'}</span>
          <span className="text-xs text-muted">The first row names the columns. One column must hold email addresses. At most 10,000 rows.</span>
          <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => void pick(e.target.files?.[0])} data-testid="import-file" />
        </label>
        {fileError && <p className="text-danger">{fileError}</p>}

        {file && mapping && report && (
          <>
            <section>
              <h3 className="mb-2 font-semibold">Match the columns</h3>
              <table className="w-full text-left" data-testid="import-mapping">
                <thead className="text-xs text-muted"><tr><th className="py-1 pr-2 font-medium">Column</th><th className="py-1 pr-2 font-medium">First values</th><th className="py-1 font-medium">Goes to</th></tr></thead>
                <tbody>
                  {report.columns.map((c, i) => (
                    <tr key={i} className="border-t border-hairline">
                      <td className="py-1 pr-2 font-medium">{c.header || <span className="text-faint">Column {i + 1}</span>}</td>
                      <td className="max-w-64 truncate py-1 pr-2 text-muted">{c.sample.filter(Boolean).join(', ')}</td>
                      <td className="py-1">
                        <select className="rounded-md border border-border px-1.5 py-0.5" value={mapping[i]} onChange={(e) => setMapping(mapping.map((t, j) => (j === i ? e.target.value : t)))} aria-label={`Field for ${c.header}`}>
                          {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {problem && <p className="mt-2 text-danger">{problem}</p>}
            </section>

            <section className="flex flex-wrap gap-6">
              <label className="block">
                <span className="text-xs text-muted">Add everyone to a list</span>
                <select className="mt-0.5 block rounded-md border border-border px-1.5 py-1" value={listChoice} onChange={(e) => setListChoice(e.target.value)} data-testid="import-list">
                  <option value="">No list</option>
                  {lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                  <option value="new">New list…</option>
                </select>
                {listChoice === 'new' && <input className="mt-1 block rounded-md border border-border px-2 py-1" placeholder="Name of the new list" value={newListName} onChange={(e) => setNewListName(e.target.value)} />}
              </label>
              <label className="block">
                <span className="text-xs text-muted">Give a stage</span>
                <select className="mt-0.5 block rounded-md border border-border px-1.5 py-1" value={stageId} onChange={(e) => setStageId(e.target.value)} data-testid="import-stage">
                  <option value="">No stage</option>
                  {stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
                {stageId && (
                  <select className="mt-1 block rounded-md border border-border px-1.5 py-1" value={stageFor} onChange={(e) => setStageFor(e.target.value as 'new' | 'all')}>
                    <option value="new">to new people only</option>
                    <option value="all">to everyone in the file</option>
                  </select>
                )}
              </label>
            </section>

            <section className="rounded-md bg-panel p-3" data-testid="import-preview">
              <p>
                <strong>{report.added}</strong> new, <strong>{report.updated}</strong> will be updated, <strong>{report.skipped}</strong> will be skipped
                {report.duplicates ? `, ${report.duplicates} repeated ${report.duplicates === 1 ? 'address' : 'addresses'} (the last row wins)` : ''}.
              </p>
              {report.newFields.length > 0 && <p className="text-muted">New fields: {report.newFields.map((f) => f.header).join(', ')}.</p>}
              <BadRows report={report} />
            </section>
          </>
        )}
        {preview.isPending && !report && file && <p className="text-muted">Reading the file…</p>}
        {preview.isError && <p className="text-danger">{errorText(preview.error)}</p>}
        {run.isError && <p className="text-danger">{errorText(run.error)}</p>}

        <div className="flex justify-end gap-2">
          <button className="rounded-md border border-border px-3 py-1" onClick={onClose}>Cancel</button>
          <button
            className="rounded-md bg-primary px-3 py-1 font-semibold text-white disabled:opacity-50"
            disabled={!file || !mapping || !!problem || !report || run.isPending || report.added + report.updated === 0 || (listChoice === 'new' && !newListName.trim())}
            onClick={() => run.mutate(input())}
            data-testid="import-run"
          >
            {run.isPending ? 'Importing…' : report ? `Import ${report.added + report.updated} ${report.added + report.updated === 1 ? 'person' : 'people'}` : 'Import'}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

function BadRows({ report }: { report: ImportReport }) {
  if (!report.bad.length) return null;
  return (
    <details className="mt-1">
      <summary className="cursor-pointer text-muted">Rows that will be skipped</summary>
      <ul className="mt-1 max-h-40 overflow-y-auto text-xs">
        {report.bad.map((b) => <li key={b.row}>Row {b.row}: {b.reason}</li>)}
        {report.skipped > report.bad.length && <li className="text-muted">and {report.skipped - report.bad.length} more</li>}
      </ul>
    </details>
  );
}
