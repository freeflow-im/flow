// The file a thumbnail page shows (main.tsx), from its address.
import type { LibraryItem, LibraryKind } from '../components/FileLibrary.tsx';

const KINDS: LibraryKind[] = ['sheet', 'deck', 'doc', 'markdown', 'whiteboard', 'file'];

/** The file this page shows: its id from the address, its kind, name and last change from the query. */
export function thumbItem(pathname: string, search: string): LibraryItem | null {
  const id = /\/thumb\/([^/?#]+)\/?$/.exec(pathname)?.[1];
  if (!id) return null;
  const q = new URLSearchParams(search);
  const kind = KINDS.find((k) => k === q.get('kind')) ?? 'file';
  return { id: decodeURIComponent(id), kind, title: q.get('title') ?? '', updatedAt: q.get('t') ?? '' } as LibraryItem;
}
