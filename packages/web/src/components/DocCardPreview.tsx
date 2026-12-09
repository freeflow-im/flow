// The small picture on a Docs file's card in Chat (ReferenceChip): how a document starts, a sheet's first cells, the
// first slide, or the picture itself (@flow/shared/addresses' CardPreview). Asked for once the card comes near the
// view (GET /v1/references/preview), as the reader, and kept for the page's life by reference; a failure shows the
// file's icon, as a file with nothing to show does.
import { useEffect, useRef, useState } from 'react';
import type { CardPreview } from '@flow/shared';
import { useBoundApi } from '../lib/useBoundApi';
import { canViewDocsHere } from './DocsViewer';

/** Docs' own thumbnail of a file (its thumbnail view's picture, docs client/thumb.html), for a frame on the card. */
export function thumbAddress(refString: string, fileKind: string | undefined, title: string): string | null {
  const [, app, kind, id] = refString.split('/');
  if (app !== 'docs' || (kind !== 'sheet' && kind !== 'file') || !id) return null;
  const q = new URLSearchParams({ kind: kind === 'file' ? 'file' : (fileKind ?? 'doc'), title });
  return `/docs/thumb/${encodeURIComponent(id)}?${q}`;
}

/** Previews already asked for, by origin, organization and reference. */
const known = new Map<string, Promise<CardPreview>>();

/** The width and height of the picture, in CSS pixels (4:3, as Docs' thumbnails). */
export const CARD_PICTURE_W = 160;
export const CARD_PICTURE_H = 120;

function useNear<T extends Element>(): [React.RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || near) return;
    if (typeof IntersectionObserver === 'undefined') return setNear(true);
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setNear(true), { rootMargin: '400px' });
    io.observe(el);
    return () => io.disconnect();
  }, [near]);
  return [ref, near];
}

export default function DocCardPreview({ refString, organizationId, icon, fileKind, title }: { refString: string; organizationId: string; icon: string; fileKind?: string; title: string }) {
  const { api, blobUrl, serverOrigin } = useBoundApi();
  const [box, near] = useNear<HTMLDivElement>();
  // Where the suite serves this page, the card shows Docs' own thumbnail (a PDF's first page, the slide as drawn); a
  // page that cannot frame Docs signed in (the desktop app) draws the plain preview below.
  const thumb = canViewDocsHere(serverOrigin) ? thumbAddress(refString, fileKind, title) : null;
  const [card, setCard] = useState<CardPreview | null>(null);
  const [image, setImage] = useState<string | null>(null);
  const query = `workspace=${encodeURIComponent(organizationId)}&ref=${encodeURIComponent(refString)}`;

  useEffect(() => {
    if (!near || thumb) return;
    let alive = true;
    const key = `${serverOrigin}|${refString}`;
    let asked = known.get(key);
    if (!asked) {
      asked = api<{ card: CardPreview }>('GET', `/v1/references/preview?${query}`).then((r) => r.card);
      asked.catch(() => known.delete(key));
      known.set(key, asked);
    }
    asked.then((c) => alive && setCard(c), () => alive && setCard({ kind: 'none' }));
    return () => { alive = false; };
  }, [near, thumb, api, serverOrigin, refString, query]);

  useEffect(() => {
    if (card?.kind !== 'image') return;
    let alive = true;
    blobUrl(`/v1/references/preview/image?${query}`).then((u) => alive && setImage(u), () => alive && setCard({ kind: 'none' }));
    return () => { alive = false; };
  }, [card, blobUrl, query]);

  const frame = 'relative shrink-0 overflow-hidden rounded-md border border-hairline bg-white';
  const size = { width: CARD_PICTURE_W, height: CARD_PICTURE_H };
  if (thumb) {
    return (
      <div ref={box} data-testid="reference-preview" data-kind="thumb" aria-hidden className={frame} style={size}>
        {/* The card's button takes the click: the frame is only a picture. */}
        {near ? <iframe title="" tabIndex={-1} src={thumb} loading="lazy" className="pointer-events-none h-full w-full border-0" /> : <div className="h-full w-full animate-pulse bg-daypill/60" />}
      </div>
    );
  }
  let body: React.ReactNode;
  if (!card || (card.kind === 'image' && !image)) body = <div className="h-full w-full animate-pulse bg-daypill/60" />;
  else if (card.kind === 'text') body = <p className="m-0 h-full overflow-hidden px-2 py-1.5 text-left text-[7.5px] leading-[1.35] whitespace-pre-line text-ink-soft">{card.text}</p>;
  else if (card.kind === 'grid') {
    body = (
      <table className="w-full table-fixed border-collapse text-left text-[7.5px] text-ink-soft">
        <tbody>
          {card.rows.map((row, i) => (
            <tr key={i}>{row.map((cell, j) => <td key={j} className="h-[17px] truncate border border-hairline/70 px-1">{cell}</td>)}</tr>
          ))}
        </tbody>
      </table>
    );
  } else if (card.kind === 'slide') {
    body = (
      <div className="flex h-full w-full flex-col justify-center gap-1 px-3 text-left" style={{ background: card.bg, color: card.color }}>
        {card.title && <div className="truncate text-[10px] leading-tight font-bold">{card.title}</div>}
        {card.lines.map((l, i) => <div key={i} className="truncate text-[7px] leading-tight opacity-80">{l}</div>)}
      </div>
    );
  } else if (card.kind === 'image' && image) body = <img src={image} alt="" className="h-full w-full object-cover" />;
  else body = <div className="flex h-full w-full items-center justify-center bg-daypill/40 text-3xl">{icon}</div>;

  return (
    <div ref={box} data-testid="reference-preview" data-kind={card?.kind ?? 'pending'} aria-hidden className={frame} style={size}>
      {body}
    </div>
  );
}
