import { describe, expect, it } from 'vitest';
import { LegacySocketRelay, RELAY_AUTH_DEADLINE_MS, RELAY_PING_MS, type RelayDeps, type RelayPort } from './legacySocket';

class FakePort implements RelayPort {
  sent: string[] = [];
  closed: { code?: number; reason?: string } | null = null;
  send(data: string): void { this.sent.push(data); }
  close(code?: number, reason?: string): void { this.closed = { code, reason }; }
  frames(): Record<string, unknown>[] { return this.sent.map((s) => JSON.parse(s) as Record<string, unknown>); }
}

interface FakeOrg { port: FakePort; frame: (f: unknown) => void; close: () => void }

function setup(opts: { orgs?: string[]; tokenUser?: string | null } = {}) {
  const client = new FakePort();
  const orgs = new Map<string, FakeOrg>();
  let memberships = opts.orgs ?? ['org-a', 'org-b'];
  const timers: { fn: () => void; ms: number; repeat: boolean; live: boolean }[] = [];
  const deps: RelayDeps = {
    authenticate: async (token) => (token === 'good' && opts.tokenUser !== null ? { userId: opts.tokenUser ?? 'u1' } : null),
    organizationsOf: async () => memberships,
    open: async (id, onFrame, onClose) => {
      const port = new FakePort();
      orgs.set(id, { port, frame: (f) => onFrame(JSON.stringify(f)), close: onClose });
      return port;
    },
    newSessionId: () => 'relay-session',
    setInterval: (fn, ms) => { const t = { fn, ms, repeat: true, live: true }; timers.push(t); return t; },
    clearInterval: (h) => { (h as { live: boolean }).live = false; },
    setTimeout: (fn, ms) => { const t = { fn, ms, repeat: false, live: true }; timers.push(t); return t; },
    clearTimeout: (h) => { (h as { live: boolean }).live = false; },
  };
  const relay = new LegacySocketRelay(client, deps);
  const fire = (ms: number) => { for (const t of timers) if (t.live && t.ms === ms) { t.fn(); if (!t.repeat) t.live = false; } };
  return { client, orgs, relay, fire, join: (ids: string[]) => { memberships = ids; } };
}

const settle = () => new Promise((r) => setTimeout(r, 0));
const event = (workspaceId: string, type = 'message.created') => ({ op: 'event', event: { type, workspaceId, channelId: 'c1', ts: 'now', data: { id: 'm1' } } });

