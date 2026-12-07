// The socket for clients that open one `/v1/ws` for everything: the macOS and iOS apps already installed, and older agent
// bridges. On Cloudflare each organization has its own socket (`/v1/ws?workspace=<id>`, docs/specs/cloudflare-spikes.md),
// and those clients do not know to ask for it. So the Worker takes their one socket, opens one to each of the person's
// organizations for them, and merges what comes back. To the client it looks like the one server socket it always had:
// one `hello`, then every organization's events, and server pings every 30 s (these clients never ping, and drop a socket
// that is silent for 70 s). Releasing a native app is slow, so the server speaks their protocol rather than waiting for them.

/** One end of a socket: the client's, or the relay's end of an organization's. */
export interface RelayPort {
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

export interface RelayDeps {
  /** The person a bearer token names, or null when it names nobody. */
  authenticate(token: string): Promise<{ userId: string } | null>;
  /** Their organizations, each with its own socket. */
  organizationsOf(userId: string): Promise<string[]>;
  /** Opens an organization's socket. `onFrame` gets its frames, `onClose` its end. */
  open(organizationId: string, onFrame: (data: string) => void, onClose: () => void): Promise<RelayPort>;
  newSessionId(): string;
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export const RELAY_PING_MS = 30_000;
/** A socket that has not proved who it is by then is closed. */
export const RELAY_AUTH_DEADLINE_MS = 30_000;

type Frame = { op?: string; token?: unknown; since?: unknown; code?: string; event?: { type?: string; workspaceId?: string } };

interface Upstream {
  port: RelayPort | null;
  /** Said hello: authenticated in that organization. */
  ready: boolean;
  /** Frames that arrived before the client's hello: forwarded right after it. */
  held: string[];
}

export class LegacySocketRelay {
  private state: 'awaiting-auth' | 'connecting' | 'open' | 'closed' = 'awaiting-auth';
  private token = '';
  private userId = '';
  private since: number | undefined;
  private readonly upstreams = new Map<string, Upstream>();
  private pinger: unknown = null;
  private authDeadline: unknown;
  /** The first refusal from an organization, given to the client if every organization refuses. */
  private refusal: string | null = null;

  constructor(private readonly client: RelayPort, private readonly deps: RelayDeps) {
    this.authDeadline = deps.setTimeout(() => {
      if (this.state === 'awaiting-auth') this.shutdown(4001, 'authenticate first');
    }, RELAY_AUTH_DEADLINE_MS);
  }

  onClientMessage(raw: string): void {
    let frame: Frame;
    try { frame = JSON.parse(raw) as Frame; } catch { return this.client.send(JSON.stringify({ op: 'error', code: 'bad_frame', message: 'invalid JSON' })); }
    if (this.state === 'awaiting-auth') {
      if (frame.op !== 'auth') return this.client.send(JSON.stringify({ op: 'error', code: 'unauthorized', message: 'authenticate first' }));
      if (typeof frame.token !== 'string' || !frame.token) return this.refuse('invalid token');
      this.token = frame.token;
      if (typeof frame.since === 'number') this.since = frame.since;
      this.state = 'connecting';
      void this.connect();
      return;
    }
    if (this.state !== 'open') return;
    // A typing frame goes to every organization; the one that holds the channel tells its members (as web does).
    if (frame.op === 'typing') {
      for (const up of this.upstreams.values()) if (up.ready) up.port?.send(raw);
    } else if (frame.op === 'ping') {
      this.client.send('{"op":"pong"}');
    }
  }

  onClientClose(): void {
    this.shutdown();
  }

  private async connect(): Promise<void> {
    let ids: string[];
    try {
      const who = await this.deps.authenticate(this.token);
      if (!who) return this.refuse('invalid token');
      this.userId = who.userId;
      ids = await this.deps.organizationsOf(who.userId);
    } catch {
      return this.refuse('invalid token');
    }
    if (this.state !== 'connecting') return;
    if (ids.length === 0) return this.openToClient();
    await Promise.all(ids.map((id) => this.addOrganization(id)));
    this.settle();
  }

