// A window's live updates over one WebSocket (/api/live), instead of a server-sent-event stream each.
//
// Each window keeps its streams open for as long as it is open (the agent's tool calls, and its file's revisions or
// its folder's changes). Chromium lets a page hold at most 6 HTTP/1.1 connections to one address, shared by every
// window of the app on that folder, so with a fourth window nothing new could be fetched: the new tab stayed blank
// and saves waited. WebSockets do not count toward that limit. The page names the streams it wants on its socket;
// this side opens each one on the server itself (Node has no such limit) and passes each event on.
//
// Page to server: `{ op: 'listen', id, path }` and `{ op: 'stop', id }`. Server to page: `{ id, data }` for each event,
// and `{ id, status }` when a stream is refused (as an EventSource stops then). A stream that ends is opened again.
import http from 'node:http';
import type { Server, IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';

/** The server-sent-event streams a page may ask for. */
const STREAMS = [/^\/api\/revisions\/[^/?]+$/, /^\/api\/local\/folder-changes\?/, /^\/api\/local\/tool-calls\?/];
export const allowedStream = (p: unknown): p is string => typeof p === 'string' && STREAMS.some((re) => re.test(p));

/** Pull the events out of server-sent-event text: each returns its `data`, and what is left over waits for more. */
export function sseEvents(buffer: string): { events: string[]; rest: string } {
  const events: string[] = [];
  const blocks = buffer.replace(/\r\n?/g, '\n').split('\n\n');
  const rest = blocks.pop() ?? '';
  for (const block of blocks) {
    const data = block
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(line.startsWith('data: ') ? 6 : 5));
    if (data.length) events.push(data.join('\n'));
  }
  return { events, rest };
}

export interface LiveSocketOptions {
  /** The port the server listens on, known once it does. */
  port: () => number;
  /** The cookie a window's requests carry (LOCAL_COOKIE=LOCAL_TOKEN), or none to leave checking to the streams. */
  auth?: { cookie: string; token: string };
  /** How long to wait before opening a stream that ended again. */
  retryMs?: number;
}

/** Serve /api/live on `server`. Returns the function that closes every socket. */
export function serveLiveSocket(server: Server, opts: LiveSocketOptions): () => void {
  const wss = new WebSocketServer({ noServer: true });
  const retryMs = opts.retryMs ?? 1000;

  server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    if (new URL(req.url ?? '/', 'http://x').pathname !== '/api/live') return void socket.destroy();
    const origin = `http://127.0.0.1:${opts.port()}`;
    // Only the app's own pages: another site's page must not read the folder's streams.
    const refused = (req.headers.origin && req.headers.origin !== origin) || (opts.auth && cookieOf(req.headers.cookie, opts.auth.cookie) !== opts.auth.token);
    if (refused) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return void socket.destroy();
    }
    wss.handleUpgrade(req, socket, head, (ws) => connect(ws, req.headers.cookie ?? ''));
  });

  function connect(ws: WebSocket, cookie: string) {
    const streams = new Map<string, () => void>();
    const send = (msg: object) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(msg));
    ws.on('message', (raw) => {
      let msg: { op?: unknown; id?: unknown; path?: unknown };
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }
      if (typeof msg.id !== 'string') return;
      const id = msg.id;
      streams.get(id)?.();
      streams.delete(id);
      if (msg.op === 'listen' && allowedStream(msg.path)) streams.set(id, follow(msg.path, cookie, (data) => send({ id, data }), (status) => (streams.delete(id), send({ id, status }))));
    });
    ws.on('close', () => {
      for (const stop of streams.values()) stop();
      streams.clear();
    });
  }

  /** Follow the stream at `path` until stopped, opening it again when it ends; `refused` when it answers with an error. */
  function follow(path: string, cookie: string, onData: (data: string) => void, refused: (status: number) => void): () => void {
    let stopped = false;
    let req: http.ClientRequest | null = null;
    let timer: NodeJS.Timeout | null = null;
    const open = () => {
      timer = null;
      // The end of the response and an error can both come: the stream is opened again once.
      let ended = false;
      const again = () => {
        if (ended) return;
        ended = true;
        req = null;
        if (!stopped) timer = setTimeout(open, retryMs);
      };
      // Its own connection each (no agent): a stream holds it for as long as it is open.
      req = http.get({ host: '127.0.0.1', port: opts.port(), path, agent: false, headers: { cookie, accept: 'text/event-stream' } }, (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          ended = stopped = true;
          req = null;
          return refused(res.statusCode ?? 0);
        }
        res.setEncoding('utf8');
        let buffer = '';
        res.on('data', (chunk: string) => {
          const { events, rest } = sseEvents(buffer + chunk);
          buffer = rest;
          for (const data of events) onData(data);
        });
        res.on('end', again);
        res.on('error', () => {});
      });
      req.on('error', again);
    };
    open();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      req?.destroy();
    };
  }

  return () => {
    for (const ws of wss.clients) ws.terminate();
    wss.close();
  };
}

function cookieOf(header: string | undefined, name: string): string | undefined {
  for (const part of (header ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return undefined;
}
