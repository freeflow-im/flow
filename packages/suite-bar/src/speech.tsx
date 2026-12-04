// An agent's speech in the suite bar (shared/speech.ts, docs/specs/speech.md): the player and the chip that shows who is
// speaking. The bar's socket (serverAlerts.ts) passes `speech.*` frames on as a window event; this reads the open
// speeches (GET /v1/speech) when the page loads and after each reconnect.
//
// One tab plays. A tab holds a lease in localStorage that it renews every second; the others see it and only show the
// chip. The playing tab saves where it is, so when it closes, or its page changes (switching apps in the same tab loads
// a new page), the next page plays on from there. Each part's audio is made by the server when asked: the player plays
// part n from its URL (it starts while it streams) and fetches part n + 1 while n plays.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SPEECH_CHARS_PER_SECOND, SPEECH_CREATED, SPEECH_STOPPED, type SpeechDTO, type SpeechFrame, type SpeechStopReason } from '@flow/shared';

/** The window events serverAlerts.ts sends: a pushed `speech.*` frame, and "read the open speeches again". */
export const SPEECH_FRAME_EVENT = 'flow:speech-frame';
export const SPEECH_RESYNC_EVENT = 'flow:speech-resync';

const LEASE_KEY = 'flow:speech:lease';
const POS_KEY = 'flow:speech:pos';
const STOP_KEY = 'flow:speech:stop';
const TAB_KEY = 'flow:speech:tab';
/** The lease lasts this long without renewal; a hidden tab waits this much longer before it takes over. */
const LEASE_MS = 3_000;
const HIDDEN_GRACE_MS = 2_000;
const TICK_MS = 1_000;

/** Where the playing tab is in a speech. */
export interface SpeechPosition { speechId: string; part: number; t: number }
interface Lease { tab: string; until: number }

/** The open speeches after one pushed frame. */
export function applySpeechFrame(open: readonly SpeechDTO[], frame: Pick<SpeechFrame, 'type' | 'data'>): SpeechDTO[] {
  const id = (frame.data as { speechId?: unknown }).speechId;
  if (typeof id !== 'string') return [...open];
  const rest = open.filter((s) => s.speechId !== id);
  return frame.type === SPEECH_CREATED ? [...rest, frame.data as SpeechDTO] : frame.type === SPEECH_STOPPED ? rest : [...open];
}

/** Whether this tab may play now: it holds the lease, the lease ran out, or (hidden) it ran out a while ago. */
export function mayPlay(lease: Lease | null, tab: string, now: number, visible: boolean): boolean {
  if (!lease || lease.tab === tab) return true;
  return now > lease.until + (visible ? 0 : HIDDEN_GRACE_MS);
}

/** Seconds read so far and in all, for the chip: from the parts' lengths and the voice's pace. */
export function speechProgress(sp: SpeechDTO, pos: SpeechPosition | null): { done: number; total: number } {
  const total = sp.seconds;
  if (!pos || pos.speechId !== sp.speechId) return { done: 0, total };
  const before = sp.partChars.slice(0, pos.part).reduce((a, b) => a + b, 0);
  return { done: Math.min(total, Math.round(before / SPEECH_CHARS_PER_SECOND + pos.t)), total };
}

const minutes = (s: number) => Math.max(1, Math.round(s / 60));

function store<T>(key: string): { get(): T | null; set(v: T | null): void } {
  return {
    get() {
      try { const raw = localStorage.getItem(key); return raw ? (JSON.parse(raw) as T) : null; } catch { return null; }
    },
    set(v) {
      try { if (v === null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(v)); } catch { /* private window */ }
    },
  };
}
const leaseStore = store<Lease>(LEASE_KEY);
const posStore = store<SpeechPosition>(POS_KEY);

/** This browser tab's id: kept in sessionStorage, so a new page in the same tab is the same tab. */
function tabId(): string {
  try {
    const have = sessionStorage.getItem(TAB_KEY);
    if (have) return have;
    const id = crypto.randomUUID();
    sessionStorage.setItem(TAB_KEY, id);
    return id;
  } catch {
    return 'tab';
  }
}

export type SpeechState = 'playing' | 'waiting' | 'blocked' | 'elsewhere' | 'failed';

export interface SpeechView {
  /** The speech playing now (the oldest open one), or null. */
  speech: SpeechDTO | null;
  state: SpeechState;
  progress: { done: number; total: number };
  /** How many more are queued after it. */
  queued: number;
  /** Stops it on every tab and device. */
  stop(): void;
  /** Starts the sound where the browser blocked it (from a click). */
  resume(): void;
}

