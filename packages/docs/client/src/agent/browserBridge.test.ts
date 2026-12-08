import { afterEach, describe, expect, it, vi } from 'vitest';
import { BROWSER_EXTENSION_DEV_ID, BROWSER_EXTENSION_STORE_ID, checkBrowserExtension, browserExtensionPresent, runWebTool, WebToolError } from './browserBridge.ts';

type Answer = Record<string, unknown> | undefined;

/** A stand-in for chrome.runtime, answering every message with `reply`. */
function fakeExtension(reply: (message: { type: string; name?: string }, id: string) => Answer) {
  const sent: { id: string; message: unknown }[] = [];
  (globalThis as { chrome?: unknown }).chrome = {
    runtime: {
      sendMessage(id: string, message: { type: string }, callback: (a: Answer) => void) {
        sent.push({ id, message });
        queueMicrotask(() => callback(reply(message, id)));
      },
    },
  };
  return sent;
}

afterEach(() => {
  delete (globalThis as { chrome?: unknown }).chrome;
  vi.unstubAllGlobals();
});

describe('the browser bridge', () => {
  it('finds the Chrome Web Store build first, and says so', async () => {
    const sent = fakeExtension(() => ({ ok: true, version: '0.1.0' }));
    expect(await checkBrowserExtension(true)).toBe(true);
    expect(browserExtensionPresent()).toBe(true);
    expect(sent).toEqual([{ id: BROWSER_EXTENSION_STORE_ID, message: { type: 'ping' } }]);
  });

  it('falls back to the dev build, and sends its calls there', async () => {
    const sent = fakeExtension((_m, id) => (id === BROWSER_EXTENSION_DEV_ID ? { ok: true, content: 'Tab 7: Example' } : undefined));
    expect(await checkBrowserExtension(true)).toBe(true);
    expect(sent.map((s) => s.id)).toEqual([BROWSER_EXTENSION_STORE_ID, BROWSER_EXTENSION_DEV_ID]);
    expect(await runWebTool({ id: '1', name: 'browser_read', input: { tab: 7 } })).toBe('Tab 7: Example');
    expect(sent[2]?.id).toBe(BROWSER_EXTENSION_DEV_ID);
  });

  it('finds nothing where no extension lets the page message it', async () => {
    expect(await checkBrowserExtension(true)).toBe(false);
    expect(browserExtensionPresent()).toBe(false);
  });

  it('returns a tool’s text, and passes a screenshot to `attach`', async () => {
    fakeExtension((m) => (m.name === 'browser_screenshot' ? { ok: true, content: 'A screenshot is attached.', image: { mediaType: 'image/jpeg', data: 'AAAA' } } : { ok: true, content: 'Tab 7: Example' }));
    expect(await runWebTool({ id: '1', name: 'browser_read', input: { tab: 7 } })).toBe('Tab 7: Example');
    const pictures: unknown[] = [];
    expect(await runWebTool({ id: '2', name: 'browser_screenshot', input: { tab: 7 } }, (img) => pictures.push(img) > 0)).toBe('A screenshot is attached.');
    expect(pictures).toEqual([{ mediaType: 'image/jpeg', data: 'AAAA' }]);
  });

  it('says so when the picture cannot be attached, and passes the extension’s refusals on', async () => {
    fakeExtension((m) => (m.name === 'browser_screenshot' ? { ok: true, content: 'x', image: { mediaType: 'image/jpeg', data: 'AAAA' } } : { ok: false, error: 'Tab 9 is not one of your tabs.' }));
    await expect(runWebTool({ id: '1', name: 'browser_screenshot', input: { tab: 7 } }, () => false)).rejects.toThrow(/could not be attached/);
    await expect(runWebTool({ id: '2', name: 'browser_read', input: { tab: 9 } })).rejects.toEqual(new WebToolError('Tab 9 is not one of your tabs.'));
  });

  describe('browser_attach', () => {
    /** Docs as the page reaches it: `files` stored files by id, `docs` documents by id (exported as `name`). */
    function fakeDocs(files: Record<string, { name: string; type: string; body: string }>, docs: Record<string, string> = {}) {
      const asked: string[] = [];
      vi.stubGlobal('fetch', async (url: string) => {
        asked.push(url);
        const [, id, rest] = /^\/api\/files\/([^/]+)\/(.*)$/.exec(url)!;
        const file = rest === 'download' ? files[id!] : rest.startsWith('export') && docs[id!] ? { name: docs[id!]!, type: 'application/pdf', body: '%PDF' } : undefined;
        if (!file) return new Response(JSON.stringify({ error: 'File not found' }), { status: 404 });
        return new Response(file.body, { headers: { 'content-type': file.type, 'content-disposition': `attachment; filename="x"; filename*=UTF-8''${encodeURIComponent(file.name)}` } });
      });
      return asked;
    }

    it('sends a stored file’s bytes, name and type to the extension with the call, and not back in the call', async () => {
      fakeDocs({ abc123def456: { name: 'CV Scott.pdf', type: 'application/pdf', body: 'hello' } });
      const sent = fakeExtension(() => ({ ok: true, content: 'Attached.' }));
      const call = { id: '1', name: 'browser_attach', input: { tab: 7, ref: '4', file_id: 'abc123def456' } };
      expect(await runWebTool(call)).toBe('Attached.');
      const message = sent.at(-1)!.message as { input: { file: { name: string; type: string; data: string } } };
      expect(message.input.file).toEqual({ name: 'CV Scott.pdf', type: 'application/pdf', data: btoa('hello') });
      expect(call.input).not.toHaveProperty('file');
    });

    it('makes a document into a file: the format asked for, else its usual one when it is not a stored file', async () => {
      const asked = fakeDocs({}, { doc000000001: 'Plan.pdf' });
      fakeExtension(() => ({ ok: true, content: 'ok' }));
      await runWebTool({ id: '1', name: 'browser_attach', input: { tab: 7, ref: '4', file_id: 'doc000000001', format: 'pdf' } });
      await runWebTool({ id: '2', name: 'browser_attach', input: { tab: 7, ref: '4', file_id: 'doc000000001' } });
      expect(asked).toEqual(['/api/files/doc000000001/export?format=pdf', '/api/files/doc000000001/download', '/api/files/doc000000001/export']);
    });

    it('says when there is no such file, and when the extension is too old for the tool', async () => {
      fakeDocs({ abc123def456: { name: 'a.txt', type: 'text/plain', body: 'a' } });
      const sent = fakeExtension((m) => (m.type === 'call' ? { ok: false, error: 'Unknown tool browser_attach.' } : { ok: true }));
      await expect(runWebTool({ id: '1', name: 'browser_attach', input: { tab: 7, ref: '4', file_id: 'nope00000000' } })).rejects.toThrow(/no file nope00000000/);
      expect(sent).toEqual([]);
      await expect(runWebTool({ id: '2', name: 'browser_attach', input: { tab: 7, ref: '4', file_id: 'abc123def456' } })).rejects.toThrow(/update the extension/);
    });
  });
});
