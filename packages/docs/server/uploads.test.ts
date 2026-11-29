import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from './app.ts';
import { mailbox, signUp } from './testing.ts';
import { uploadOf } from './uploads.ts';

let dir: string;
let app: Awaited<ReturnType<typeof buildApp>>;
const box = mailbox();

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'uploads-test-'));
  app = await buildApp({ dataDir: dir, sendMail: box.send, appUrl: 'https://sheets.test' });
});
afterAll(async () => {
  await app.close();
  rmSync(dir, { recursive: true, force: true });
});

const keyOf = (name: string, body: string) => ({ name, size: Buffer.byteLength(body), sha256: createHash('sha256').update(body).digest('hex') });
const q = (k: { name: string; size: number; sha256: string }, folder = '') => new URLSearchParams({ ...k, size: String(k.size), ...(folder ? { folder } : {}) }).toString();

describe('an upload the folder already has', () => {
  it('matches a stored file by its name and its bytes, in its own folder only', async () => {
    const { cookie } = await signUp(app, box, 'up1@x.com');
    const match = (k: ReturnType<typeof keyOf>, folder = '') => app.inject({ method: 'GET', url: `/api/library/upload-match?${q(k, folder)}`, headers: { cookie } });
    const k = keyOf('report.pdf', '%PDF-1.4 the report');
    expect((await match(k)).json()).toEqual({ match: null });

    const stored = (await app.inject({ method: 'POST', url: '/api/files', headers: { cookie, 'content-type': 'application/octet-stream', 'x-filename': 'report.pdf' }, payload: Buffer.from('%PDF-1.4 the report') })).json().file;
    expect((await match(k)).json().match).toEqual({ kind: 'file', id: stored.id, title: 'report.pdf' });

    // Same name, other bytes (even of the same size); same bytes, other name; another folder: not there.
    expect((await match(keyOf('report.pdf', '%PDF-1.4 the rep0rt'))).json().match).toBeNull();
    expect((await match(keyOf('report 2.pdf', '%PDF-1.4 the report'))).json().match).toBeNull();
    expect((await app.inject({ method: 'POST', url: '/api/folders', headers: { cookie }, payload: { name: 'other' } })).statusCode).toBe(200);
    expect((await match(k, 'other')).json().match).toBeNull();

    // Someone else's files are not theirs to match.
    const { cookie: other } = await signUp(app, box, 'up2@x.com');
    expect((await app.inject({ method: 'GET', url: `/api/library/upload-match?${q(k)}`, headers: { cookie: other } })).json().match).toBeNull();
  });

  it('matches a document made from an upload while it is as it was imported', async () => {
    const { cookie } = await signUp(app, box, 'up3@x.com');
    const text = '# Notes\n\nhello';
    const k = keyOf('notes.md', text);
    const match = async () => (await app.inject({ method: 'GET', url: `/api/library/upload-match?${q(k)}`, headers: { cookie } })).json().match;

    const { doc } = (await app.inject({ method: 'POST', url: '/api/markdown', headers: { cookie }, payload: { title: 'Notes', text } })).json();
    expect(await match()).toBeNull(); // nothing recorded yet
    let res = await app.inject({ method: 'POST', url: '/api/library/upload-record', headers: { cookie }, payload: { id: doc.id, ...k } });
    expect(res.statusCode).toBe(200);
    expect(await match()).toEqual({ kind: 'markdown', id: doc.id, title: 'Notes' });

    // Not by someone who may not edit it.
    const { cookie: other } = await signUp(app, box, 'up4@x.com');
    res = await app.inject({ method: 'POST', url: '/api/library/upload-record', headers: { cookie: other }, payload: { id: doc.id, ...k } });
    expect(res.statusCode).toBe(404);

    // Once saved, the document is no longer the upload: the same file is imported again.
    res = await app.inject({ method: 'PUT', url: `/api/markdown/${doc.id}`, headers: { cookie }, payload: { doc: { version: 1, text: '# Notes\n\nedited' }, rev: doc.updatedAt } });
    expect(res.statusCode).toBe(200);
    expect(await match()).toBeNull();
  });

  it('refuses a request that does not say the name, size and hash', async () => {
    const { cookie } = await signUp(app, box, 'up5@x.com');
    const res = await app.inject({ method: 'GET', url: '/api/library/upload-match?name=a.md&size=3&sha256=nothex', headers: { cookie } });
    expect(res.statusCode).toBe(400);
    expect(uploadOf({ name: 'a', size: -1, sha256: 'a'.repeat(64) })).toBeNull();
    expect(uploadOf({ name: 'a', size: '3', sha256: 'a'.repeat(64) })).toEqual({ name: 'a', size: 3, sha256: 'a'.repeat(64) });
  });
});
