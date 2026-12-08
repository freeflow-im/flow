// The page's side of the web tools: passes the assistant's browser_* calls to the FreeFlow browser extension
// (packages/browser-extension) in this same browser, and says in the turn's context whether it is there, so the assistant
// is offered the tools only when they can run. The extension answers only FreeFlow's own pages (its
// `externally_connectable`). It has two ids: the Chrome Web Store build's, and the dev build's (fixed by the `key` in its
// manifest, loaded unpacked); the page asks each and keeps the one that answers. Mail's and Calendar's panels use it too
// (their lib/docsAgent.ts), so it imports nothing of the Docs editor.
import { BROWSER_TOOLS, type AgentImage, type ClientToolCall } from '../../../shared/agent/protocol.ts';

/** A web tool's failure, said to the assistant as it is (a closed tab, a missing element, no extension). */
export class WebToolError extends Error {}

/** The Chrome Web Store build's id, given by the store when the item was first uploaded ('' until then). */
export const BROWSER_EXTENSION_STORE_ID = 'dlfndpnhaonbojepfbiaonajkoonmmok';
/** The dev build's id, from its manifest's `key` (unpacked builds keep it). */
export const BROWSER_EXTENSION_DEV_ID = 'gnmcgiakoiplophhcoekeeaghfiipglo';
const EXTENSION_IDS = [BROWSER_EXTENSION_STORE_ID, BROWSER_EXTENSION_DEV_ID].filter(Boolean);
/** The id that last answered a ping; calls go there. */
let extensionId: string = EXTENSION_IDS[0] ?? BROWSER_EXTENSION_DEV_ID;

export interface ExtensionAnswer {
  ok: boolean;
  content?: string;
  /** A picture the tool took (browser_screenshot). */
  image?: { mediaType: 'image/jpeg' | 'image/png'; data: string };
  error?: string;
  version?: string;
  /** Other fields a side-panel request answers with (its page). */
  [field: string]: unknown;
}

/**
 * What the next request says beside the pictures the web tools took, which the panel attaches to it (the API takes only
 * text in tool results, so the pictures follow them in the same message, as render_slide's do in Docs).
 */
export const webPicturesNote = (count: number): string =>
  `[browser_screenshot: ${count === 1 ? 'the picture is' : 'the pictures are'} attached above, in call order. Added by the app, not written by the user.]`;

interface ChromeRuntime {
  sendMessage(id: string, message: unknown, callback: (answer: ExtensionAnswer | undefined) => void): void;
  lastError?: { message?: string };
}

/** `chrome.runtime` exists in a page only when an installed extension lists the page's origin as one that may message it. */
const runtime = (): ChromeRuntime | null => (globalThis as { chrome?: { runtime?: ChromeRuntime } }).chrome?.runtime ?? null;

function send(message: unknown, timeoutMs: number, id = extensionId): Promise<ExtensionAnswer | null> {
  const rt = runtime();
  if (!rt?.sendMessage) return Promise.resolve(null);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), timeoutMs);
    try {
      rt.sendMessage(id, message, (answer) => {
        clearTimeout(timer);
        // Reading lastError tells Chrome the failure (no such extension) was handled.
        resolve(rt.lastError ? null : (answer ?? null));
      });
    } catch {
      clearTimeout(timer);
      resolve(null);
    }
  });
}

/** Set by FreeFlow Browser's side panel: the extension whose panel holds the page, asked alone (both builds may be installed). */
let pinned: string | null = null;

/** The ids the page may talk to: the store build's and the dev build's. */
export const isBrowserExtensionId = (id: string): boolean => EXTENSION_IDS.includes(id);

/** Talk only to this extension (the one whose side panel holds the page), not whichever answers first. */
export function pinBrowserExtension(id: string): void {
  if (!isBrowserExtensionId(id)) return;
  pinned = id;
  extensionId = id;
  checking = null;
}

/** Sends one message to the extension in use (the side panel's own requests); null when it does not answer. */
export const askBrowserExtension = (message: unknown, timeoutMs = 10_000): Promise<ExtensionAnswer | null> => send(message, timeoutMs);

/** Asks each id in turn (the store build first) and keeps the first that answers. */
async function ping(): Promise<boolean> {
  for (const id of pinned ? [pinned] : EXTENSION_IDS) {
    const answer = await send({ type: 'ping' }, 1500, id);
    if (answer?.ok) {
      extensionId = id;
      return true;
    }
  }
  return false;
}

