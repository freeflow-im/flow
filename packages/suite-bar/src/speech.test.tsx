// An agent's speech in the suite bar (speech.tsx): read when the page loads and pushed over the bar's socket; one tab
// plays (the lease), part after part, and plays on from where it was on the next page; the chip stops it everywhere;
// a page the browser will not let play yet says "Tap to listen".
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SpeechDTO } from '@flow/shared';
import { SuiteBar } from './SuiteBar';
import { applySpeechFrame, mayPlay, speechProgress } from './speech';

const T0 = Date.parse('2026-12-03T18:00:00Z');
const speech = (over: Partial<SpeechDTO> = {}): SpeechDTO => ({
  speechId: 's1', title: 'Email from Dana', from: 'Helper', voice: 'coral', parts: 3, partChars: [150, 1200, 900],
  chars: 2250, seconds: 150, endsAt: new Date(T0 + 3_600_000).toISOString(), ...over,
});

/** An <audio> the test drives: it records what played, and the test ends parts. */
class FakeAudio {
  static all: FakeAudio[] = [];
  static played: string[] = [];
  static playing: FakeAudio | null = null;
  static refuse: string | null = null;
  src = '';
  preload = '';
  currentTime = 0;
  readyState = 0;
  seekable = { length: 0, end: (_i: number) => 0 };
  paused = true;
  ontimeupdate: (() => void) | null = null;
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  private listeners: Record<string, (() => void)[]> = {};
  constructor() { FakeAudio.all.push(this); }
  async play() {
    if (FakeAudio.refuse) { const e = new Error('no'); e.name = FakeAudio.refuse; throw e; }
    this.paused = false;
    FakeAudio.played.push(this.src);
    FakeAudio.playing = this;
  }
  pause() { this.paused = true; }
  load() {}
  removeAttribute(name: string) { if (name === 'src') this.src = ''; }
  addEventListener(type: string, fn: () => void) { (this.listeners[type] ??= []).push(fn); }
  fire(type: string) { for (const fn of this.listeners[type] ?? []) fn(); }
  end() { this.onended?.(); }
}

