// The Files tab's "Shared from Docs" section: the Docs files shared with the channel (its `channel:<id>` grants, from the
// share index: GET /v1/channels/:id/shared), newest first. Each opens in Docs. Nothing shows when there are none or the
// server has no share index (a server without Docs answers 404, and the section stays away).
import { useEffect, useState } from 'react';
import { iconOf } from '@flow/suite-bar';
import { useBoundApi } from '../lib/useBoundApi';

export interface ChannelShare { ref: string; kind: string; title: string; role: string; grantedBy: string; at: number; url: string }

/** "Can view" / "Can edit": what sharing with the channel gives its members. */
export const roleLabel = (role: string) => (role === 'editor' || role === 'manager' ? 'Can edit' : 'Can view');

export default function ChannelDocsShares({ channelId, workspaceId }: { channelId: string; workspaceId: string | null }) {
  const { api, serverOrigin } = useBoundApi();
  const [shares, setShares] = useState<ChannelShare[]>([]);

  useEffect(() => {
    if (!workspaceId) return;
    let alive = true;
    api<{ shares: ChannelShare[] }>('GET', `/v1/channels/${encodeURIComponent(channelId)}/shared?workspace=${encodeURIComponent(workspaceId)}`).then(
      (r) => alive && setShares(r.shares.filter((s) => s.ref.split('/')[1] === 'docs' && s.url)),
      () => alive && setShares([]),
    );
    return () => { alive = false; };
  }, [api, channelId, workspaceId]);

  if (shares.length === 0) return null;
  return (
    <section data-testid="files-docs-shares" className="mb-2 border-b border-hairline pb-2">
      <p className="px-1.5 pb-1 text-[11.5px] font-semibold tracking-wide text-faint uppercase">Shared from Docs</p>
      {shares.map((s) => {
        const [, app = 'docs', kind = 'sheet'] = s.ref.split('/');
        return (
          <a key={s.ref} data-testid="files-docs-share" href={new URL(s.url, serverOrigin).href} target="_blank" rel="noopener"
            className="flex items-center gap-2.5 rounded-lg px-1.5 py-1.5 hover:bg-daypill/60">
            <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-daypill/70 text-base">{iconOf(app, kind, s.kind)}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-semibold text-ink">{s.title || 'Untitled'}</span>
              <span className="block truncate text-[12px] text-muted">{roleLabel(s.role)} · {new Date(s.at).toLocaleDateString([], { month: 'short', day: 'numeric' })}</span>
            </span>
          </a>
        );
      })}
    </section>
  );
}
