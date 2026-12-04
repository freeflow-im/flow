// The event bus's one-shot read (docs/specs/platform.md §5.2): GET /v1/events?workspace=<id>&since=<seq>&limit=&types=a,b
// &ref=&channel=&actor=person|agent. The caller's account in the organization names the reader; the Org object says
// which private channels it is in; the organization's Events object answers what follows `since` that it may see.
// Subscriptions (durable consumers with a cursor) under /v1/events/subscriptions: the caller's account is the consumer (an
// agent it sponsors, for `wake`). A wake job's agent acks it, extends its lease and says it is done under /v1/events/jobs.
import { Hono, type Context } from 'hono';
import type { ZodTypeAny, z } from 'zod';
import { AckSubscriptionBody, CreateSubscriptionBody, JobDoneBody, ScheduleWakeBody, ShowAlertBody, SpeakBody, StopSpeechBody, UpdateSubscriptionBody } from '@flow/shared';
import type { Events } from '../events/object';
import type { ReadQuery } from '../events/core';
import { subscriptionsAs, wakesAs } from '../events/subscriptions';
import { alertsAs } from '../events/alerts';
import { partAudio, speechAs } from '../events/speech';
import { badRequest, notFound } from '../errors';
import { ApiError } from '../errors';
import { resolveAccountCaller, resolveAppCaller, resolveCaller, type AuthEnv } from './auth';

export interface EventRouteEnv extends AuthEnv {
  EVENTS: DurableObjectNamespace<Events>;
  /** The server's OpenAI key: it makes speech audio (events/speech.ts). */
  OPENAI_API_KEY?: string;
}

export const eventRoutes = new Hono<{ Bindings: EventRouteEnv }>();

eventRoutes.get('/v1/events', async (c) => {
  const who = await resolveAccountCaller(c, 'events');
  const org = who.account.organizationId;
  const q = (name: string) => c.req.query(name) || undefined;
  const actor = q('actor');
  const query: ReadQuery = {
    since: Number(q('since') ?? 0) || 0,
    // `before`: newest first, from the head (0) or below a seq; the Admin app's Event log pages this way.
    ...(q('before') !== undefined ? { before: Number(q('before')) || 0 } : {}),
    ...(q('limit') ? { limit: Number(q('limit')) } : {}),
    ...(q('text') ? { text: q('text')! } : {}),
    ...(q('types') ? { types: q('types')!.split(',') } : {}),
    ...(q('ref') ? { ref: q('ref')! } : {}),
    ...(q('channel') ? { channelId: q('channel')! } : {}),
    ...(actor === 'person' || actor === 'agent' ? { actorKind: actor } : {}),
  };
  const orgObject = c.env.ORG.get(c.env.ORG.idFromName(org));
  const [channelIds, agentAccountIds, sponsored] = await Promise.all([
    orgObject.privateChannelIdsOf(who.user.id),
    query.actorKind ? orgObject.agentAccountIds() : Promise.resolve(undefined),
    // A person reads their personal agents' own events too (their jobs, their mailbox's mail), as they read its mailbox.
    orgObject.personalAgentAccountsOf([who.account.id]) as Promise<Record<string, string[]>>,
  ]);
  const sponsoredAgentIds = sponsored[who.account.id] ?? [];
  const answer = await c.env.EVENTS.get(c.env.EVENTS.idFromName(org)).read(query, { accountId: who.account.id, channelIds, ...(agentAccountIds ? { agentAccountIds } : {}), ...(sponsoredAgentIds.length ? { sponsoredAgentIds } : {}) });
  c.header('Cache-Control', 'no-store');
  return c.json(answer);
});

// What is shared with the caller in the organization, from its share index (platform.md §4.5): for Chat and the suite bar.
// `?org=1` adds what is shared with the whole organization (phase 4.4). Docs' own Shared with me
// (`/api/library?scope=shared`) stays authoritative for Docs, and leaves those out: Organization files lists them.
eventRoutes.get('/v1/workspaces/:id/shared-with-me', async (c) => {
  const org = c.req.param('id');
  const who = await resolveCaller(c, org);
  if (!who.user) throw new ApiError(401, 'unauthorized', 'missing bearer token');
  if (!who.account) throw new ApiError(403, 'no_account', 'not a member of this organization');
  const includeOrg = c.req.query('org') === '1';
  const shares = await c.env.ORG.get(c.env.ORG.idFromName(org)).sharedWith({ accountId: who.account.id }, { includeOrg });
  c.header('Cache-Control', 'no-store');
  return c.json({ shares: shares.map(({ ref, kind, title, role, principal, grantedBy, at, url }) => ({ ref, kind, title, role, principal: principal.startsWith('link:') ? 'link' : principal, grantedBy, at, url })) });
});