class FakeSocket {
  static all: FakeSocket[] = [];
  static OPEN = 1;
  static CLOSED = 3;
  readyState = 0;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((m: { data: string }) => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  url: string;
  constructor(url: string) { this.url = url; FakeSocket.all.push(this); }
  send(text: string) { this.sent.push(text); }
  close() { this.readyState = 3; }
  open() { this.readyState = 1; this.onopen?.(); }
  serve(frame: unknown) { this.onmessage?.({ data: JSON.stringify(frame) }); }
}

const account = { name: 'Cal', email: 'cal@x.test', onProfile() {}, onSettings() {}, onLogout() {} };
const organization = { name: 'Acme', entries: [{ id: 'org1', name: 'Acme', unread: 0, active: true }], onSelect() {}, onAdd() {} };

let asked: { url: string; method: string; body?: string }[];
let served: SpeechDTO[];

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  FakeAudio.all = [];
  FakeAudio.played = [];
  FakeAudio.playing = null;
  FakeAudio.refuse = null;
  FakeSocket.all = [];
  asked = [];
  served = [];
  vi.useFakeTimers({ now: T0, toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
  vi.stubGlobal('WebSocket', FakeSocket);
  vi.stubGlobal('Audio', FakeAudio);
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    asked.push({ url, method: init?.method ?? 'GET', ...(init?.body ? { body: String(init.body) } : {}) });
    if (url.startsWith('/v1/speech?')) return new Response(JSON.stringify({ speeches: served }), { status: 200 });
    if (url.includes('/parts/')) return new Response('MP3', { status: 200 });
    return new Response(JSON.stringify({ alerts: [], ok: true }), { status: 200 });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(10); });
const bar = () => render(<SuiteBar tabs={[]} organization={organization} account={account} meetingAlerts={false} />);
const audio = () => FakeAudio.playing!;
const part = (n: number, id = 's1') => `/v1/speech/${id}/parts/${n}?workspace=org1`;

describe('the speech helpers', () => {
  it('apply pushed frames', () => {
    const open = applySpeechFrame([], { type: 'speech.created', data: speech() });
    expect(open.map((s) => s.speechId)).toEqual(['s1']);
    expect(applySpeechFrame(open, { type: 'speech.stopped', data: { speechId: 's1', reason: 'stopped' } })).toEqual([]);
  });

  it('let one tab play: the holder, else anyone once the lease runs out, a hidden tab a little later', () => {
    expect(mayPlay(null, 'a', T0, true)).toBe(true);
    expect(mayPlay({ tab: 'a', until: T0 + 1000 }, 'a', T0, false)).toBe(true);
    expect(mayPlay({ tab: 'b', until: T0 + 1000 }, 'a', T0, true)).toBe(false);
    expect(mayPlay({ tab: 'b', until: T0 - 1 }, 'a', T0, true)).toBe(true);
    expect(mayPlay({ tab: 'b', until: T0 - 1 }, 'a', T0, false)).toBe(false);
  });

  it('count progress from the parts read and the time in this one', () => {
    expect(speechProgress(speech(), { speechId: 's1', part: 2, t: 10 })).toEqual({ done: 100, total: 150 });
    expect(speechProgress(speech(), null)).toEqual({ done: 0, total: 150 });
  });
});

describe('a speech in the bar', () => {
  it('plays part after part, each asked for once, shows who speaks, and says when it finished', async () => {
    served = [speech()];
    bar();
    await settle();
    const chip = screen.getByTestId('suite-speech');
    expect(chip.textContent).toContain('Helper');
    expect(chip.getAttribute('aria-label')).toMatch(/Helper is reading “Email from Dana”.*Click to stop/);
    expect(FakeAudio.played).toEqual([part(0)]);
    // The next part loads in its own element while this one plays.
    expect(FakeAudio.all.map((a) => a.src)).toContain(part(1));
    await act(async () => { audio().end(); await vi.advanceTimersByTimeAsync(10); });
    await act(async () => { audio().end(); await vi.advanceTimersByTimeAsync(10); });
    expect(FakeAudio.played).toEqual([part(0), part(1), part(2)]);
    expect(FakeAudio.all).toHaveLength(3);
    await act(async () => { audio().end(); await vi.advanceTimersByTimeAsync(10); });
    expect(screen.queryByTestId('suite-speech')).toBeNull();
    expect(asked.find((a) => a.url.startsWith('/v1/speech/s1/stop'))).toMatchObject({ method: 'POST', body: '{"reason":"finished"}' });
  });

  it('arrives over the socket, and the chip stops it on the server', async () => {
    bar();
    await settle();
    const ws = FakeSocket.all[0]!;
    act(() => ws.open());
    act(() => ws.serve({ op: 'speech', type: 'speech.created', seq: 3, data: speech({ speechId: 's2', title: 'Summary' }) }));
    await settle();
    expect(FakeAudio.played).toEqual([part(0, 's2')]);
    const playing = audio();
    fireEvent.click(screen.getByTestId('suite-speech'));
    expect(screen.queryByTestId('suite-speech')).toBeNull();
    expect(playing.paused).toBe(true);
    expect(FakeAudio.all.every((a) => a.src === '')).toBe(true);
    expect(asked.find((a) => a.url.startsWith('/v1/speech/s2/stop'))).toMatchObject({ method: 'POST', body: '{"reason":"stopped"}' });
  });

  it('only shows the chip while another tab plays it, then plays on from where that tab was', async () => {
    localStorage.setItem('flow:speech:lease', JSON.stringify({ tab: 'other-tab', until: T0 + 3000 }));
    served = [speech()];
    bar();
    await settle();
    expect(screen.getByTestId('suite-speech').getAttribute('aria-label')).toContain('playing in another tab');
    expect(FakeAudio.played).toEqual([]);
    localStorage.setItem('flow:speech:pos', JSON.stringify({ speechId: 's1', part: 1, t: 20 }));
    await act(async () => { await vi.advanceTimersByTimeAsync(4_000); });
    expect(FakeAudio.played).toEqual([part(1)]);
    // It jumps to 20 s once the browser has that far, and not before.
    const el = audio();
    el.seekable = { length: 1, end: () => 30 };
    act(() => el.fire('loadedmetadata'));
    expect(el.currentTime).toBe(20);
  });

  it('plays a part from its start when the browser does not have that far yet', async () => {
    localStorage.setItem('flow:speech:pos', JSON.stringify({ speechId: 's1', part: 1, t: 20 }));
    served = [speech()];
    bar();
    await settle();
    const el = audio();
    el.seekable = { length: 1, end: () => 5 };
    act(() => el.fire('loadedmetadata'));
    expect(el.currentTime).toBe(0);
  });

  it('asks for a click where the browser will not play sound yet', async () => {
    FakeAudio.refuse = 'NotAllowedError';
    served = [speech()];
    bar();
    await settle();
    const chip = screen.getByTestId('suite-speech');
    expect(chip.textContent).toContain('Tap to listen');
    FakeAudio.refuse = null;
    await act(async () => { fireEvent.click(chip); await vi.advanceTimersByTimeAsync(10); });
    expect(screen.getByTestId('suite-speech').textContent).toContain('Helper');
    expect(asked.some((a) => a.url.includes('/stop'))).toBe(false);
  });
});
