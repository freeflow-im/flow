import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { allowedStream, serveLiveSocket, sseEvents } from './liveSocket.ts';

describe('sseEvents', () => {
  it('returns the data of each whole event, skips comments, and keeps a part event for later', () => {
    expect(sseEvents(': ping\n\ndata: {"rev":"1"}\n\ndata: a\ndata: b\n\ndata: par')).toEqual({ events: ['{"rev":"1"}', 'a\nb'], rest: 'data: par' });
    expect(sseEvents('data:x\r\n\r\n')).toEqual({ events: ['x'], rest: '' });
  });
});

describe('allowedStream', () => {
  it('lets a page follow only the event streams', () => {
    expect(allowedStream('/api/revisions/abc')).toBe(true);
    expect(allowedStream('/api/local/folder-changes?folder=a%2Fb')).toBe(true);
    expect(allowedStream('/api/local/tool-calls?window=w1')).toBe(true);
    expect(allowedStream('/api/files/abc')).toBe(false);
    expect(allowedStream('/api/revisions/abc/../../files/x')).toBe(false);
    expect(allowedStream(7)).toBe(false);
  });
});

describe('serveLiveSocket', () => {
  let server: http.Server;
  let closeSockets = () => {};
  const sockets: { close(): void }[] = [];
  /** Each open stream's response, by path, so a test can send events or end it. */
  const open = new Map<string, http.ServerResponse>();
  const opened: string[] = [];
  afterEach(async () => {
    for (const ws of sockets) ws.close();
    closeSockets();
    for (const res of open.values()) res.end();
    open.clear();
    opened.length = 0;
    await new Promise((resolve) => server.close(resolve));
  });

  async function start(auth?: { cookie: string; token: string }) {
    server = http.createServer((req, res) => {
      if (auth && !req.headers.cookie?.includes(`${auth.cookie}=${auth.token}`)) return void res.writeHead(401).end();
      if (req.url === '/api/revisions/gone') return void res.writeHead(404).end();
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(': connected\n\n');
      opened.push(req.url!);
      open.set(req.url!, res);
      req.on('close', () => open.get(req.url!) === res && open.delete(req.url!));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as AddressInfo).port;
    closeSockets = serveLiveSocket(server, { port: () => port, auth, retryMs: 20 });
    return port;
  }

  function connect(port: number, headers: Record<string, string> = {}) {
    return import('ws').then(({ WebSocket: Client }) => {
      const ws = new Client(`ws://127.0.0.1:${port}/api/live`, { headers: { origin: `http://127.0.0.1:${port}`, ...headers } });
      sockets.push(ws);
      const heard: unknown[] = [];
      ws.on('message', (m) => heard.push(JSON.parse(String(m))));
      const ready = new Promise<void>((resolve, reject) => (ws.once('open', () => resolve()), ws.once('error', reject)));
      return { ws, heard, ready };
    });
  }

  const until = async (ok: () => boolean) => {
    for (const end = Date.now() + 3000; !ok() && Date.now() < end; ) await new Promise((r) => setTimeout(r, 10));
    expect(ok()).toBe(true);
  };

  it('passes on each event of the streams a page listens to, opens a stream that ended again, and stops one', async () => {
    const port = await start({ cookie: 'c1', token: 't1' });
    const { ws, heard, ready } = await connect(port, { cookie: 'c1=t1' });
    await ready;
    ws.send(JSON.stringify({ op: 'listen', id: '1', path: '/api/revisions/a' }));
    ws.send(JSON.stringify({ op: 'listen', id: '2', path: '/api/local/folder-changes?folder=' }));
    ws.send(JSON.stringify({ op: 'listen', id: '3', path: '/api/files/a' }));
    await until(() => open.size === 2);
    open.get('/api/revisions/a')!.write('data: {"rev":"r1"}\n\n');
    open.get('/api/local/folder-changes?folder=')!.write('data: {}\n\n');
    await until(() => heard.length === 2);
    expect(heard).toEqual(expect.arrayContaining([{ id: '1', data: '{"rev":"r1"}' }, { id: '2', data: '{}' }]));

    // The server ended the stream: it is opened again.
    open.get('/api/revisions/a')!.end();
    await until(() => opened.filter((p) => p === '/api/revisions/a').length === 2);

    ws.send(JSON.stringify({ op: 'stop', id: '2' }));
    await until(() => !open.has('/api/local/folder-changes?folder='));
  });

  it('says a refused stream is over', async () => {
    const port = await start();
    const { ws, heard, ready } = await connect(port);
    await ready;
    ws.send(JSON.stringify({ op: 'listen', id: '9', path: '/api/revisions/gone' }));
    await until(() => heard.length === 1);
    expect(heard[0]).toEqual({ id: '9', status: 404 });
  });

  it('closes the streams of a socket that closes', async () => {
    const port = await start();
    const { ws, ready } = await connect(port);
    await ready;
    ws.send(JSON.stringify({ op: 'listen', id: '1', path: '/api/revisions/a' }));
    await until(() => open.size === 1);
    ws.close();
    await until(() => open.size === 0);
  });

  it('refuses a socket without the window cookie or from another site', async () => {
    const port = await start({ cookie: 'c1', token: 't1' });
    const noCookie = await connect(port);
    await expect(noCookie.ready).rejects.toThrow(/403/);
    const otherSite = await connect(port, { cookie: 'c1=t1', origin: 'https://example.com' });
    await expect(otherSite.ready).rejects.toThrow(/403/);
  });
});