  /** Opens an organization's socket and proves who we are on it with the client's own token. */
  private async addOrganization(id: string): Promise<void> {
    if (this.upstreams.has(id) || this.state === 'closed') return;
    const up: Upstream = { port: null, ready: false, held: [] };
    this.upstreams.set(id, up);
    try {
      up.port = await this.deps.open(id, (data) => this.onUpstreamFrame(id, data), () => this.onUpstreamClose(id));
    } catch {
      this.upstreams.delete(id);
      return;
    }
    // The client may have gone while the socket opened (TypeScript cannot see the await change `state`).
    if ((this.state as string) === 'closed') return up.port.close(1000);
    up.port.send(JSON.stringify({ op: 'auth', token: this.token, ...(this.since !== undefined ? { since: this.since } : {}) }));
  }

  private onUpstreamFrame(id: string, data: string): void {
    const up = this.upstreams.get(id);
    if (!up || this.state === 'closed') return;
    let frame: Frame;
    try { frame = JSON.parse(data) as Frame; } catch { return; }
    switch (frame.op) {
      case 'hello':
        up.ready = true;
        if (this.state === 'open') this.flush(up);
        else this.settle();
        return;
      case 'pong':
        return;
      case 'ping':
        up.port?.send('{"op":"pong"}');
        return;
      case 'error':
        // This organization refused the token (not a member, account inactive): leave it out.
        this.refusal ??= data;
        this.upstreams.delete(id);
        up.port?.close(1000);
        if (this.state === 'connecting') this.settle();
        return;
    }
    if (this.state === 'open' && up.ready) this.client.send(data);
    else up.held.push(data);
    // Joined another organization somewhere else: its events start now.
    if (frame.op === 'event' && frame.event?.type === 'workspace.joined') void this.addJoined();
  }

  /** Opens a socket for each organization that has none, as web's OrganizationSockets does on `workspace.joined`. */
  private async addJoined(): Promise<void> {
    const ids = await this.deps.organizationsOf(this.userId).catch(() => [] as string[]);
    await Promise.all(ids.filter((id) => !this.upstreams.has(id)).map((id) => this.addOrganization(id)));
  }

  /** An organization's socket ended (a deploy, its object restarting): the client reconnects and fills the gap over REST. */
  private onUpstreamClose(id: string): void {
    if (!this.upstreams.has(id) || this.state === 'closed') return;
    if (this.state === 'connecting') {
      this.upstreams.delete(id);
      return this.settle();
    }
    this.shutdown(1012, 'organization socket closed');
  }

  /** While connecting: open to the client once every organization has said hello or refused. */
  private settle(): void {
    if (this.state !== 'connecting') return;
    for (const up of this.upstreams.values()) if (!up.ready) return;
    if (this.upstreams.size === 0 && this.refusal) {
      this.client.send(this.refusal);
      return this.shutdown(4003, 'unauthorized');
    }
    this.openToClient();
  }

  private openToClient(): void {
    this.state = 'open';
    this.deps.clearTimeout(this.authDeadline);
    this.client.send(JSON.stringify({ op: 'hello', sessionId: this.deps.newSessionId() }));
    for (const up of this.upstreams.values()) this.flush(up);
    this.pinger = this.deps.setInterval(() => this.ping(), RELAY_PING_MS);
  }

  private flush(up: Upstream): void {
    const held = up.held;
    up.held = [];
    for (const data of held) this.client.send(data);
  }

  /** The client's heartbeat, which it answers and its watchdog counts; and ours to each organization, answered by its runtime. */
  private ping(): void {
    this.client.send('{"op":"ping"}');
    for (const up of this.upstreams.values()) if (up.ready) up.port?.send('{"op":"ping"}');
  }

  private refuse(message: string): void {
    this.client.send(JSON.stringify({ op: 'error', code: 'unauthorized', message }));
    this.shutdown(4003, 'unauthorized');
  }

  private shutdown(code?: number, reason?: string): void {
    if (this.state === 'closed') return;
    this.state = 'closed';
    this.deps.clearTimeout(this.authDeadline);
    if (this.pinger !== null) this.deps.clearInterval(this.pinger);
    for (const up of this.upstreams.values()) {
      try { up.port?.close(1000); } catch { /* already closed */ }
    }
    this.upstreams.clear();
    try { this.client.close(code ?? 1000, reason); } catch { /* already closed */ }
  }
}