// ---- alerts (shared/alerts.ts): the suite bar reads the caller's open alerts when a page loads, and closes them -----------

/** The caller's alerts in the organization (`?workspace=`), as its account. A guest too: a shared agent may alert one in Chat. */
async function alertOpsOf(c: Context<{ Bindings: EventRouteEnv }>) {
  const who = await resolveAppCaller(c);
  if (!who.account) throw new ApiError(403, 'no_account', 'not a member of this organization');
  const org = who.account.organizationId;
  c.header('Cache-Control', 'no-store');
  // `invokedBy` as the directory checked it (the bridge's `x-flow-invoked-by`): the person a shared agent's turn is for.
  return alertsAs(c.env.EVENTS.get(c.env.EVENTS.idFromName(org)), c.env.ORG.get(c.env.ORG.idFromName(org)), {
    accountId: who.account.id, organizationId: org, invokedBy: who.invokedBy ?? null, via: who.via ?? null,
  });
}

eventRoutes.get('/v1/alerts', async (c) => c.json({ alerts: await (await alertOpsOf(c)).open() }));

// The bridge's show_alert: the tool's input; the server picks who gets it.
eventRoutes.post('/v1/alerts', async (c) => {
  const body = await bodyOf(ShowAlertBody, c);
  return c.json({ alert: await (await alertOpsOf(c)).show(body) }, 201);
});

eventRoutes.post('/v1/alerts/:id/close', async (c) => {
  if (!(await (await alertOpsOf(c)).close(c.req.param('id')))) throw notFound('no such alert');
  return c.json({ ok: true });
});

// ---- speech (shared/speech.ts, docs/specs/speech.md): an agent reads text aloud to one person --------------------------

/** The caller's speeches in the organization (`?workspace=`), as its account: as alertOpsOf. */
async function speechOpsOf(c: Context<{ Bindings: EventRouteEnv }>) {
  const who = await resolveAppCaller(c);
  if (!who.account) throw new ApiError(403, 'no_account', 'not a member of this organization');
  const org = who.account.organizationId;
  c.header('Cache-Control', 'no-store');
  return speechAs(c.env.EVENTS.get(c.env.EVENTS.idFromName(org)), c.env.ORG.get(c.env.ORG.idFromName(org)), {
    accountId: who.account.id, organizationId: org, invokedBy: who.invokedBy ?? null, via: who.via ?? null, canSpeak: !!c.env.OPENAI_API_KEY,
  });
}

eventRoutes.get('/v1/speech', async (c) => c.json({ speeches: await (await speechOpsOf(c)).open() }));

// The bridge's speak: the tool's input; the server picks who hears it.
eventRoutes.post('/v1/speech', async (c) => {
  const body = await bodyOf(SpeakBody, c);
  return c.json({ speech: await (await speechOpsOf(c)).speak(body) }, 201);
});

// One part's audio, made as it is asked for (the player fetches the next while one plays).
eventRoutes.get('/v1/speech/:id/parts/:n', async (c) => {
  const n = Number(c.req.param('n'));
  if (!Number.isInteger(n) || n < 0) throw notFound('no such part');
  const part = await (await speechOpsOf(c)).part(c.req.param('id'), n);
  if (!part) throw notFound('no such part');
  return partAudio(c.env.OPENAI_API_KEY, part);
});

eventRoutes.post('/v1/speech/:id/stop', async (c) => {
  const { reason } = await bodyOf(StopSpeechBody, c).catch(() => ({ reason: undefined }));
  await (await speechOpsOf(c)).stop(c.req.param('id'), reason ?? 'stopped');
  // Stopping one that had stopped is not an error: two tabs may both say so.
  return c.json({ ok: true });
});

// ---- subscriptions -------------------------------------------------------------------------------------------------

async function bodyOf<S extends ZodTypeAny>(schema: S, c: Context): Promise<z.output<S>> {
  const r = schema.safeParse(await c.req.json().catch(() => undefined));
  if (!r.success) {
    const issue = r.error.issues[0];
    throw badRequest('validation', issue ? `${issue.path.join('.')}: ${issue.message}` : 'invalid request');
  }
  return r.data;
}

