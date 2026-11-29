// Uploads already in a folder (web only: the desktop app's folder numbers a copy instead). Before a file is
// uploaded the browser asks whether the folder already holds one of the same name and the same bytes (SHA-256),
// and if so skips it. A file stored as it is (a PDF, a picture, any other file) is compared by its own bytes. A
// document made from an upload (Word, Excel, PowerPoint, Markdown, CSV) no longer holds the uploaded bytes, so the
// upload's name and hash are recorded with it, and count only while the document is as it was imported: same
// title, never saved since.
import { createHash } from 'node:crypto';
import { readFile } from '#runtime/fsp';
import type { DocKind, SheetMeta, StoredFile } from '../shared/types.ts';
import { allowed } from './access.ts';
import type { DB } from './db.ts';
import type { FileStore } from './files.ts';
import { scopeWhere, type ScopeArg, type ViewerArg } from './scope.ts';
import type { SheetStore } from './sheets.ts';

export const UPLOADS_DDL = `
  CREATE TABLE IF NOT EXISTS doc_uploads (
    doc_id TEXT PRIMARY KEY REFERENCES sheets(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    size INTEGER NOT NULL,
    sha256 TEXT NOT NULL,
    -- The document's title and updated_at when it was imported: a rename or a save since ends the match.
    title TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS doc_uploads_hash ON doc_uploads(sha256);
`;

export interface Upload {
  /** The file's name as uploaded (`notes.md`). */
  name: string;
  size: number;
  /** SHA-256 of its bytes, lowercase hex. */
  sha256: string;
}

export type UploadMatch = { kind: DocKind; id: string; title: string } | { kind: 'file'; id: string; title: string };

export const isSha256 = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);
/** An upload as a request names it (`name`, `size`, `sha256`), or null when one is missing or wrong. */
export function uploadOf(v: unknown): Upload | null {
  const o = (v ?? {}) as { name?: unknown; size?: unknown; sha256?: unknown };
  const size = Number(o.size);
  if (typeof o.name !== 'string' || !o.name || o.name.length > 1000 || !Number.isSafeInteger(size) || size < 0 || !isSha256(o.sha256)) return null;
  return { name: o.name, size, sha256: o.sha256 };
}
export const sha256Of = (data: Uint8Array): string => createHash('sha256').update(data).digest('hex');

export class Uploads {
  private db: DB;
  private sheets: SheetStore;
  private files: FileStore;

  constructor(db: DB, sheets: SheetStore, files: FileStore) {
    this.db = db;
    this.sheets = sheets;
    this.files = files;
  }

  /** Remember that a document was made from this upload, as it is now. Only by someone who may edit it. */
  record(who: ViewerArg, id: string, upload: Upload): SheetMeta | null {
    const r = this.sheets.find(id);
    if (!r || !allowed(this.db, who, 'sheet', r, 'editor')) return null;
    this.db
      .prepare('INSERT OR REPLACE INTO doc_uploads (doc_id, name, size, sha256, title, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, upload.name, upload.size, upload.sha256, r.title, r.updated_at);
    return this.sheets.get(who, id);
  }

  /** A file of this folder (of `scope`, as `who` sees it) that is this upload already, or null. */
  async match(who: ViewerArg, scope: ScopeArg, folder: string, upload: Upload): Promise<UploadMatch | null> {
    const where = scopeWhere(scope, 's');
    const doc = this.db
      .prepare(
        `SELECT s.id, s.kind, s.title FROM doc_uploads u JOIN sheets s ON s.id = u.doc_id
         WHERE ${where.sql} AND s.folder = ? AND u.name = ? AND u.size = ? AND u.sha256 = ? AND u.title = s.title AND u.updated_at = s.updated_at LIMIT 1`,
      )
      .get(...where.params, folder, upload.name, upload.size, upload.sha256) as { id: string; kind: DocKind; title: string } | undefined;
    if (doc) return doc;
    // Stored as it was uploaded: the name and size say which few are worth reading.
    const same = this.files.listIn(scope, folder).filter((f: StoredFile) => f.filename === upload.name && f.size === upload.size);
    for (const f of same) {
      const stored = this.files.get(who, f.id);
      if (!stored) continue;
      try {
        if (sha256Of(await readFile(stored.file)) === upload.sha256) return { kind: 'file', id: f.id, title: f.filename };
      } catch {
        // A file whose bytes are missing is not this upload.
      }
    }
    return null;
  }
}

