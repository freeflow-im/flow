// A Docs file opened from a conversation: Chat's viewer (the one a file posted in Chat opens in, Lightbox.tsx) with the
// file's own Docs page in a frame (`?embed=1`: no suite bar, folders or assistant), so it reads, and edits for one who
// may, without leaving Chat. "Open in Docs" opens it in its app in a new tab.
import { LightboxButton, LightboxShell } from './Lightbox';

/** The file's page in its frame: its address with `embed=1`. */
export function embedAddress(url: string, origin: string): string {
  const u = new URL(url, origin);
  u.searchParams.set('embed', '1');
  return u.href;
}

/** Whether a Docs file can open in the viewer: only where the suite serves Chat, so the frame is signed in as the page. */
export const canViewDocsHere = (serverOrigin: string) => typeof window !== 'undefined' && new URL(serverOrigin).origin === window.location.origin;

export default function DocsViewer({ url, title, kind, serverOrigin, onClose }: { url: string; title: string; kind: string; serverOrigin: string; onClose: () => void }) {
  const full = new URL(url, serverOrigin).href;
  return (
    <LightboxShell
      testId="docs-viewer"
      onClose={onClose}
      caption={`${title} · ${kind}`}
      actions={
        <LightboxButton testId="docs-viewer-open" title="Open in Docs" onClick={() => window.open(full, '_blank', 'noopener')}>
          Open in Docs ↗
        </LightboxButton>
      }
    >
      <iframe
        data-testid="docs-viewer-frame"
        title={title}
        src={embedAddress(url, serverOrigin)}
        className="h-[84vh] w-[min(1100px,92vw)] rounded-lg border-0 bg-white shadow-2xl"
      />
    </LightboxShell>
  );
}
