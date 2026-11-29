// Images in community email already delivered (#492). Community email left Chat (docs/specs/people.md §10); new email
// is sent by the broadcast module (src/broadcast). This read is all that stays, so the pictures in mail people already
// have keep loading: a mail client fetches them with no session, and the token is the whole access check.
import { and, eq, isNull } from 'drizzle-orm';
import { config } from '../config.js';
import { db, schema } from '../db/index.js';
import { notFound } from '../lib/errors.js';
import { blobStore } from '../storage/index.js';
import { readBlob } from './files.js';

const { files, workspaceEmailImages } = schema;

export type EmailImageDownload =
  | { redirect: string }
  | { content: { data: Buffer; mimeType: string } };

/** One image by its token. */
export async function getEmailImage(token: string): Promise<EmailImageDownload> {
  const rows = await db
    .select({ storageKey: files.storageKey, encKeyId: files.encKeyId, mimeType: files.mimeType })
    .from(workspaceEmailImages)
    .innerJoin(files, eq(files.id, workspaceEmailImages.fileId))
    .where(and(eq(workspaceEmailImages.token, token), isNull(files.deletedAt)))
    .limit(1);
  const f = rows[0];
  if (!f) throw notFound('image not found');

  if (!f.encKeyId) {
    // `inline`, not `attachment`: this URL is the src of an <img>, and a download disposition makes some clients refuse
    // to paint it.
    const url = await blobStore().presignGet(f.storageKey, {
      contentType: f.mimeType,
      inline: true,
      ttlSeconds: config.presignGetTtlSeconds,
    });
    if (url) return { redirect: url };
  }
  return { content: { data: await readBlob(f.storageKey, f.encKeyId), mimeType: f.mimeType } };
}
