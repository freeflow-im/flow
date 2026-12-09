// The side panel's Docs tab: Docs' own panel page (/docs/panel, docs/specs/side-panel.md §5) in a frame, as Mail shows it.
// A file dragged out of it lands in the message box as its address (Composer.tsx); the frame says when a drag starts
// and ends (`flow:drag`), since a browser may hide a frame's drag data from this page. A file it asks to open opens in Docs.
import { useEffect, useRef } from 'react';
import { isOpenMessage, noteRelayedDrag } from '@flow/suite-bar';
import { useBoundApi } from '../lib/useBoundApi';

export default function DocsPanelFrame() {
  const { serverOrigin } = useBoundApi();
  const frame = useRef<HTMLIFrameElement>(null);
  const src = new URL('/docs/panel?host=chat', serverOrigin);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== src.origin || e.source !== frame.current?.contentWindow) return;
      const data = e.data as { type?: unknown; ref?: unknown } | null;
      if (data?.type === 'flow:drag') noteRelayedDrag(data.ref);
      else if (data?.type === 'flow:dragend') noteRelayedDrag(null);
      else if (isOpenMessage(data)) window.open(new URL(data.href, src).href, '_blank', 'noopener');
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      noteRelayedDrag(null);
    };
  }, [src.origin, src.href]);

  return <iframe ref={frame} data-testid="docs-panel-frame" title="Docs" src={src.href} className="min-h-0 w-full flex-1 border-0 bg-white" />;
}
