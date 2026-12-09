// GET /v1/references?refs=<ref>,<ref>&workspace=<id> → { references: [{ ref, kind, app, title, url, icon, summary?, role? }
// | { ref, denied: true }] } (docs/specs/platform.md §5.3, phase 6.4): each reference resolved for the caller, by the Org
// object and the app objects the manifests name (src/references.ts, src/apps.ts). Chat's chips ask this, once per message list.
import { Hono, type Context } from 'hono';
import { parseReference, type Reference } from '@flow/shared';
import { describeInApp } from '../apps';
import type { Calendar } from '../calendar/object';
import { nativeOwnerOf } from '../calendar/rules';
import type { Docs } from '../docs/object';
import { ApiError, badRequest } from '../errors';
import { MAX_REFERENCES, resolveReferences, type AppDescription } from '../references';
import { resolveCaller, type AuthEnv } from './auth';

export interface ReferenceRouteEnv extends AuthEnv {
  DOCS?: DurableObjectNamespace<Docs>;
  CALENDAR?: DurableObjectNamespace<Calendar>;
}

export const referenceRoutes = new Hono<{ Bindings: ReferenceRouteEnv }>();

referenceRoutes.get('/v1/references', async (c) => {
  const org = c.req.query('workspace') || c.req.query('org');
  if (!org) throw badRequest('organization_required', 'name an organization: ?workspace=<id>');
  const who = await resolveCaller(c, org);
  if (!who.user) throw new ApiError(401, 'unauthorized', 'missing bearer token');
  if (!who.account) throw new ApiError(403, 'no_account', 'not a member of this organization');
  const refs = (c.req.query('refs') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (refs.length > MAX_REFERENCES) throw badRequest('too_many', `at most ${MAX_REFERENCES} references`);
  const user = who.user, account = who.account;
  const orgObject = c.env.ORG.get(c.env.ORG.idFromName(org));
  let channels: Promise<string[]> | null = null;
  const channelIds = () => (channels ??= orgObject.channelIdsOf(user.id));
  const origin = new URL(c.req.url).origin;
  const references = await resolveReferences(refs, {
    org: (asked) => orgObject.resolveReferences(user.id, org, asked),
    docs: async (ref) => {
      const ns = c.env.DOCS;
      if (!ns || (ref.kind !== 'sheet' && ref.kind !== 'file')) return null;
      const res = await ns.get(ns.idFromName(org)).handle(new Request(`${origin}/api/places/${encodeURIComponent(ref.id)}?workspace=${encodeURIComponent(org)}`),
        { userId: user.id, email: user.email, token: who.token, ip: who.ip, accountId: account.id, channelIds: await channelIds() }, org);
      if (!res.ok) return null;
      const place = (await res.json()) as { title?: string; kind?: string; role?: AppDescription['role'] };
      return place.title ? { title: place.title, ...(place.kind ? { fileKind: place.kind } : {}), ...(place.role ? { role: place.role } : {}) } : null;
    },
    calendar: async (ref) => {
      const ns = c.env.CALENDAR;
      if (!ns || (ref.kind !== 'calendar' && ref.kind !== 'event')) return null;
      // A native calendar's id names its owner's account; any other calendar is the caller's own.
      const owner = nativeOwnerOf((ref.kind === 'event' ? ref.id.split(':')[0] : ref.id) ?? '') ?? account.id;
      return ns.get(ns.idFromName(owner)).describe({ ...who, account }, await channelIds(), ref.kind, ref.id);
    },
    app: async (ref) => describeInApp(c.env, ref, { ...who, account }, await channelIds()),
  });
  c.header('Cache-Control', 'no-store');
  return c.json({ references });
});

/** How many people a share bar names before "and N others". */
const NAMED = 3;

/** A Docs file a reference names (a document or a stored file), or null for anything else. */
function docsTarget(ref: string, org: string): { ref: Reference; kind: 'sheet' | 'file' } | null {
  const r = parseReference(ref);
  return r && r.organizationId === org && r.app === 'docs' && (r.kind === 'sheet' || r.kind === 'file') ? { ref: r, kind: r.kind } : null;
}

// GET /v1/references/reach?workspace=<org>&channel=<id>&refs=<ref>,… → { channel, references: [{ ref, role, missing,
// names, guests }] }: for each Docs file the message box holds a link to, how many people in the channel cannot open it
// (Chat's share bar). Asked by a member of the channel who can see the file; a file the caller cannot see is left out.
referenceRoutes.get('/v1/references/reach', async (c) => {
  const org = c.req.query('workspace') || c.req.query('org');
  const channelId = c.req.query('channel');
  if (!org || !channelId) throw badRequest('bad_request', 'name an organization and a channel: ?workspace=<id>&channel=<id>');
  const who = await resolveCaller(c, org);
  if (!who.user) throw new ApiError(401, 'unauthorized', 'missing bearer token');
  if (!who.account) throw new ApiError(403, 'no_account', 'not a member of this organization');
  const ns = c.env.DOCS;
  const targets = (c.req.query('refs') ?? '').split(',').map((s) => s.trim()).filter(Boolean).slice(0, MAX_REFERENCES)
    .map((ref) => ({ ref, t: docsTarget(ref, org) })).filter((x) => x.t);
  const orgObject = c.env.ORG.get(c.env.ORG.idFromName(org));
  const room = await orgObject.channelReaders(who.user.id, org, channelId);
  if (!room) throw new ApiError(404, 'not_found', 'no such channel, or you are not in it');
  c.header('Cache-Control', 'no-store');
  if (!ns || targets.length === 0) return c.json({ channel: room.channel, references: [] });
  const user = who.user, account = who.account;
  const caller = { userId: user.id, email: user.email, token: who.token, ip: who.ip, accountId: account.id, channelIds: await orgObject.channelIdsOf(user.id) };
  const others = room.readers.filter((r) => r.accountId !== account.id);
  const origin = new URL(c.req.url).origin;
  const references = [];
  for (const { ref, t } of targets) {
    const res = await ns.get(ns.idFromName(org)).handle(new Request(`${origin}/api/grants/${t!.kind}/${encodeURIComponent(t!.ref.id)}/readers?workspace=${encodeURIComponent(org)}`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ readers: others.map(({ userId, accountId, channelIds }) => ({ userId, accountId, channelIds })) }),
    }), caller, org);
    if (!res.ok) continue;
    const out = (await res.json()) as { role: string; without: string[] };
    const missing = new Set(out.without);
    const left = others.filter((r) => missing.has(r.accountId));
    references.push({
      ref, role: out.role, missing: left.length, guests: left.filter((r) => r.guest).length,
      names: left.filter((r) => !r.isAgent).slice(0, NAMED).map((r) => r.displayName).filter(Boolean),
    });
  }
  return c.json({ channel: room.channel, references });
});