/** The person's speeches in the organization the bar shows, played in this tab when it holds the lease. */
export function useSpeech(organizationId: string | null): SpeechView {
  const [open, setOpen] = useState<SpeechDTO[]>([]);
  const [state, setState] = useState<SpeechState>('waiting');
  const [pos, setPos] = useState<SpeechPosition | null>(() => posStore.get());
  const tab = useMemo(tabId, []);
  const audio = useRef<HTMLAudioElement | null>(null);
  const playing = useRef<{ speechId: string; part: number } | null>(null);
  const next = useRef<{ key: string; url: string } | null>(null);
  const failures = useRef(0);
  const current = open[0] ?? null;
  const q = organizationId ? `workspace=${encodeURIComponent(organizationId)}` : '';

  // The open speeches: read when the page loads and after a reconnect; pushed frames as they come.
  useEffect(() => {
    setOpen([]);
    if (!organizationId || typeof fetch !== 'function') return;
    let live = true;
    const read = () => {
      fetch(`/v1/speech?${q}`, { credentials: 'same-origin', headers: { accept: 'application/json' } })
        .then((r) => (r.ok ? (r.json() as Promise<{ speeches?: SpeechDTO[] }>) : null))
        .then((b) => { if (live && b) setOpen(Array.isArray(b.speeches) ? b.speeches : []); })
        .catch(() => undefined);
    };
    const onFrame = (e: Event) => {
      const frame = (e as CustomEvent<SpeechFrame>).detail;
      if (frame?.type && frame.data) setOpen((cur) => applySpeechFrame(cur, frame));
    };
    // Another tab stopped one: it goes here at once, before the server's frame comes.
    const onStorage = (e: StorageEvent) => {
      if (e.key === STOP_KEY && e.newValue) setOpen((cur) => cur.filter((s) => s.speechId !== e.newValue));
      if (e.key === POS_KEY) setPos(posStore.get());
    };
    read();
    window.addEventListener(SPEECH_FRAME_EVENT, onFrame);
    window.addEventListener(SPEECH_RESYNC_EVENT, read);
    window.addEventListener('storage', onStorage);
    return () => {
      live = false;
      window.removeEventListener(SPEECH_FRAME_EVENT, onFrame);
      window.removeEventListener(SPEECH_RESYNC_EVENT, read);
      window.removeEventListener('storage', onStorage);
    };
  }, [organizationId, q]);

  const partUrl = useCallback((sp: SpeechDTO, n: number) => `/v1/speech/${encodeURIComponent(sp.speechId)}/parts/${n}?${q}`, [q]);

  const halt = useCallback(() => {
    const a = audio.current;
    if (a) { a.pause(); a.removeAttribute('src'); a.load(); }
    playing.current = null;
    if (next.current) { URL.revokeObjectURL(next.current.url); next.current = null; }
  }, []);

  const tell = useCallback((speechId: string, reason: SpeechStopReason) => {
    if (!organizationId) return;
    void fetch(`/v1/speech/${encodeURIComponent(speechId)}/stop?${q}`, {
      method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ reason }),
    }).catch(() => undefined);
  }, [organizationId, q]);

  /** Plays part `n` of `sp` from `t` seconds: the fetched copy when there is one, else its URL (streamed). */
  const playPart = useCallback((sp: SpeechDTO, n: number, t = 0) => {
    const a = (audio.current ??= new Audio());
    a.preload = 'auto';
    const key = `${sp.speechId}:${n}`;
    const ready = next.current?.key === key ? next.current : null;
    if (next.current && !ready) URL.revokeObjectURL(next.current.url);
    next.current = null;
    a.src = ready ? ready.url : partUrl(sp, n);
    playing.current = { speechId: sp.speechId, part: n };
    if (t > 0) {
      const seek = () => { try { a.currentTime = t; } catch { /* not seekable yet: from the part's start */ } };
      a.addEventListener('loadedmetadata', seek, { once: true });
    }
    a.play().then(() => { failures.current = 0; setState('playing'); }).catch((err: Error) => {
      if (err.name === 'NotAllowedError') setState('blocked');
      else if (err.name !== 'AbortError') setState('failed');
    });
    // The next part is made while this one plays, so there is no gap between them.
    if (n + 1 < sp.parts) {
      const nextKey = `${sp.speechId}:${n + 1}`;
      fetch(partUrl(sp, n + 1), { credentials: 'same-origin' })
        .then((r) => (r.ok ? r.blob() : null))
        .then((b) => {
          if (!b || playing.current?.speechId !== sp.speechId) return;
          next.current = { key: nextKey, url: URL.createObjectURL(b) };
        })
        .catch(() => undefined);
    }
  }, [partUrl]);

  // The lease, and playing while this tab holds it.
  useEffect(() => {
    if (!current) {
      halt();
      const lease = leaseStore.get();
      if (lease?.tab === tab) leaseStore.set(null);
      return;
    }
    const sp = current;
    const tick = () => {
      const now = Date.now();
      const visible = typeof document === 'undefined' || document.visibilityState === 'visible';
      if (!mayPlay(leaseStore.get(), tab, now, visible)) {
        if (playing.current) halt();
        setState('elsewhere');
        setPos(posStore.get());
        return;
      }
      leaseStore.set({ tab, until: now + LEASE_MS });
      if (playing.current?.speechId === sp.speechId) return;
      // Plays on from where this or another tab was, else from the start.
      const saved = posStore.get();
      const from = saved?.speechId === sp.speechId ? saved : { speechId: sp.speechId, part: 0, t: 0 };
      halt();
      playPart(sp, Math.min(from.part, sp.parts - 1), from.t);
    };
    tick();
    const timer = setInterval(tick, TICK_MS);
    return () => clearInterval(timer);
  }, [current, tab, halt, playPart]);

  // The audio's events: the position as it plays, the next part at the end of one, the end of the speech.
  useEffect(() => {
    const a = (audio.current ??= typeof Audio === 'function' ? new Audio() : null);
    if (!a || !current) return;
    const sp = current;
    const onTime = () => {
      const p = playing.current;
      if (!p || p.speechId !== sp.speechId) return;
      const at = { speechId: sp.speechId, part: p.part, t: Math.floor(a.currentTime) };
      posStore.set(at);
      setPos(at);
    };
    const onEnded = () => {
      const p = playing.current;
      if (!p || p.speechId !== sp.speechId) return;
      if (p.part + 1 < sp.parts) {
        posStore.set({ speechId: sp.speechId, part: p.part + 1, t: 0 });
        playPart(sp, p.part + 1);
      } else {
        posStore.set(null);
        halt();
        setOpen((cur) => cur.filter((s) => s.speechId !== sp.speechId));
        tell(sp.speechId, 'finished');
      }
    };
    const onError = () => {
      const p = playing.current;
      if (!p || p.speechId !== sp.speechId) return;
      // Once more from its URL (a fetched copy may have gone), then the chip says it failed.
      if (++failures.current <= 1) { next.current = null; playPart(sp, p.part); } else setState('failed');
    };
    a.addEventListener('timeupdate', onTime);
    a.addEventListener('ended', onEnded);
    a.addEventListener('error', onError);
    return () => {
      a.removeEventListener('timeupdate', onTime);
      a.removeEventListener('ended', onEnded);
      a.removeEventListener('error', onError);
    };
  }, [current, playPart, halt, tell]);

  // Leaving the page (closing the tab, or another app's page in it): the lease goes, so the next page takes over at once.
  useEffect(() => {
    const release = () => { if (leaseStore.get()?.tab === tab) leaseStore.set(null); };
    window.addEventListener('pagehide', release);
    return () => { window.removeEventListener('pagehide', release); release(); };
  }, [tab]);

  const stop = useCallback(() => {
    if (!current) return;
    const id = current.speechId;
    halt();
    posStore.set(null);
    try { localStorage.setItem(STOP_KEY, id); } catch { /* private window */ }
    setOpen((cur) => cur.filter((s) => s.speechId !== id));
    tell(id, 'stopped');
  }, [current, halt, tell]);

  const resume = useCallback(() => {
    const a = audio.current;
    if (!a) return;
    a.play().then(() => setState('playing')).catch(() => setState('blocked'));
  }, []);

  return {
    speech: current,
    state: current ? state : 'waiting',
    progress: current ? speechProgress(current, pos) : { done: 0, total: 0 },
    queued: Math.max(0, open.length - 1),
    stop,
    resume,
  };
}