describe('LegacySocketRelay: one /v1/ws for clients that do not name an organization', () => {
  it('opens a socket per organization with the client\'s token and says hello once every one has', async () => {
    const { client, orgs, relay } = setup();
    relay.onClientMessage(JSON.stringify({ op: 'auth', token: 'good' }));
    await settle();
    expect([...orgs.keys()]).toEqual(['org-a', 'org-b']);
    for (const o of orgs.values()) expect(o.port.frames()).toEqual([{ op: 'auth', token: 'good' }]);
    orgs.get('org-a')!.frame({ op: 'hello', sessionId: 'a', heartbeat: 'client' });
    // Presence right after org-a's hello: held until the client's own hello.
    orgs.get('org-a')!.frame(event('org-a', 'presence'));
    expect(client.sent).toEqual([]);
    orgs.get('org-b')!.frame({ op: 'hello', sessionId: 'b', heartbeat: 'client' });
    const frames = client.frames();
    expect(frames[0]).toEqual({ op: 'hello', sessionId: 'relay-session' });
    expect(frames[1]).toMatchObject({ op: 'event', event: { type: 'presence', workspaceId: 'org-a' } });
    expect(frames).toHaveLength(2);
  });

  it('passes every organization\'s events through (an agent\'s reply among them)', async () => {
    const { client, orgs, relay } = setup();
    relay.onClientMessage(JSON.stringify({ op: 'auth', token: 'good' }));
    await settle();
    for (const o of orgs.values()) o.frame({ op: 'hello', sessionId: 'x' });
    orgs.get('org-b')!.frame(event('org-b'));
    orgs.get('org-a')!.frame(event('org-a', 'thread.reply'));
    expect(client.frames().slice(1)).toEqual([event('org-b'), event('org-a', 'thread.reply')]);
  });

  it('pings the client (which never pings, and drops a silent socket at 70 s) and each organization', async () => {
    const { client, orgs, relay, fire } = setup({ orgs: ['org-a'] });
    relay.onClientMessage(JSON.stringify({ op: 'auth', token: 'good' }));
    await settle();
    orgs.get('org-a')!.frame({ op: 'hello', sessionId: 'a', heartbeat: 'client' });
    fire(RELAY_PING_MS);
    expect(client.sent.at(-1)).toBe('{"op":"ping"}');
    expect(orgs.get('org-a')!.port.sent.at(-1)).toBe('{"op":"ping"}');
    // The organization's pong and the client's pong go nowhere.
    orgs.get('org-a')!.frame({ op: 'pong' });
    relay.onClientMessage('{"op":"pong"}');
    expect(client.sent.at(-1)).toBe('{"op":"ping"}');
  });

  it('sends a typing frame to every organization', async () => {
    const { orgs, relay } = setup();
    relay.onClientMessage(JSON.stringify({ op: 'auth', token: 'good' }));
    await settle();
    for (const o of orgs.values()) o.frame({ op: 'hello', sessionId: 'x' });
    relay.onClientMessage(JSON.stringify({ op: 'typing', channelId: 'c1' }));
    for (const o of orgs.values()) expect(o.port.frames().at(-1)).toEqual({ op: 'typing', channelId: 'c1' });
  });

  it('refuses a token that names nobody', async () => {
    const { client, orgs, relay } = setup();
    relay.onClientMessage(JSON.stringify({ op: 'auth', token: 'bad' }));
    await settle();
    expect(orgs.size).toBe(0);
    expect(client.frames()).toEqual([{ op: 'error', code: 'unauthorized', message: 'invalid token' }]);
    expect(client.closed?.code).toBe(4003);
  });

  it('leaves out an organization that refuses, and refuses only when all do', async () => {
    const one = setup();
    one.relay.onClientMessage(JSON.stringify({ op: 'auth', token: 'good' }));
    await settle();
    one.orgs.get('org-a')!.frame({ op: 'error', code: 'account_inactive', message: 'account inactive' });
    one.orgs.get('org-b')!.frame({ op: 'hello', sessionId: 'b' });
    expect(one.client.frames()[0]).toMatchObject({ op: 'hello' });
    expect(one.orgs.get('org-a')!.port.closed).not.toBeNull();

    const all = setup({ orgs: ['org-a'] });
    all.relay.onClientMessage(JSON.stringify({ op: 'auth', token: 'good' }));
    await settle();
    all.orgs.get('org-a')!.frame({ op: 'error', code: 'account_inactive', message: 'account inactive' });
    expect(all.client.frames()).toEqual([{ op: 'error', code: 'account_inactive', message: 'account inactive' }]);
    expect(all.client.closed?.code).toBe(4003);
  });

  it('says hello at once to a person in no organization', async () => {
    const { client, relay } = setup({ orgs: [] });
    relay.onClientMessage(JSON.stringify({ op: 'auth', token: 'good' }));
    await settle();
    expect(client.frames()).toEqual([{ op: 'hello', sessionId: 'relay-session' }]);
  });

  it('opens the new organization\'s socket on workspace.joined', async () => {
    const { client, orgs, relay, join } = setup({ orgs: ['org-a'] });
    relay.onClientMessage(JSON.stringify({ op: 'auth', token: 'good' }));
    await settle();
    orgs.get('org-a')!.frame({ op: 'hello', sessionId: 'a' });
    join(['org-a', 'org-c']);
    orgs.get('org-a')!.frame(event('org-c', 'workspace.joined'));
    await settle();
    expect(orgs.has('org-c')).toBe(true);
    orgs.get('org-c')!.frame(event('org-c', 'presence')); // before its hello: held
    orgs.get('org-c')!.frame({ op: 'hello', sessionId: 'c' });
    orgs.get('org-c')!.frame(event('org-c'));
    const types = client.frames().map((f) => (f.event as { type?: string } | undefined)?.type ?? f.op);
    expect(types).toEqual(['hello', 'workspace.joined', 'presence', 'message.created']);
  });

  it('closes the client when an organization\'s socket ends, so it reconnects and catches up', async () => {
    const { client, orgs, relay } = setup();
    relay.onClientMessage(JSON.stringify({ op: 'auth', token: 'good' }));
    await settle();
    for (const o of orgs.values()) o.frame({ op: 'hello', sessionId: 'x' });
    orgs.get('org-a')!.close();
    expect(client.closed?.code).toBe(1012);
    expect(orgs.get('org-b')!.port.closed).not.toBeNull();
  });

  it('closes the organizations\' sockets when the client goes', async () => {
    const { orgs, relay } = setup();
    relay.onClientMessage(JSON.stringify({ op: 'auth', token: 'good' }));
    await settle();
    relay.onClientClose();
    for (const o of orgs.values()) expect(o.port.closed).not.toBeNull();
  });

  it('closes a socket that never authenticates', () => {
    const { client, fire } = setup();
    fire(RELAY_AUTH_DEADLINE_MS);
    expect(client.closed?.code).toBe(4001);
  });
});