// POST /v1/references/share { workspace, channel, ref, role } → { ok: true }: the share bar's button. Shares a Docs file
// with a channel the caller is in (a `channel:<id>` grant, decision_log 2026-12-08), without the "shared with this
// channel" line: the caller's message carries the link. Docs checks that the caller manages the file.
referenceRoutes.post('/v1/references/share', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { workspace?: string; channel?: string; ref?: string; role?: string };
  const org = body.workspace;
  if (!org || !body.channel || !body.ref) throw badRequest('bad_request', 'send { workspace, channel, ref, role }');
  const role = body.role ?? 'viewer';
  if (role !== 'viewer' && role !== 'editor') throw badRequest('bad_role', 'the role is viewer or editor');
  const t = docsTarget(body.ref, org);
  if (!t) throw badRequest('not_a_file', 'only a Docs file can be shared this way');
  const who = await resolveCaller(c, org);
  if (!who.user) throw new ApiError(401, 'unauthorized', 'missing bearer token');
  if (!who.account) throw new ApiError(403, 'no_account', 'not a member of this organization');
  const orgObject = c.env.ORG.get(c.env.ORG.idFromName(org));
  const room = await orgObject.channelReaders(who.user.id, org, body.channel);
  if (!room) throw new ApiError(404, 'not_found', 'no such channel, or you are not in it');
  const ns = c.env.DOCS;
  if (!ns) throw new ApiError(503, 'unavailable', 'Docs is not available here');
  const user = who.user, account = who.account;
  const caller = { userId: user.id, email: user.email, token: who.token, ip: who.ip, accountId: account.id, channelIds: await orgObject.channelIdsOf(user.id) };
  const res = await ns.get(ns.idFromName(org)).handle(new Request(`${new URL(c.req.url).origin}/api/grants/${t.kind}/${encodeURIComponent(t.ref.id)}?workspace=${encodeURIComponent(org)}`, {
    method: 'PUT', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ principal: `channel:${body.channel}`, role, notice: false }),
  }), caller, org);
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(res.status === 404 ? 404 : 403, 'refused', err.error ?? 'could not share this file');
  }
  return c.json({ ok: true });
});

