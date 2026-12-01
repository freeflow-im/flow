// The assistant panel's header: the person's assistant by name ("Ada"), and on hover or focus, what it runs on.
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AssistantPanel, type AssistantPanelProps } from './AssistantPanel';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root, host: HTMLDivElement;
beforeEach(() => {
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.startsWith('/api/settings/assistant')) return new Response(JSON.stringify({ settings: { provider: 'anthropic', anthropicModel: 'claude-opus-5-5', openaiModel: 'gpt-6.1-sol', openrouterModel: '' } }), { status: 200 });
    return new Response(JSON.stringify({}), { status: 200 });
  }));
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

const chat = { items: [], running: false, question: null, error: null, send: vi.fn(), stop: vi.fn(), reset: vi.fn(), reload: vi.fn() } as unknown as AssistantPanelProps['chat'];
const props = (over: Partial<AssistantPanelProps> = {}): AssistantPanelProps => ({ chat, organizationId: 'org1', onEvent: false, overlay: false, width: 400, onClose: vi.fn(), onOpenEvent: vi.fn(), ...over });
const settle = () => act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); });

describe('AssistantPanel header', () => {
  it("shows the assistant's name, and its provider and model on focus", async () => {
    await act(async () => root.render(createElement(AssistantPanel, props({ assistantName: 'Ada' }))));
    await settle();
    const name = host.querySelector<HTMLElement>('[data-testid=calendar-assistant-name]')!;
    expect(name.textContent).toBe('Ada');
    expect(vi.mocked(fetch).mock.calls.some(([u]) => String(u) === '/api/settings/assistant?workspace=org1')).toBe(true);
    await act(async () => name.focus());
    await settle();
    expect(document.body.textContent).toContain('Anthropic · Claude Opus 5.5');
  });
  it('says "Assistant" until the name is known', async () => {
    await act(async () => root.render(createElement(AssistantPanel, props())));
    expect(host.querySelector('[data-testid=calendar-assistant-name]')!.textContent).toBe('Assistant');
  });
});

describe('images in the panel (task #68: ⌘V, drop, attach)', () => {
  const png = () => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], 'shot.png', { type: 'image/png' });
  /** A paste of these files into the box, as the browser sends it. */
  const paste = (el: Element, files: File[]) => {
    const e = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clipboardData', { value: { items: files.map((f) => ({ kind: 'file', getAsFile: () => f })), files, types: ['Files'] } });
    el.dispatchEvent(e);
    return e;
  };
  /** Waits (reading the file is a task, not a microtask) until the thumbnails are there. */
  const thumbsShown = async () => {
    for (let i = 0; i < 50 && !host.querySelector('[data-testid=calendar-assistant-attachments] img'); i++) await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
  };
  // jsdom draws no images: a small one is sent as it is, so the size is all the panel needs.
  beforeEach(() => vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 40, height: 30, close() {} }))));

  it('takes a pasted screenshot as a thumbnail and sends it with the message, or alone', async () => {
    const send = vi.fn();
    await act(async () => root.render(createElement(AssistantPanel, props({ chat: { ...chat, send } }))));
    const box = host.querySelector('textarea')!;
    let e!: Event;
    await act(async () => { e = paste(box, [png()]); });
    await thumbsShown();
    expect(e.defaultPrevented).toBe(true);
    const thumbs = host.querySelector('[data-testid=calendar-assistant-attachments]')!;
    expect(thumbs.querySelectorAll('img')).toHaveLength(1);
    const sendButton = host.querySelector<HTMLButtonElement>('button[type=submit]')!;
    expect(sendButton.disabled).toBe(false);
    await act(async () => sendButton.click());
    expect(send).toHaveBeenCalledWith('', [{ mediaType: 'image/png', data: 'iVBORw0KGgo=' }]);
    expect(host.querySelector('[data-testid=calendar-assistant-attachments]')).toBeNull();
  });

  it('keeps at most four, says so, and removes one on ×', async () => {
    await act(async () => root.render(createElement(AssistantPanel, props())));
    await act(async () => { paste(host.querySelector('textarea')!, [png(), png(), png(), png(), png()]); });
    await thumbsShown();
    const thumbs = () => host.querySelector('[data-testid=calendar-assistant-attachments]')!;
    expect(thumbs().querySelectorAll('img')).toHaveLength(4);
    expect(thumbs().textContent).toMatch(/Only 4 images fit in one message/);
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Remove image"]')!.click());
    expect(thumbs().querySelectorAll('img')).toHaveLength(3);
  });

  it('leaves a text paste to the box, and shows a sent message’s images', async () => {
    const items = [{ kind: 'user', text: 'what is this?', images: ['data:image/png;base64,iVBORw0KGgo='] }];
    await act(async () => root.render(createElement(AssistantPanel, props({ chat: { ...chat, items } as unknown as AssistantPanelProps['chat'] }))));
    let e!: Event;
    await act(async () => { e = paste(host.querySelector('textarea')!, []); });
    expect(e.defaultPrevented).toBe(false);
    expect(host.querySelector('[data-testid=calendar-assistant-attachments]')).toBeNull();
    expect(host.querySelector('img[alt="Attached image 1"]')!.getAttribute('src')).toBe('data:image/png;base64,iVBORw0KGgo=');
  });
});
