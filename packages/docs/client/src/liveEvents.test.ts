import { describe, expect, it, vi } from 'vitest';
import { LiveSocket } from './liveEvents.ts';

/** A stand-in WebSocket: what the page sent, and the server's side to call. */
class FakeSocket {
  static made: FakeSocket[] = [];
  readyState = 0;
  sent: unknown[] = [];
  closed = false;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  readonly url: string;
  constructor(url: string) {
    this.url = url;
    FakeSocket.made.push(this);
  }
  send(text: string) {
    this.sent.push(JSON.parse(text));
  }
  close() {
    this.closed = true;
    this.readyState = 3;
    this.onclose?.();
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  hear(msg: object) {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }
  drop() {
    this.readyState = 3;
    this.onclose?.();
  }
}

const socketFor = (retryMs = 10) => {
  FakeSocket.made = [];
  return new LiveSocket('ws://app/api/live', { retryMs, make: (url) => new FakeSocket(url) as unknown as WebSocket });
};

describe('LiveSocket', () => {
  it('carries every stream over one socket and hands each its own events', () => {
    const live = socketFor();
    const a: string[] = [];
    const b: string[] = [];
    live.listen('/api/revisions/x', (d) => a.push(d));
    live.listen('/api/local/tool-calls?window=w', (d) => b.push(d));
    expect(FakeSocket.made).toHaveLength(1);
    const ws = FakeSocket.made[0];
    ws.open();
    expect(ws.sent).toEqual([
      { op: 'listen', id: '1', path: '/api/revisions/x' },
      { op: 'listen', id: '2', path: '/api/local/tool-calls?window=w' },
    ]);
    ws.hear({ id: '1', data: '{"rev":"r2"}' });
    ws.hear({ id: '2', data: '{"id":"c1"}' });
    expect(a).toEqual(['{"rev":"r2"}']);
    expect(b).toEqual(['{"id":"c1"}']);
    // One that starts on an open socket is asked for at once.
    live.listen('/api/revisions/y', () => {});
    expect(ws.sent.at(-1)).toEqual({ op: 'listen', id: '3', path: '/api/revisions/y' });
  });

  it('stops a stream, and closes the socket when the last one stops', () => {
    const live = socketFor();
    const stopA = live.listen('/api/revisions/x', () => {});
    const stopB = live.listen('/api/revisions/y', () => {});
    const ws = FakeSocket.made[0];
    ws.open();
    stopA();
    expect(ws.sent.at(-1)).toEqual({ op: 'stop', id: '1' });
    expect(ws.closed).toBe(false);
    stopB();
    expect(ws.closed).toBe(true);
  });

  it('opens a new socket after the server goes away and asks for the streams again', () => {
    vi.useFakeTimers();
    try {
      const live = socketFor(50);
      live.listen('/api/revisions/x', () => {});
      FakeSocket.made[0].open();
      FakeSocket.made[0].drop();
      vi.advanceTimersByTime(50);
      expect(FakeSocket.made).toHaveLength(2);
      FakeSocket.made[1].open();
      expect(FakeSocket.made[1].sent).toEqual([{ op: 'listen', id: '1', path: '/api/revisions/x' }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('forgets a stream the server refused', () => {
    const live = socketFor();
    const heard: string[] = [];
    live.listen('/api/revisions/gone', (d) => heard.push(d));
    const ws = FakeSocket.made[0];
    ws.open();
    ws.hear({ id: '1', status: 404 });
    ws.hear({ id: '1', data: 'late' });
    expect(heard).toEqual([]);
    expect(ws.closed).toBe(true);
  });
});