/** The Docs object's answer to a GET of `path`, as the caller (a member of `org`): what a card's preview reads. */
async function askDocs(c: Context<{ Bindings: ReferenceRouteEnv }>, org: string, path: string): Promise<Response | null> {
  const ns = c.env.DOCS;
  if (!ns) return null;
  const who = await resolveCaller(c, org);
  if (!who.user) throw new ApiError(401, 'unauthorized', 'missing bearer token');
  if (!who.account) throw new ApiError(403, 'no_account', 'not a member of this organization');
  const orgObject = c.env.ORG.get(c.env.ORG.idFromName(org));
  const caller = { userId: who.user.id, email: who.user.email, token: who.token, ip: who.ip, accountId: who.account.id, channelIds: await orgObject.channelIdsOf(who.user.id) };
  const sep = path.includes('?') ? '&' : '?';
  return ns.get(ns.idFromName(org)).handle(new Request(`${new URL(c.req.url).origin}${path}${sep}workspace=${encodeURIComponent(org)}`), caller, org);
}

// GET /v1/references/preview?workspace=<org>&ref=<ref> → { card }: the small picture on a Docs file's card in Chat
// (@flow/shared/addresses' CardPreview), for one who can open the file; 404 for anyone else.
referenceRoutes.get('/v1/references/preview', async (c) => {
  const org = c.req.query('workspace') || c.req.query('org');
  const t = org ? docsTarget(c.req.query('ref') ?? '', org) : null;
  if (!org || !t) throw badRequest('bad_request', 'name an organization and a Docs file: ?workspace=<id>&ref=<ref>');
  const res = await askDocs(c, org, `/api/library/card/${encodeURIComponent(t.ref.id)}`);
  if (!res || !res.ok) throw new ApiError(404, 'not_found', 'no such file, or you cannot open it');
  c.header('Cache-Control', 'private, no-store');
  return c.json(await res.json());
});

// GET /v1/references/preview/image?workspace=<org>&ref=<ref> → the bytes of a picture a card shows, for one who can open
// it. Only pictures: any other file is refused here, so this is no way around a download.
referenceRoutes.get('/v1/references/preview/image', async (c) => {
  const org = c.req.query('workspace') || c.req.query('org');
  const t = org ? docsTarget(c.req.query('ref') ?? '', org) : null;
  if (!org || !t || t.kind !== 'file') throw badRequest('bad_request', 'name an organization and a picture in Docs: ?workspace=<id>&ref=<ref>');
  const res = await askDocs(c, org, `/api/files/${encodeURIComponent(t.ref.id)}`);
  const type = res?.headers.get('content-type') ?? '';
  if (!res || !res.ok || !/^image\/(png|jpeg|gif|webp)$/.test(type)) throw new ApiError(404, 'not_found', 'no such picture, or you cannot open it');
  return new Response(res.body, { headers: { 'content-type': type, 'cache-control': 'private, max-age=300', 'x-content-type-options': 'nosniff' } });
});

// GET /v1/channels/:id/shared?workspace=<org> → { shares: [{ ref, kind, title, role, grantedBy, at, url }] }: the files
// shared with a channel (its `channel:<id>` grants in the share index), for the Files tab; only for a member of it.
referenceRoutes.get('/v1/channels/:id/shared', async (c) => {
  const org = c.req.query('workspace') || c.req.query('org');
  if (!org) throw badRequest('organization_required', 'name an organization: ?workspace=<id>');
  const who = await resolveCaller(c, org);
  if (!who.user) throw new ApiError(401, 'unauthorized', 'missing bearer token');
  if (!who.account) throw new ApiError(403, 'no_account', 'not a member of this organization');
  const shares = await c.env.ORG.get(c.env.ORG.idFromName(org)).sharedWithChannel(who.user.id, org, c.req.param('id'));
  if (!shares) throw new ApiError(404, 'not_found', 'no such channel, or you are not in it');
  c.header('Cache-Control', 'no-store');
  return c.json({ shares: shares.map(({ ref, kind, title, role, grantedBy, at, url }) => ({ ref, kind, title, role, grantedBy, at, url })) });
});
