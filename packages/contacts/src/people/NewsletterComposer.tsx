// Email a People list (docs/specs/people.md §13), from Chat's community email composer: a subject, a From name, a
// Markdown body with pasted images, a Preview the server renders with the same code that sends, "Send test to me", then
// "Review & send", which says how many people it reaches and how many are skipped because they opted out.
import { useEffect, useRef, useState } from 'react';
import { peopleApi, type Newsletter, type PeopleList } from './api';
import {
  applyImagePaste, imagesFromClipboard, pastedImageMarkdown, pastedImageUrls, removeUploadPlaceholder, replaceUploadPlaceholder, uploadPlaceholder,
} from './imagePaste';
import { Dialog } from './PeopleView';

const SUBJECT_MAX = 200;
const BODY_MAX = 50_000;
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
export const peopleLabel = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;

export function NewsletterComposer({ list, defaultFrom, onClose, onSent }: {
  list: PeopleList;
  /** The From name to start with: the sender's own name. */
  defaultFrom: string;
  onClose(): void;
  onSent(n: Newsletter): void;
}) {
  const [subject, setSubject] = useState('');
  const [fromName, setFromName] = useState(defaultFrom);
  const [markdown, setMarkdown] = useState('');
  const [tab, setTab] = useState<'write' | 'preview'>('write');
  const [confirming, setConfirming] = useState(false);
  const [preview, setPreview] = useState<{ html: string; recipients: number; optedOut: number } | null>(null);
  const [counts, setCounts] = useState<{ recipients: number; optedOut: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<'test' | 'send' | null>(null);
  const [uploading, setUploading] = useState(0);
  const pasteSeq = useRef(0);
  const ready = subject.trim() && markdown.trim() && fromName.trim() && uploading === 0;

  // Who it reaches, from the server that decides it.
  useEffect(() => {
    let live = true;
    peopleApi.previewNewsletter({ markdown: '', listId: list.id }).then((r) => live && setCounts({ recipients: r.recipients, optedOut: r.optedOut }), () => {});
    return () => { live = false; };
  }, [list.id]);

  // The preview, when someone looks at it: on the Preview tab and on the confirm step, never a stale one.
  useEffect(() => {
    if ((tab !== 'preview' && !confirming) || !markdown.trim()) return;
    let live = true;
    setPreview(null);
    peopleApi.previewNewsletter({ markdown, fromName: fromName.trim() || undefined, listId: list.id })
      .then((r) => { if (live) { setPreview(r); setCounts({ recipients: r.recipients, optedOut: r.optedOut }); } }, (e) => live && setError(errorText(e)));
    return () => { live = false; };
  }, [tab, confirming, markdown, fromName, list.id]);

  const uploadPasted = async (n: number, file: File) => {
    setUploading((c) => c + 1);
    try {
      const url = await peopleApi.uploadImage(file);
      setMarkdown((md) => replaceUploadPlaceholder(md, n, pastedImageMarkdown(url)));
    } catch (e) {
      setMarkdown((md) => removeUploadPlaceholder(md, n));
      setError(`That image could not be added: ${errorText(e)}`);
    } finally {
      setUploading((c) => c - 1);
    }
  };

  /** No image on the clipboard: the browser's own paste, undo included. */
  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const images = imagesFromClipboard(e.clipboardData);
    if (!images.length) return;
    e.preventDefault();
    const el = e.currentTarget;
    const ns = images.map(() => (pasteSeq.current += 1));
    const { value, caret } = applyImagePaste({ value: markdown, selectionStart: el.selectionStart, selectionEnd: el.selectionEnd, text: e.clipboardData.getData('text/plain'), placeholders: ns.map(uploadPlaceholder) });
    setMarkdown(value);
    requestAnimationFrame(() => { el.selectionStart = caret; el.selectionEnd = caret; });
    images.forEach((file, i) => void uploadPasted(ns[i]!, file));
  };

  const draft = () => ({ listId: list.id, subject: subject.trim(), markdown: markdown.trim(), fromName: fromName.trim() });
  const sendTest = async () => {
    setBusy('test'); setError(null); setNotice(null);
    try { setNotice(`Test sent to ${(await peopleApi.testNewsletter(draft())).sentTo}`); } catch (e) { setError(errorText(e)); } finally { setBusy(null); }
  };
  const send = async () => {
    setBusy('send'); setError(null);
    try { onSent(await peopleApi.sendNewsletter(draft())); } catch (e) { setError(errorText(e)); setConfirming(false); } finally { setBusy(null); }
  };
  const images = pastedImageUrls(markdown);

  return (
    <Dialog title={`Email ${list.name}`} onClose={onClose} wide>
      <div className="space-y-3 text-sm" data-testid="newsletter-composer">
        <p className="text-muted" data-testid="newsletter-recipients">
          To <strong className="text-ink">{list.name}</strong>
          {counts ? ` — ${peopleLabel(counts.recipients)}${counts.optedOut ? `, ${counts.optedOut} opted out and skipped` : ''}` : ''}
        </p>
        <div className="flex gap-3">
          <label className="block flex-1">
            <span className="text-xs text-muted">Subject</span>
            <input className="mt-0.5 w-full rounded-md border border-border px-2 py-1" maxLength={SUBJECT_MAX} value={subject} onChange={(e) => setSubject(e.target.value)} autoFocus data-testid="newsletter-subject" />
          </label>
          <label className="block w-56">
            <span className="text-xs text-muted">From name</span>
            <input className="mt-0.5 w-full rounded-md border border-border px-2 py-1" maxLength={80} value={fromName} onChange={(e) => setFromName(e.target.value)} data-testid="newsletter-from" />
          </label>
        </div>
        <div className="flex gap-4 border-b border-hairline">
          {(['write', 'preview'] as const).map((t) => (
            <button key={t} className={`-mb-px border-b-2 px-1 pb-1.5 capitalize ${tab === t ? 'border-primary font-semibold text-primary' : 'border-transparent text-muted'}`} onClick={() => setTab(t)} data-testid={`newsletter-tab-${t}`}>{t}</button>
          ))}
        </div>
        {tab === 'write' ? (
          <>
            <textarea
              className="min-h-[240px] w-full rounded-md border border-border px-3 py-2 font-mono text-[13px] leading-relaxed"
              maxLength={BODY_MAX}
              placeholder={'# November news\n\nWrite in **Markdown**. Paste a screenshot to add a picture.'}
              value={markdown}
              onChange={(e) => setMarkdown(e.target.value)}
              onPaste={onPaste}
              data-testid="newsletter-body"
            />
            {images.length > 0 && (
              <div className="flex flex-wrap gap-2">{images.map((u) => <img key={u} src={u} alt="" className="h-14 rounded border border-hairline object-cover" />)}</div>
            )}
            {uploading > 0 && <p className="text-xs text-muted">Adding {uploading === 1 ? 'an image' : `${uploading} images`}…</p>}
          </>
        ) : (
          <EmailPreview html={preview?.html} empty={!markdown.trim()} />
        )}
        {notice && <p className="rounded-md bg-selected-blue px-3 py-1.5" data-testid="newsletter-notice">{notice}</p>}
        {error && <p className="text-danger" data-testid="newsletter-error">{error}</p>}

        {confirming ? (
          <div className="space-y-3 rounded-md border border-border bg-panel p-3" data-testid="newsletter-confirm">
            <p className="font-semibold">Send “{subject.trim()}” to {counts ? peopleLabel(counts.recipients) : 'this list'}?</p>
            <p className="text-xs text-muted">It goes from FreeFlow’s address named “{fromName.trim()}”; replies come to you. Everyone gets an unsubscribe link. It cannot be taken back once it has gone.</p>
            <EmailPreview html={preview?.html} empty={false} />
            <div className="flex justify-end gap-2">
              <button className="rounded-md border border-border px-3 py-1" onClick={() => setConfirming(false)}>Back</button>
              <button className="rounded-md bg-primary px-3 py-1 font-semibold text-white disabled:opacity-50" disabled={busy !== null || !counts?.recipients} onClick={() => void send()} data-testid="newsletter-send">
                {busy === 'send' ? 'Sending…' : 'Send now'}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex justify-end gap-2">
            <button className="rounded-md border border-border px-3 py-1" onClick={onClose}>Cancel</button>
            <button className="rounded-md border border-border px-3 py-1 disabled:opacity-50" disabled={!ready || busy !== null} onClick={() => void sendTest()} data-testid="newsletter-test">
              {busy === 'test' ? 'Sending test…' : 'Send test to me'}
            </button>
            <button className="rounded-md bg-primary px-3 py-1 font-semibold text-white disabled:opacity-50" disabled={!ready} onClick={() => setConfirming(true)} data-testid="newsletter-review">Review &amp; send</button>
          </div>
        )}
      </div>
    </Dialog>
  );
}

/**
 * The email as the server renders it, in a frame so its styles stay its own. Scripts stay blocked (the server's renderer
 * removes them anyway); the frame keeps the page's origin, or a browser refuses its pictures from the suite's own host.
 */
function EmailPreview({ html, empty }: { html: string | undefined; empty: boolean }) {
  if (empty) return <p className="min-h-[240px] rounded-md border border-border p-3 text-faint">Nothing to preview yet.</p>;
  if (!html) return <p className="min-h-[240px] rounded-md border border-border p-3 text-muted">Rendering…</p>;
  return <iframe title="Email preview" srcDoc={html} sandbox="allow-same-origin" className="h-[360px] w-full rounded-md border border-border bg-white" data-testid="newsletter-preview" />;
}