/** The caller's subscriptions in the organization (`?workspace=`), as its account. */
async function opsOf(c: Context<{ Bindings: EventRouteEnv }>) {
  const who = await resolveAccountCaller(c, 'events');
  const org = who.account.organizationId;
  c.header('Cache-Control', 'no-store');
  return subscriptionsAs(c.env.EVENTS.get(c.env.EVENTS.idFromName(org)), c.env.ORG.get(c.env.ORG.idFromName(org)), who.account.id, who.user.id, who.account.role, org);
}

const noSuch = () => notFound('no such subscription');

eventRoutes.post('/v1/events/subscriptions', async (c) => {
  const ops = await opsOf(c);
  const body = await bodyOf(CreateSubscriptionBody, c);
  return c.json({ subscription: await ops.create(body) }, 201);
});

eventRoutes.get('/v1/events/subscriptions', async (c) => c.json({ subscriptions: await (await opsOf(c)).list() }));

eventRoutes.get('/v1/events/subscriptions/:id', async (c) => {
  const ops = await opsOf(c);
  const limit = Number(c.req.query('limit')) || undefined;
  const out = await ops.read(c.req.param('id'), limit, Number(c.req.query('wait')) || 0);
  if (!out) throw noSuch();
  return c.json(out);
});

eventRoutes.post('/v1/events/subscriptions/:id/ack', async (c) => {
  const ops = await opsOf(c);
  const { cursor } = await bodyOf(AckSubscriptionBody, c);
  const stored = await ops.ack(c.req.param('id'), cursor);
  if (stored === null) throw noSuch();
  return c.json({ cursor: stored });
});

// Run now: a scheduled automation its owner starts at once, as its timer would (its next timed run stays).
eventRoutes.post('/v1/events/subscriptions/:id/run', async (c) => {
  if (!(await (await opsOf(c)).run(c.req.param('id')))) throw noSuch();
  return c.json({ ok: true }, 202);
});

// Its owner edits an automation: its name, a wake's prompt, a post's message (what it listens to stays).
eventRoutes.patch('/v1/events/subscriptions/:id', async (c) => {
  const ops = await opsOf(c);
  const change = await bodyOf(UpdateSubscriptionBody, c);
  const sub = await ops.update(c.req.param('id'), change);
  if (!sub) throw noSuch();
  return c.json({ subscription: sub });
});

eventRoutes.delete('/v1/events/subscriptions/:id', async (c) => {
  if (!(await (await opsOf(c)).remove(c.req.param('id')))) throw noSuch();
  return c.json({ ok: true });
});

// ---- an agent's wakes for itself (docs/specs/agent-self-wake.md): what the bridge's schedule_wake calls ----------------

async function wakeOpsOf(c: Context<{ Bindings: EventRouteEnv }>) {
  const who = await resolveAccountCaller(c, 'events');
  const org = who.account.organizationId;
  c.header('Cache-Control', 'no-store');
  return wakesAs(c.env.EVENTS.get(c.env.EVENTS.idFromName(org)), c.env.ORG.get(c.env.ORG.idFromName(org)), { agentAccountId: who.account.id, organizationId: org });
}

eventRoutes.post('/v1/events/wakes', async (c) => {
  const ops = await wakeOpsOf(c);
  const body = await bodyOf(ScheduleWakeBody, c);
  return c.json({ wake: await ops.schedule(body) }, 201);
});

eventRoutes.get('/v1/events/wakes', async (c) => c.json({ wakes: await (await wakeOpsOf(c)).list() }));

eventRoutes.delete('/v1/events/wakes/:id', async (c) => {
  if (!(await (await wakeOpsOf(c)).cancel(c.req.param('id')))) throw notFound('no such wake waiting');
  return c.json({ ok: true });
});

// ---- wake jobs (§5.2): the agent's ack, lease and outcome; the owner's (or agent's) list -------------------------------

const noJob = () => notFound('no such job');

eventRoutes.get('/v1/events/jobs', async (c) => {
  const ops = await opsOf(c);
  const sub = c.req.query('subscription');
  if (!sub) throw notFound('name a subscription: ?subscription=<id>');
  const jobs = await ops.jobs(sub);
  if (!jobs) throw noSuch();
  return c.json({ jobs });
});

for (const step of ['ack', 'extend', 'done'] as const) {
  eventRoutes.post(`/v1/events/jobs/:id/${step}`, async (c) => {
    const ops = await opsOf(c);
    const opts = step === 'done' ? await bodyOf(JobDoneBody, c) : {};
    const job = await ops.jobStep(c.req.param('id'), step, opts);
    if (!job) throw noJob();
    return c.json({ job });
  });
}
