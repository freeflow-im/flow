import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { MailAccount } from '../api';
import type { ComposeRequest, Outgoing } from '../lib/compose';
import { DraftSlot, type DraftApi } from '../lib/draftSlot';
import { Compose } from './Compose';
import { AUTOSAVE_MS } from './ComposeForm';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const account = { id: 'acc', email: 'ann@example.com', displayName: 'Ann' } as MailAccount;
let root: Root, host: HTMLDivElement;
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label);

describe('Compose (the dialog)', () => {
  it("keeps a reply's quote folded behind ⋯, sends it along all the same, and puts it in the editor when asked", async () => {
    const sent: Outgoing[] = [];
    const request: ComposeRequest = {
      mode: 'reply',
      draft: { to: [{ name: 'Bob', address: 'bob@x.test' }], cc: [], bcc: [], subject: 'Re: Lunch', html: '<p></p><p>On Nov 10, Bob wrote:</p><blockquote><p>Noon?</p></blockquote>' },
    };
    await act(() => root.render(createElement(Compose, { account, request, narrow: false, onClose: () => {}, onSend: (o: Outgoing) => sent.push(o) })));
    const editor = () => document.querySelector('.ProseMirror')!;
    expect(editor().textContent).not.toContain('Noon?');
    expect(button('Show quoted text')).toBeTruthy();
    await act(() => button('Send')!.click());
    expect(sent[0]!.message.html).toContain('<blockquote><p>Noon?</p></blockquote>');
    expect(sent[0]!.message.html).toContain('On Nov 10, Bob wrote:');
    expect(sent[0]!.message.text).toContain('On Nov 10, Bob wrote:\n\nNoon?');
    expect(sent[0]!.request.draft.html).toContain('<blockquote>');
    await act(() => button('Show quoted text')!.click());
    expect(editor().textContent).toContain('Noon?');
    expect(button('Show quoted text')).toBeUndefined();
  });
  it('shows what a forward forwards', async () => {
    const request: ComposeRequest = { mode: 'forward', draft: { to: [], cc: [], bcc: [], subject: 'Fwd: Lunch', html: '<p></p><p>---------- Forwarded message ---------<br>From: Bob</p><p>Noon?</p>' } };
    await act(() => root.render(createElement(Compose, { account, request, narrow: false, onClose: () => {}, onSend: () => {} })));
    expect(document.querySelector('.ProseMirror')!.textContent).toContain('Noon?');
    expect(button('Show quoted text')).toBeUndefined();
  });

  it('Send hands the message over at once, with what Open needs to put it back', async () => {
    const sent: Outgoing[] = [];
    let closed = 0;
    const request: ComposeRequest = { mode: 'new', draft: { to: [{ name: 'Bob', address: 'bob@x.test' }], cc: [], bcc: [], subject: 'Lunch', html: '<p>Noon?</p>' } };
    await act(() => root.render(createElement(Compose, { account, request, narrow: false, onClose: () => closed++, onSend: (o: Outgoing) => sent.push(o) })));
    expect(document.body.textContent).toContain('New message');
    await act(() => button('Send')!.click());
    expect(sent).toHaveLength(1);
    expect(sent[0]!.message).toMatchObject({ to: [{ name: 'Bob', address: 'bob@x.test' }], subject: 'Lunch', text: 'Noon?' });
    expect(sent[0]!.request).toMatchObject({ mode: 'new', restored: true, draft: { subject: 'Lunch', html: '<p>Noon?</p>' } });
    expect(closed).toBe(0);
  });

  it('a new message opened to someone (the person card) closes without asking while nothing is written; with a recipient typed in, it asks', async () => {
    let closed = 0;
    const request: ComposeRequest = { mode: 'new', draft: { to: [{ name: 'Bob', address: 'bob@x.test' }], cc: [], bcc: [], subject: '', html: '' } };
    await act(() => root.render(createElement(Compose, { account, request, narrow: false, onClose: () => closed++, onSend: () => {} })));
    await act(() => button('Delete draft')!.click());
    expect(document.body.textContent).not.toContain('Leave this message in Drafts?');
    expect(closed).toBe(1);
    act(() => root.unmount());
    root = createRoot(host);
    const blank: ComposeRequest = { mode: 'new', draft: { to: [], cc: [], bcc: [], subject: 'Hi', html: '' } };
    await act(() => root.render(createElement(Compose, { account, request: blank, narrow: false, onClose: () => closed++, onSend: () => {} })));
    await act(() => button('Delete draft')!.click());
    expect(document.body.textContent).toContain('Leave this message in Drafts?');
    expect(closed).toBe(1);
  });

  it('what is wrong stays in the composer; one opened again asks before it is dropped and keeps its files', async () => {
    const sent: Outgoing[] = [];
    let closed = 0;
    const request: ComposeRequest = { mode: 'new', draft: { to: [], cc: [], bcc: [], subject: 'Lunch', html: '<p>Noon?</p>' }, files: [{ name: 'menu.pdf', type: 'application/pdf', size: 3, file: new Blob(['pdf']), forwarded: false }], restored: true };
    await act(() => root.render(createElement(Compose, { account, request, narrow: false, onClose: () => closed++, onSend: (o: Outgoing) => sent.push(o) })));
    expect(document.body.textContent).toContain('menu.pdf');
    await act(() => button('Send')!.click());
    expect(sent).toEqual([]);
    expect(document.body.textContent).toContain('Add at least one recipient.');
    await act(() => button('Delete draft')!.click());
    expect(document.body.textContent).toContain('Leave this message in Drafts?');
    expect(closed).toBe(0);
  });

  it('a Docs file dropped on it is attached by default, and sent as a link to it when switched (side-panel.md §7.1)', async () => {
    // The file's bytes, as Docs exports them.
    vi.stubGlobal('fetch', async () => new Response(new Blob(['xlsx bytes']), { headers: { 'content-type': 'application/vnd.ms-excel' } }));
    const sent: Outgoing[] = [];
    const docs = [{ kind: 'sheet' as const, id: 's1', name: 'Budget', folder: '', shared: true }];
    const request: ComposeRequest = { mode: 'new', draft: { to: [{ name: 'Joe', address: 'joe@other.test' }], cc: [], bcc: [], subject: 'Numbers', html: '<p>Here</p>' }, docs };
    await act(() => root.render(createElement(Compose, { account, request, narrow: false, onClose: () => {}, onSend: (o: Outgoing) => sent.push(o) })));
    await act(async () => {});
    expect(button('Attachment')).toBeTruthy();
    await act(() => button('Attachment')!.click());
    expect(button('Link')).toBeTruthy();
    await act(async () => button('Send')!.click());
    expect(sent).toHaveLength(1);
    expect(sent[0]!.files).toHaveLength(0);
    expect(sent[0]!.message.html).toContain('/docs/s/s1">Budget</a>');
    expect(sent[0]!.message.text).toContain('Budget: ');
    expect(sent[0]!.request.docs).toEqual(docs);
    vi.unstubAllGlobals();
  });

  it('takes a Docs file dropped on the editor as a chip, not as its address typed into the body', async () => {
    vi.stubGlobal('fetch', async () => new Response(new Blob(['x'])));
    const request: ComposeRequest = { mode: 'new', draft: { to: [], cc: [], bcc: [], subject: '', html: '<p>Hi</p>' } };
    await act(() => root.render(createElement(Compose, { account, request, narrow: false, onClose: () => {}, onSend: () => {} })));
    const ref = { app: 'docs', kind: 'deck', id: 'd1', name: 'Pitch', folder: '', shared: false };
    const data: Record<string, string> = { 'application/x-flow-ref+json': JSON.stringify(ref), 'text/plain': 'http://x/docs/d/d1' };
    const dataTransfer = { types: Object.keys(data), files: [], getData: (t: string) => data[t] ?? '', dropEffect: 'none' };
    const fire = (type: string) => {
      const e = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(e, 'dataTransfer', { value: dataTransfer });
      document.querySelector('.ProseMirror')!.dispatchEvent(e);
      return e;
    };
    await act(async () => {
      expect(fire('dragover').defaultPrevented).toBe(true);
      expect(fire('drop').defaultPrevented).toBe(true);
    });
    expect(document.querySelector('.ProseMirror')!.textContent).toBe('Hi');
    expect(document.body.textContent).toContain('Pitch.pptx');
    expect(document.body.textContent).not.toContain('Drop to add to the message');
    vi.unstubAllGlobals();
  });

  it('is a window on wide screens, not modal, so the side panel stays usable; Escape closes it', async () => {
    let closed = 0;
    const request: ComposeRequest = { mode: 'new', draft: { to: [], cc: [], bcc: [], subject: '', html: '' } };
    await act(() => root.render(createElement(Compose, { account, request, narrow: false, onClose: () => closed++, onSend: () => {} })));
    const win = document.querySelector('[role="dialog"]')!;
    expect(win.getAttribute('aria-modal')).toBe('false');
    expect(win.textContent).toContain('New message');
    expect(document.querySelector('.bg-black\\/40')).toBeNull();
    await act(() => document.querySelector('.ProseMirror')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(closed).toBe(1);
  });
});

describe('Compose and Drafts', () => {
  function drafts(start: { folder: string; uid: number } | null = null) {
    let uid = 40;
    const saves: { subject: string; html: string; replacesDraft?: unknown }[] = [];
    const deletes: number[] = [];
    const api: DraftApi = {
      saveDraft: async (_a, m) => (saves.push(m), { folder: 'Drafts', uid: ++uid }),
      deleteDraft: async (_a, _f, u) => (deletes.push(u), {}),
    };
    return { slot: new DraftSlot('acc', start, api, async () => null), saves, deletes };
  }
  const typeSubject = (value: string) => {
    const input = document.querySelector<HTMLInputElement>('input[aria-label="Subject"]')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

  it('saves what is written to Drafts a moment after the last change, and Send replaces that copy', async () => {
    const d = drafts();
    const sent: Outgoing[] = [];
    const request: ComposeRequest = { mode: 'new', draft: { to: [{ name: 'Bob', address: 'bob@x.test' }], cc: [], bcc: [], subject: '', html: '' }, drafts: d.slot };
    await act(() => root.render(createElement(Compose, { account, request, narrow: false, onClose: () => {}, onSend: (o: Outgoing) => sent.push(o) })));
    await act(() => typeSubject('Lunch'));
    expect(d.saves).toHaveLength(0);
    await wait(AUTOSAVE_MS + 100);
    expect(d.saves).toHaveLength(1);
    expect(d.saves[0]!.subject).toBe('Lunch');
    expect(document.querySelector('[data-draft-status]')!.textContent).toBe('Saved to Drafts');
    await act(async () => button('Send')!.click());
    expect(sent[0]!.message.replacesDraft).toEqual({ folder: 'Drafts', uid: 41 });
    // Opened again after a failed send, it goes on with the same copy.
    expect(sent[0]!.request.drafts).toBe(d.slot);
  });

  it('closing asks: Leave in Drafts saves it as it is now and closes', async () => {
    const d = drafts();
    let closed = 0;
    const request: ComposeRequest = { mode: 'new', draft: { to: [], cc: [], bcc: [], subject: '', html: '' }, drafts: d.slot };
    await act(() => root.render(createElement(Compose, { account, request, narrow: false, onClose: () => closed++, onSend: () => {} })));
    await act(() => typeSubject('Plans'));
    await act(() => button('Close')!.click());
    expect(document.body.textContent).toContain('Leave this message in Drafts?');
    await act(async () => button('Leave in Drafts')!.click());
    expect(closed).toBe(1);
    await act(() => d.slot.settled());
    expect(d.saves.map((m) => m.subject)).toEqual(['Plans']);
    expect(d.deletes).toEqual([]);
  });

  it('Delete message deletes the draft it was opened from (and any copy saved since)', async () => {
    const d = drafts({ folder: 'Drafts', uid: 7 });
    let closed = 0;
    const request: ComposeRequest = { mode: 'draft', draft: { to: [], cc: [], bcc: [], subject: 'Old', html: '<p>Hi</p>' }, source: { folder: 'Drafts', uid: 7 }, drafts: d.slot };
    await act(() => root.render(createElement(Compose, { account, request, narrow: false, onClose: () => closed++, onSend: () => {} })));
    await act(() => typeSubject('Old, edited'));
    await act(() => button('Delete draft')!.click());
    await act(async () => button('Delete message')!.click());
    expect(closed).toBe(1);
    await act(() => d.slot.settled());
    expect(d.saves).toEqual([]);
    expect(d.deletes).toEqual([7]);
  });

  it('a draft opened to edit and left untouched closes without asking, and stays as it was', async () => {
    const d = drafts({ folder: 'Drafts', uid: 7 });
    let closed = 0;
    const request: ComposeRequest = { mode: 'draft', draft: { to: [], cc: [], bcc: [], subject: 'Old', html: '<p>Hi</p>' }, source: { folder: 'Drafts', uid: 7 }, drafts: d.slot };
    await act(() => root.render(createElement(Compose, { account, request, narrow: false, onClose: () => closed++, onSend: () => {} })));
    await act(() => button('Close')!.click());
    expect(closed).toBe(1);
    await act(() => d.slot.settled());
    expect(d.saves).toEqual([]);
    expect(d.deletes).toEqual([]);
  });

  it('minimizes to its title bar (the subject) and expands again with everything kept', async () => {
    const request: ComposeRequest = { mode: 'new', draft: { to: [], cc: [], bcc: [], subject: '', html: '<p>Draft body</p>' } };
    await act(() => root.render(createElement(Compose, { account, request, narrow: false, onClose: () => {}, onSend: () => {} })));
    await act(() => typeSubject('Quarterly plan'));
    await act(() => button('Minimize')!.click());
    const win = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(win.dataset.minimized).toBe('true');
    expect(button('Expand')).toBeTruthy();
    expect(win.textContent).toContain('Quarterly plan');
    expect(document.querySelector('.ProseMirror')!.closest('.hidden')).not.toBeNull();
    await act(() => button('Expand')!.click());
    expect(win.dataset.minimized).toBeUndefined();
    expect(document.querySelector('.ProseMirror')!.closest('.hidden')).toBeNull();
    expect(document.querySelector('.ProseMirror')!.textContent).toBe('Draft body');
    expect(document.querySelector<HTMLInputElement>('input[aria-label="Subject"]')!.value).toBe('Quarterly plan');
  });

  it('one that goes away without being closed (another opened in its place) leaves what changed in Drafts', async () => {
    const d = drafts();
    const request: ComposeRequest = { mode: 'new', draft: { to: [], cc: [], bcc: [], subject: '', html: '' }, drafts: d.slot };
    await act(() => root.render(createElement(Compose, { account, request, narrow: false, onClose: () => {}, onSend: () => {} })));
    await act(() => typeSubject('Unfinished'));
    act(() => root.unmount());
    root = createRoot(host);
    await act(() => d.slot.settled());
    expect(d.saves.map((m) => m.subject)).toEqual(['Unfinished']);
  });
});
