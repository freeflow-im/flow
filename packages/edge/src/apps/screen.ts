// A hosted app's screen (docs/specs/user-apps.md §6, §14 phase 2 step 3), served by the suite Worker on the app's own host
// on the apps domain: `<app>--<org>.flowtoo.org`. Never on the suite's origin, so the app's code never sees the suite's
// session (§6.1).
//
//   ?flow_token=<door key>  the key the tab minted (§6.2), checked and used once; a session cookie on this host, then a
//                           redirect to the same address without the key
//   a session cookie        checked on every request (membership and scopes, §6.2); then
//     GET of a ui/ file     the file, from R2 (`/` is ui/index.html)
//     anything else         the app's own isolate, with the viewer in `x-freeflow-viewer`
//     GET /__freeflow/avatars/<key>  a member's picture, for an app that declares "members:read" (ctx.members' `picture`)
//     /__freeflow/oauth/<provider>   the viewer's sign-in to a service the manifest declares under "oauth" (§6.5):
//                                    GET status, POST …/start → { url } to open in a window, DELETE to disconnect
//   POST /__freeflow/upload/<token>  an upload address (§8.1, ctx.files.uploadUrl): no session, the token is the
//                           credential, used once; the body (at most 10 MB) goes to the app route it names, as the caller
//                           who asked for it
//   neither                 401, one line: the screen is opened from its tab
import type { HostedCode, HostedEnv, HostedExports } from './hosted';
import type { UserAppManifest } from '@flow/shared';
import { APP_FILE_MAX_BYTES, APP_UPLOAD_PATH, draftWorker, HOST_PATH, hostedWorker, parseAppHost, parseDevHost } from './hosted';

export const APP_SESSION_COOKIE = 'ff_app_session';
const TOKEN_PARAM = 'flow_token';

