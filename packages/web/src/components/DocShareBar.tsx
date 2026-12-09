// The share bar above the message box: a link to a Docs file that some people in the channel cannot open offers to share
// the file with the channel (a `channel:<id>` grant, decision_log 2026-12-08) before the message goes. It asks the
// server (GET /v1/references/reach) as the draft settles, and shares with POST /v1/references/share, which posts no
// "shared with this channel" line: the message carries the link. Sending is never held up by it.
import { useEffect, useMemo, useState } from 'react';
import { referencesIn, useResolvedReferences } from '../lib/references';
import { useBoundApi } from '../lib/useBoundApi';

/** What the server says of one file the draft links to. */
export interface Reach { ref: string; role: string; missing: number; guests: number; names: string[] }
interface ReachAnswer { channel: { id: string; name: string | null; kind: string }; references: Reach[] }

/** How long the draft must rest before the bar asks. */
const SETTLE_MS = 400;

/** "Ann, Bob and 3 others" / "3 people": who cannot open it, as the bar says it. */
export function whoCannot(r: Pick<Reach, 'missing' | 'names'>): string {
  if (r.names.length === 0 || r.names.length < Math.min(r.missing, 2)) return r.missing === 1 ? '1 person' : `${r.missing} people`;
  const rest = r.missing - r.names.length;
  if (rest <= 0) return r.names.length === 1 ? r.names[0]! : `${r.names.slice(0, -1).join(', ')} and ${r.names[r.names.length - 1]}`;
  return `${r.names.join(', ')} and ${rest} ${rest === 1 ? 'other' : 'others'}`;
}

/** The first file that needs the bar: one some people cannot open, not dismissed. */
export function needsBar(refs: readonly Reach[], dismissed: ReadonlySet<string>): Reach | undefined {
  return refs.find((r) => r.missing > 0 && !dismissed.has(r.ref));
}

const canShare = (role: string) => role === 'owner' || role === 'manager';

export default function DocShareBar({ text, channelId, workspaceId, testPrefix }: { text: string; channelId: string; workspaceId: string | null; testPrefix: string }) {
  const { api, serverOrigin } = useBoundApi();
  const refs = useMemo(
    () => (workspaceId ? referencesIn(text, serverOrigin, workspaceId).filter((f) => f.reference.app === 'docs').map((f) => f.ref) : []),
    [text, serverOrigin, workspaceId],
  );
  const key = refs.join(',');
  const [answer, setAnswer] = useState<{ key: string; data: ReachAnswer } | null>(null);
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set());
  const [role, setRole] = useState<'viewer' | 'editor'>('viewer');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asked, setAsked] = useState(0);

  useEffect(() => {
    if (!key || !workspaceId) return;
    let alive = true;
    const timer = setTimeout(() => {
      api<ReachAnswer>('GET', `/v1/references/reach?workspace=${encodeURIComponent(workspaceId)}&channel=${encodeURIComponent(channelId)}&refs=${refs.map(encodeURIComponent).join(',')}`).then(
        (data) => alive && setAnswer({ key: `${channelId}|${key}`, data }),
        () => {},
      );
    }, SETTLE_MS);
    return () => { alive = false; clearTimeout(timer); };
    // The key is the request: the files linked, for this channel; `asked` asks again after a share.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, channelId, workspaceId, asked]);

  // A notice stays only while the draft still holds a link (it goes once the message is sent).
  useEffect(() => { if (!key) setNotice(null); }, [key]);

  const data = answer?.key === `${channelId}|${key}` ? answer.data : null;
  const target = data ? needsBar(data.references, dismissed) : undefined;
  const titles = useResolvedReferences(api, serverOrigin, workspaceId, target ? [target.ref] : []);

  if (!target || !data) {
    return notice ? <p data-testid={`${testPrefix}-share-done`} className="mb-1.5 px-1 text-xs text-muted">{notice}</p> : null;
  }
  const resolved = titles.get(target.ref);
  const title = resolved && !resolved.denied ? resolved.title : 'this file';
  const where = data.channel.kind === 'standard' && data.channel.name ? `#${data.channel.name}` : 'this conversation';
  const guests = target.guests > 0 ? ` (${target.guests === 1 ? 'includes 1 guest' : `includes ${target.guests} guests`})` : '';

  const share = async () => {
    if (!workspaceId) return;
    setBusy(true);
    setError(null);
    try {
      await api('POST', '/v1/references/share', { workspace: workspaceId, channel: channelId, ref: target.ref, role });
      setNotice(`Shared ${title} with ${where}${role === 'editor' ? ' (can edit)' : ''}.`);
      setAsked((n) => n + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not share the file.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div data-testid={`${testPrefix}-share-bar`} data-ref={target.ref}
      className="mb-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 rounded-lg border border-hairline bg-daypill/50 px-3 py-2 text-sm">
      <span className="min-w-0">
        <span aria-hidden>🔒 </span>
        {whoCannot(target)} in {where} can&rsquo;t open <span className="font-semibold">{title}</span>{guests}.
        {!canShare(target.role) && <span className="text-muted"> Only people who manage it can share it.</span>}
        {error && <span data-testid={`${testPrefix}-share-error`} className="text-red-600"> {error}</span>}
      </span>
      <span className="flex shrink-0 items-center gap-2">
        {canShare(target.role) && (
          <>
            <button type="button" data-testid={`${testPrefix}-share-channel`} disabled={busy} onMouseDown={(e) => e.preventDefault()} onClick={() => void share()}
              className="rounded bg-accent px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-60">
              Share with {where}
            </button>
            <select data-testid={`${testPrefix}-share-role`} value={role} onChange={(e) => setRole(e.target.value as 'viewer' | 'editor')} aria-label="Access"
              className="rounded border border-hairline bg-white px-1.5 py-[3px] text-xs text-ink-soft">
              <option value="viewer">Can view</option>
              <option value="editor">Can edit</option>
            </select>
          </>
        )}
        <button type="button" data-testid={`${testPrefix}-share-dismiss`} onMouseDown={(e) => e.preventDefault()} onClick={() => setDismissed((d) => new Set([...d, target.ref]))}
          className="rounded px-2 py-1 text-xs text-faint hover:bg-daypill">
          {canShare(target.role) ? 'Not now' : 'OK'}
        </button>
      </span>
    </div>
  );
}