/** A microphone with sound bars that move while the agent speaks. */
function SpeakingMic({ moving }: { moving: boolean }) {
  return (
    <span className={`sb-speech-mic${moving ? ' moving' : ''}`} aria-hidden="true">
      <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
        <path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.93V21h2v-3.07A7 7 0 0 0 19 11h-2Z" />
      </svg>
      <span className="sb-speech-bars"><i /><i /><i /></span>
    </span>
  );
}

/**
 * The chip in the bar while an agent speaks: its name and a moving microphone. Clicking stops the speech everywhere;
 * where the browser blocked the sound, the first click starts it.
 */
export function SpeechChip({ view }: { view: SpeechView }) {
  const sp = view.speech;
  if (!sp) return null;
  const who = sp.from?.trim() || 'Assistant';
  const { done, total } = view.progress;
  const more = view.queued ? ` · ${view.queued} more after this` : '';
  const where = view.state === 'elsewhere' ? ' (playing in another tab)' : '';
  const label =
    view.state === 'blocked' ? `${who} wants to read “${sp.title}”. Click to listen.`
    : view.state === 'failed' ? `${who} could not be heard: “${sp.title}”. Click to stop.`
    : `${who} is reading “${sp.title}”${where} · ${minutes(done)} of ${minutes(total)} min${more}. Click to stop.`;
  const onClick = () => (view.state === 'blocked' ? view.resume() : view.stop());
  return (
    <button
      type="button"
      className={`sb-speech ${view.state}`}
      onClick={onClick}
      title={label}
      aria-label={label}
      data-testid="suite-speech"
    >
      <SpeakingMic moving={view.state === 'playing' || view.state === 'elsewhere'} />
      <span className="sb-speech-name">{view.state === 'blocked' ? 'Tap to listen' : view.state === 'failed' ? 'Could not play' : who}</span>
      <span className="sb-speech-stop" aria-hidden="true">{view.state === 'blocked' ? '▶' : '■'}</span>
    </button>
  );
}