const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8',
  json: 'application/json', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  ico: 'image/x-icon', woff2: 'font/woff2', woff: 'font/woff', txt: 'text/plain; charset=utf-8', map: 'application/json', wasm: 'application/wasm',
};
const typeOf = (path: string) => TYPES[path.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';

/** A member's picture on the app's host (APP_AVATAR_PATH): the suite's avatar, for an app that may list members. */
const AVATAR = /^\/__freeflow\/avatars\/([0-9a-f-]{36}-\d+(?:\.[a-z]{1,5})?)$/;

async function memberPicture(env: HostedEnv, manifest: UserAppManifest, path: string): Promise<Response | null> {
  const key = AVATAR.exec(path)?.[1];
  if (!key) return null;
  if (!(manifest.uses ?? []).includes('members:read') || !env.BLOBS) return new Response('not found', { status: 404 });
  const o = await env.BLOBS.get(`avatars/${key}`);
  // Only a picture: an avatar is stored with its image type (routes/org.ts), the older ones as WebP.
  const type = o?.httpMetadata?.contentType ?? 'image/webp';
  if (!o || !/^image\/(png|jpeg|gif|webp)$/.test(type)) return new Response('not found', { status: 404 });
  return new Response(o.body, { headers: { 'content-type': type, 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff' } });
}

/** The viewer's sign-in to another service (§6.5), on the app's own host: the Org object does the work, as the viewer. */
const OAUTH = /^\/__freeflow\/oauth\/([a-z][a-z0-9-]{1,19})(\/start)?$/;

async function oauthPath(req: Request, path: string, org: DurableObjectStub<import('../org/object').Org>, p: { organizationId: string; name: string; ticket: string; dev?: string }): Promise<Response | null> {
  const m = OAUTH.exec(path);
  if (!m) return null;
  const op = m[2] ? (req.method === 'POST' ? 'start' : null) : req.method === 'GET' ? 'status' : req.method === 'DELETE' ? 'disconnect' : null;
  if (!op) return new Response('method not allowed', { status: 405 });
  const r = await org.appOAuthForCaller({ ...p, op, provider: m[1]! });
  const headers = { 'cache-control': 'no-store' };
  return r.ok ? Response.json(r.value ?? { ok: true }, { headers }) : Response.json({ error: r.error }, { status: 400, headers });
}

const refuse = () =>
  new Response('<!doctype html><meta charset="utf-8"><p>Open this app from its tab in FreeFlow.</p>', { status: 401, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });

// Framed by the suite from another site, so SameSite=None, which needs Secure; browsers count *.localhost as secure too.
// Partitioned keeps it the suite's frame's alone.
const sessionCookie = (value: string, maxAge: number) =>
  `${APP_SESSION_COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${maxAge}`;

/**
 * The response with a renewed session cookie when the session check gave one (sliding session, §6.2). A WebSocket upgrade
 * is passed through as it is: its next request renews instead.
 */
export function withRenewedSession(res: Response, renew: { cookie: string; maxAge: number } | null | undefined): Response {
  if (!renew || res.status === 101 || res.webSocket) return res;
  const out = new Response(res.body, res);
  out.headers.append('set-cookie', sessionCookie(renew.cookie, renew.maxAge));
  return out;
}

function cookieOf(req: Request, name: string): string | null {
  for (const part of (req.headers.get('cookie') ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

/**
 * The host a request is for. In production that is the URL's. A local `wrangler dev --local-upstream` rewrites the URL to
 * its own host, so in local development (APPS_SCHEME http) the host the dev suite's apps proxy forwards is read instead;
 * never in production.
 */
function hostOf(env: HostedEnv, req: Request): string {
  const url = new URL(req.url);
  // Local development: the dev suite's apps proxy (scripts/dev-suite.mjs) says which host the browser asked for.
  if (env.APPS_SCHEME === 'http') return req.headers.get('x-forwarded-host') ?? url.host;
  return url.host;
}

/** Whether a request is for an app's screen: its host is on the apps domain. */
export const isAppHost = (env: HostedEnv, req: Request): boolean =>
  !!env.APPS_DOMAIN && (!!parseAppHost(hostOf(env, req), env.APPS_DOMAIN) || !!parseDevHost(hostOf(env, req), env.APPS_DOMAIN));

/**
 * An upload address redeemed (§8.1): the size checked before the token is spent, then the token (the Org object checks it
 * and marks it used), then the body to the app route it names, with its caller as the viewer.
 */
async function serveUpload(req: Request, url: URL, org: DurableObjectStub<import('../org/object').Org>, p: { organizationId: string; app?: string; devHost?: string }, env: HostedEnv, exports: HostedExports): Promise<Response> {
  const headers = { 'cache-control': 'no-store' };
  const no = (status: number, error: string, more: Record<string, string> = {}) => Response.json({ error }, { status, headers: { ...headers, ...more } });
  if (req.method !== 'POST') return no(405, 'POST the file’s bytes to this address.', { allow: 'POST' });
  const length = Number(req.headers.get('content-length'));
  if (!req.headers.has('content-length') || !Number.isFinite(length)) return no(411, 'Send the file with its length (curl --data-binary @file does).');
  if (length < 1) return no(400, 'The body is empty: send the file’s bytes (curl --data-binary @file).');
  if (length > APP_FILE_MAX_BYTES) return no(413, `A file is at most ${APP_FILE_MAX_BYTES} bytes; this one is ${length}.`);
  const answer = await org.redeemAppUpload({ organizationId: p.organizationId, token: url.pathname.slice(APP_UPLOAD_PATH.length), ...(p.app ? { app: p.app } : {}), ...(p.devHost ? { devHost: p.devHost } : {}) });
  if (!answer.ok) return no((answer as { status: number }).status, (answer as { error: string }).error);
  // RPC's types lose the union's narrowing.
  const r = answer as unknown as { path: string; viewer: Record<string, unknown>; draft?: { name: string; author: string; manifest: UserAppManifest; files: Record<string, Uint8Array>; key: string; egress: string[] } };
  const draft = r.draft;
  const fwd = new Headers({ 'content-length': String(length), 'x-freeflow-viewer': JSON.stringify(r.viewer) });
  const type = req.headers.get('content-type');
  // curl --data-binary sends a form's type by default; the bytes are the file's, so the app reads them as they are.
  if (type && !/^application\/x-www-form-urlencoded/i.test(type)) fwd.set('content-type', type);
  try {
    let worker;
    if (draft) worker = await draftWorker(env, exports, p.organizationId, draft.author, draft);
    else {
      const code = (await org.userAppCode(p.app!)) as HostedCode | null;
      if (!code) return no(404, 'This app has no installed version.');
      worker = await hostedWorker(env, exports, p.organizationId, code);
    }
    const to = new URL(r.path, url.origin);
    const res = await worker.getEntrypoint().fetch(new Request(to.toString(), { method: 'POST', headers: fwd, body: req.body, redirect: 'manual' }));
    const out = new Response(res.body, res);
    out.headers.set('cache-control', 'no-store');
    return out;
  } catch (err) {
    return no(502, `The app failed: ${(err as Error).message}`.slice(0, 300));
  }
}

/** Serves one request to a hosted app's host. `exports` are the Worker's own (`ctx.exports`), to bind the app's isolate. */
export async function serveAppScreen(req: Request, env: HostedEnv, exports: HostedExports): Promise<Response> {
  const url = new URL(req.url);
  url.host = hostOf(env, req);
  const dev = parseDevHost(url.host, env.APPS_DOMAIN ?? '');
  if (dev) return serveDraftScreen(req, url, dev, env, exports);
  const at = parseAppHost(url.host, env.APPS_DOMAIN ?? '');
  if (!at || !env.ORG) return new Response('not found', { status: 404 });
  const org = env.ORG.get(env.ORG.idFromName(at.org));
  if (url.pathname.startsWith(APP_UPLOAD_PATH)) return serveUpload(req, url, org, { organizationId: at.org, app: at.app }, env, exports);

  const token = url.searchParams.get(TOKEN_PARAM);
  if (token) {
    const opened = await org.openHostedAppSession({ organizationId: at.org, name: at.app, token });
    if (!opened) return refuse();
    url.searchParams.delete(TOKEN_PARAM);
    return new Response(null, { status: 302, headers: { location: url.pathname + url.search, 'set-cookie': sessionCookie(opened.cookie, opened.maxAge), 'cache-control': 'no-store' } });
  }

  const cookie = cookieOf(req, APP_SESSION_COOKIE);
  const viewer = cookie ? await org.checkHostedAppSession({ organizationId: at.org, name: at.app, cookie }) : null;
  if (!viewer) return refuse();
  return withRenewedSession(await serveHosted(req, url, env, exports, org, at, viewer), viewer.renew);
}

type HostedViewer = { accountId: string; userId: string; displayName: string; isAgent: boolean; scopes: string[]; ticket: string };

/** A hosted app's request once its session checked out: a ui/ file, a host path, or its isolate. */
async function serveHosted(req: Request, url: URL, env: HostedEnv, exports: HostedExports, org: DurableObjectStub<import('../org/object').Org>, at: { org: string; app: string }, viewer: HostedViewer): Promise<Response> {
  const code = (await org.userAppCode(at.app)) as HostedCode | null;
  if (!code) return new Response('This app has no installed version.', { status: 404 });
  if (url.pathname.startsWith(HOST_PATH)) {
    return (await oauthPath(req, url.pathname, org, { organizationId: at.org, name: at.app, ticket: viewer.ticket }))
      || (req.method === 'GET' && (await memberPicture(env, code.manifest, url.pathname))) || new Response('not found', { status: 404 });
  }

  if (req.method === 'GET' || req.method === 'HEAD') {
    const file = `ui${url.pathname === '/' ? '/index.html' : url.pathname}`;
    if (file in code.files && env.BLOBS) {
      const o = await env.BLOBS.get(code.prefix + file);
      if (o) return new Response(req.method === 'HEAD' ? null : o.body, { headers: { 'content-type': typeOf(file), 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' } });
    }
  }

  // The app's own paths: its isolate answers, told who is looking (the headers a viewer sends under that name are dropped).
  const headers = new Headers(req.headers);
  for (const k of [...headers.keys()]) if (k.startsWith('x-freeflow-')) headers.delete(k);
  headers.delete('cookie');
  headers.set('x-freeflow-viewer', JSON.stringify({ organizationId: at.org, accountId: viewer.accountId, userId: viewer.userId, displayName: viewer.displayName, isAgent: viewer.isAgent, scopes: viewer.scopes, ticket: viewer.ticket }));
  const worker = await hostedWorker(env, exports, at.org, code);
  try {
    return await worker.getEntrypoint().fetch(new Request(url.toString(), { method: req.method, headers, body: req.body, redirect: 'manual' }));
  } catch (err) {
    return new Response(`The app failed: ${(err as Error).message}`.slice(0, 300), { status: 502 });
  }
}

/**
 * A draft's preview (§9.6): as an installed app's screen, but its author's alone, its files from the draft, and its isolate
 * the draft's dev install (§9.3).
 */
async function serveDraftScreen(req: Request, url: URL, at: { devHost: string; org: string }, env: HostedEnv, exports: HostedExports): Promise<Response> {
  if (!env.ORG) return new Response('not found', { status: 404 });
  const org = env.ORG.get(env.ORG.idFromName(at.org));
  if (url.pathname.startsWith(APP_UPLOAD_PATH)) return serveUpload(req, url, org, { organizationId: at.org, devHost: at.devHost }, env, exports);
  const token = url.searchParams.get(TOKEN_PARAM);
  if (token) {
    const opened = await org.openDraftSession({ organizationId: at.org, devHost: at.devHost, token });
    if (!opened) return refuse();
    url.searchParams.delete(TOKEN_PARAM);
    return new Response(null, { status: 302, headers: { location: url.pathname + url.search, 'set-cookie': sessionCookie(opened.cookie, opened.maxAge), 'cache-control': 'no-store' } });
  }
  const cookie = cookieOf(req, APP_SESSION_COOKIE);
  const draft = cookie ? ((await org.draftForPreview({ organizationId: at.org, devHost: at.devHost, cookie })) as unknown as Preview | null) : null;
  if (!draft) return refuse();
  return withRenewedSession(await serveDraft(req, url, env, exports, org, at, draft), draft.viewer.renew);
}

type Preview = { name: string; author: string; manifest: UserAppManifest; files: Record<string, Uint8Array>; key: string; egress: string[]; viewer: { accountId: string; userId: string; displayName: string; ticket: string; renew: { cookie: string; maxAge: number } | null } };

/** A draft preview's request once its session checked out: as serveHosted, from the draft. */
async function serveDraft(req: Request, url: URL, env: HostedEnv, exports: HostedExports, org: DurableObjectStub<import('../org/object').Org>, at: { devHost: string; org: string }, draft: Preview): Promise<Response> {
  if (url.pathname.startsWith(HOST_PATH)) {
    return (await oauthPath(req, url.pathname, org, { organizationId: at.org, name: draft.name, ticket: draft.viewer.ticket, dev: draft.author }))
      || (req.method === 'GET' && (await memberPicture(env, draft.manifest, url.pathname))) || new Response('not found', { status: 404 });
  }
  if (req.method === 'GET' || req.method === 'HEAD') {
    const file = `ui${url.pathname === '/' ? '/index.html' : url.pathname}`;
    const body = draft.files[file];
    if (body) return new Response(req.method === "HEAD" ? null : (body as unknown as BodyInit), { headers: { 'content-type': typeOf(file), 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
  }
  const headers = new Headers(req.headers);
  for (const k of [...headers.keys()]) if (k.startsWith('x-freeflow-')) headers.delete(k);
  headers.delete('cookie');
  const v = draft.viewer;
  headers.set('x-freeflow-viewer', JSON.stringify({ organizationId: at.org, accountId: v.accountId, userId: v.userId, displayName: v.displayName, isAgent: false, scopes: draft.manifest.scopes.map((s) => s.id), ticket: v.ticket }));
  try {
    const worker = await draftWorker(env, exports, at.org, draft.author, draft);
    return await worker.getEntrypoint().fetch(new Request(url.toString(), { method: req.method, headers, body: req.body, redirect: 'manual' }));
  } catch (err) {
    return new Response(`The draft failed: ${(err as Error).message}`.slice(0, 300), { status: 502 });
  }
}
