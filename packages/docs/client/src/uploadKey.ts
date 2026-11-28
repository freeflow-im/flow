/** What the server compares an upload with a folder's files by (server/uploads.ts): its name, size and SHA-256. */
import type { UploadKey } from './api.ts';

const hex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');

/** The upload key of a file; null where the browser cannot hash (no `crypto.subtle` outside a secure page), when the file is imported as before. */
export async function uploadKeyOf(file: File): Promise<UploadKey | null> {
  if (!globalThis.crypto?.subtle) return null;
  try {
    return { name: file.name, size: file.size, sha256: hex(await crypto.subtle.digest('SHA-256', await file.arrayBuffer())) };
  } catch {
    return null;
  }
}
