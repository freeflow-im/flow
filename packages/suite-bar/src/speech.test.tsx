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

/** An <audio> the test drives: it records what it was asked to play, and the test ends parts. */
class FakeAudio extends EventTarget {
  static all: FakeAudio[] = [];
  static refuse: string | null = null;
  src = '';
  preload = '';
  currentTime = 0;
  paused = true;
  played: string[] = [];
  constructor() { super(); FakeAudio.all.push(this); }
  async play() {
    if (FakeAudio.refuse) { const e = new Error('no'); e.name = FakeAudio.refuse; throw e; }
    this.paused = false;
    this.played.push(this.src);
  }
  pause() { this.paused = true; }
  load() {}
  removeAttribute(name: string) { if (name === 'src') this.src = ''; }
  end() { this.dispatchEvent(new Event('ended')); }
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
  constructor(public url: string) { FakeSocket.all.push(this); }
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
  FakeAudio.refuse = null;
  FakeSocket.all = [];
  asked = [];
  served = [];
  vi.useFakeTimers({ now: T0, toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
  vi.stubGlobal('WebSocket', FakeSocket);
  vi.stubGlobal('Audio', FakeAudio);
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:next', revokeObjectURL: () => undefined }));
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
const audio = () => FakeAudio.all.at(-1)!;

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
  it('plays part after part, shows who speaks, and says when it finished', async () => {
    served = [speech()];
    bar();
    await settle();
    const chip = screen.getByTestId('suite-speech');
    expect(chip.textContent).toContain('Helper');
    expect(chip.getAttribute('aria-label')).toMatch(/Helper is reading “Email from Dana”.*Click to stop/);
    expect(audio().played).toEqual(['/v1/speech/s1/parts/0?workspace=org1']);
    // The next part is made while this one plays.
    expect(asked.some((a) => a.url === '/v1/speech/s1/parts/1?workspace=org1')).toBe(true);
    await act(async () => { audio().end(); await vi.advanceTimersByTimeAsync(10); });
    expect(audio().played.at(-1)).toBe('blob:next');
    await act(async () => { audio().end(); await vi.advanceTimersByTimeAsync(10); });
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
    expect(audio().played).toEqual(['/v1/speech/s2/parts/0?workspace=org1']);
    fireEvent.click(screen.getByTestId('suite-speech'));
    expect(screen.queryByTestId('suite-speech')).toBeNull();
    expect(audio().paused).toBe(true);
    expect(asked.find((a) => a.url.startsWith('/v1/speech/s2/stop'))).toMatchObject({ method: 'POST', body: '{"reason":"stopped"}' });
  });

  it('only shows the chip while another tab plays it', async () => {
    localStorage.setItem('flow:speech:lease', JSON.stringify({ tab: 'other-tab', until: T0 + 3000 }));
    served = [speech()];
    bar();
    await settle();
    expect(screen.getByTestId('suite-speech').getAttribute('aria-label')).toContain('playing in another tab');
    expect(FakeAudio.all.flatMap((a) => a.played)).toEqual([]);
    // That tab went away: this one plays on from where it was.
    localStorage.setItem('flow:speech:pos', JSON.stringify({ speechId: 's1', part: 1, t: 20 }));
    await act(async () => { await vi.advanceTimersByTimeAsync(4_000); });
    expect(audio().played).toEqual(['/v1/speech/s1/parts/1?workspace=org1']);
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
