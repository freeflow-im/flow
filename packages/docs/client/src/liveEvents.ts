// The server's live updates (server-sent events): a file's revisions, a folder's changes, the agent's tool calls.
//
// In the desktop app every stream of a window goes over one WebSocket (/api/live, apps/mcp-docs/desktop/liveSocket.ts).
// Each stream holds a connection for as long as the window is open, and Chromium allows only 6 HTTP/1.1 connections
// to one address, shared by all the windows on a folder: with a stream or two each, a fourth window could fetch
// nothing. WebSockets do not count toward that limit. Elsewhere (the hosted app, on HTTP/2) each stream is an EventSource.
import { inDesktopApp } from './components/PlaceSwitch.tsx';

/** Hear each event of the stream at `path` (its `data`). Returns the function that stops. */
export function listen(path: string, onData: (data: string) => void): () => void {
  if (inDesktopApp() && typeof WebSocket !== 'undefined') return shared().listen(path, onData);
  if (typeof EventSource === 'undefined') return () => {};
  const events = new EventSource(path);
  events.onmessage = (e: MessageEvent<string>) => onData(e.data);
  return () => events.close();
}

/** WebSocket.OPEN. */
const OPEN = 1;

interface Stream {
  path: string;
  onData: (data: string) => void;
}

/** One WebSocket carrying any number of streams; opened when the first starts, closed when the last stops. */
export class LiveSocket {
  private streams = new Map<string, Stream>();
  private ws: WebSocket | null = null;
  private next = 0;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private readonly url: string;
  private readonly retryMs: number;
  private readonly make: (url: string) => WebSocket;

  constructor(url: string, opts: { retryMs?: number; make?: (url: string) => WebSocket } = {}) {
    this.url = url;
    this.retryMs = opts.retryMs ?? 1000;
    this.make = opts.make ?? ((u) => new WebSocket(u));
  }

  listen(path: string, onData: (data: string) => void): () => void {
    const id = String(++this.next);
    this.streams.set(id, { path, onData });
    if (this.ws?.readyState === OPEN) this.send({ op: 'listen', id, path });
    else this.open();
    return () => {
      if (!this.streams.delete(id)) return;
      this.send({ op: 'stop', id });
      if (!this.streams.size) this.shut();
    };
  }

  private open(): void {
    if (this.ws || this.retry) return;
    const ws = this.make(this.url);
    this.ws = ws;
    ws.onopen = () => {
      for (const [id, s] of this.streams) this.send({ op: 'listen', id, path: s.path });
    };
    ws.onmessage = (e: MessageEvent) => {
      let msg: { id?: unknown; data?: unknown; status?: unknown };
      try {
        msg = JSON.parse(String(e.data));
      } catch {
        return;
      }
      if (typeof msg.id !== 'string') return;
      // A stream the server refused is over, as an EventSource is after an error answer.
      if (typeof msg.status === 'number') {
        this.streams.delete(msg.id);
        if (!this.streams.size) this.shut();
      }
      else if (typeof msg.data === 'string') this.streams.get(msg.id)?.onData(msg.data);
    };
    // The server went away (restarted, or the window was sent to another): the streams start again on a new socket.
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.streams.size) this.retry = setTimeout(() => ((this.retry = null), this.open()), this.retryMs);
    };
  }

  private send(msg: object): void {
    if (this.ws?.readyState === OPEN) this.ws.send(JSON.stringify(msg));
  }

  private shut(): void {
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    const ws = this.ws;
    this.ws = null;
    ws?.close();
  }
}

let socket: LiveSocket | null = null;
const shared = (): LiveSocket => (socket ??= new LiveSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/live`));