let present = false;
let checking: Promise<boolean> | null = null;

/** Whether the extension answers; asked once, then again only when asked to (`recheck`). */
export function checkBrowserExtension(recheck = false): Promise<boolean> {
  if (!checking || recheck) checking = ping().then((ok) => (present = ok));
  return checking;
}

/** What the last check found: the context of the next request says so. */
export const browserExtensionPresent = (): boolean => present;

export const isWebTool = (name: string): boolean => BROWSER_TOOLS.has(name);

/**
 * Run one browser_* call in the extension; its text, or a WebToolError the assistant is told. A picture it took goes to
 * `attach`, which answers false when this step already carries as many pictures as a request may.
 */
export async function runWebTool(call: ClientToolCall, attach?: (image: AgentImage) => boolean): Promise<string> {
  // browser_attach names a Docs file; its bytes go to the extension with the call (only there: not back to the server).
  const input = call.name === 'browser_attach' ? { ...call.input, file: await docsFileForUpload(call.input as { file_id?: unknown; format?: unknown }) } : call.input;
  // A page load can take a while (the extension waits up to 20 s), a click then reads the page, and a new site may wait
  // up to 2 minutes for the person to allow it (browser-extension.md §3.4).
  const answer = await send({ type: 'call', name: call.name, input }, 200_000);
  if (!answer) {
    present = false;
    throw new WebToolError('The FreeFlow browser extension did not answer: it may have been removed or turned off. Tell the user.');
  }
  if (!answer.ok) {
    if (answer.error === `Unknown tool ${call.name}.`) throw new WebToolError('This version of FreeFlow Browser cannot do that yet. Ask the user to update the extension, or to do this step themselves.');
    throw new WebToolError(answer.error ?? 'The browser tool failed.');
  }
  const content = answer.content ?? '';
  if (!answer.image) return content;
  if (attach?.({ mediaType: answer.image.mediaType, data: answer.image.data })) return content;
  throw new WebToolError('The screenshot was taken but could not be attached: this step already has as many pictures as it may. Take it again in your next step.');
}

/** The largest file browser_attach sends to the extension. */
export const MAX_ATTACH_BYTES = 25 * 1024 * 1024;

/** The file name a download names in its Content-Disposition, or null. */
function dispositionName(header: string | null): string | null {
  if (!header) return null;
  const star = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(header);
  if (star) {
    try {
      return decodeURIComponent(star[1]!.trim());
    } catch {
      // Fall back to the plain name.
    }
  }
  return /filename\s*=\s*"([^"]*)"/i.exec(header)?.[1] ?? null;
}

async function base64Of(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/**
 * A Docs file as browser_attach sends it: an uploaded file as it is stored, else the document made into a file (`format`,
 * or its usual one). Stored files and documents share one id shape, so the stored file is asked for first.
 */
export async function docsFileForUpload(input: { file_id?: unknown; format?: unknown }): Promise<{ name: string; type: string; data: string }> {
  const id = typeof input.file_id === 'string' ? input.file_id : '';
  if (!id) throw new WebToolError('Name the Docs file to attach (file_id).');
  const format = typeof input.format === 'string' ? input.format : '';
  const at = `/api/files/${encodeURIComponent(id)}`;
  let res = format ? null : await fetch(`${at}/download`, { credentials: 'same-origin' });
  if (!res || res.status === 404) res = await fetch(`${at}/export${format ? `?format=${encodeURIComponent(format)}` : ''}`, { credentials: 'same-origin' });
  if (!res.ok) {
    const said = ((await res.json().catch(() => null)) as { error?: string } | null)?.error;
    throw new WebToolError(res.status === 404 ? `There is no file ${id} in Docs that the user can open.` : (said ?? `The file could not be fetched from Docs (${res.status}).`));
  }
  const blob = await res.blob();
  if (blob.size > MAX_ATTACH_BYTES) throw new WebToolError('That file is too large to attach (the limit is 25 MB). Ask the user to attach it themselves.');
  const type = (res.headers.get('content-type') ?? '').split(';')[0]!.trim() || blob.type || 'application/octet-stream';
  return { name: dispositionName(res.headers.get('content-disposition')) ?? id, type, data: await base64Of(blob) };
}
