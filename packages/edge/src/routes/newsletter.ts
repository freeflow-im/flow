// The public half of People newsletters (docs/specs/people.md §13): no session, because the reader is a person who got
// an email, their mail client, or its image proxy.
//   GET  /v1/unsubscribe/<org>/<person>/<sig>   a page with an Unsubscribe button (a link scanner's GET changes nothing)
//   POST /v1/unsubscribe/<org>/<person>/<sig>   the button, or a mail client's one-click POST (RFC 8058): opted out
//   GET|POST /v1/unsubscribe/preview            the link in a test email and the preview: a page that says so
//   GET  /v1/newsletter-images/<org>/<token>    a pasted image, from R2
// The signature is checked by the organization's People object. A bad link is one 400 page whatever was wrong with it.
import { Hono, type Context } from 'hono';
import type { People } from '../people/object';
import { newsletterImageKey } from '../people/object';
import { brokenPage, confirmPage, donePage, testPage } from '../people/newsletter';

export interface NewsletterRouteEnv { PEOPLE: DurableObjectNamespace<People>; BLOBS: R2Bucket }
type C = Context<{ Bindings: NewsletterRouteEnv }>;

export const newsletterRoutes = new Hono<{ Bindings: NewsletterRouteEnv }>();

const html = (body: string, status = 200) =>
  new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex', 'referrer-policy': 'no-referrer' } });

newsletterRoutes.on(['GET', 'POST'], '/v1/unsubscribe/preview', () => html(testPage()));

async function unsubscribe(c: C, confirm: boolean): Promise<Response> {
  const { org, person, sig } = c.req.param() as { org: string; person: string; sig: string };
  if (!/^[A-Za-z0-9-]{1,64}$/.test(org) || !/^p_[0-9a-f]{12}$/.test(person) || !/^[A-Za-z0-9_-]{16,40}$/.test(sig)) return html(brokenPage(), 400);
  const r = await c.env.PEOPLE.get(c.env.PEOPLE.idFromName(org)).unsubscribe(org, person, sig, confirm);
  if (!r.ok) return html(brokenPage(), 400);
  return html(r.done ? donePage(r.email) : confirmPage(r.email));
}

newsletterRoutes.get('/v1/unsubscribe/:org/:person/:sig', (c) => unsubscribe(c, false));
newsletterRoutes.post('/v1/unsubscribe/:org/:person/:sig', (c) => unsubscribe(c, true));

newsletterRoutes.get('/v1/newsletter-images/:org/:token', async (c) => {
  const { org, token } = c.req.param();
  if (!/^[A-Za-z0-9-]{1,64}$/.test(org) || !/^[0-9a-f]{32}\.(png|jpg|gif|webp)$/.test(token)) return c.json({ error: { code: 'not_found', message: 'no such image' } }, 404);
  const obj = await c.env.BLOBS.get(newsletterImageKey(org, token));
  if (!obj) return c.json({ error: { code: 'not_found', message: 'no such image' } }, 404);
  return new Response(obj.body, {
    headers: {
      'content-type': obj.httpMetadata?.contentType ?? 'application/octet-stream',
      'content-disposition': 'inline',
      'cache-control': 'public, max-age=31536000, immutable',
      'x-content-type-options': 'nosniff',
    },
  });
});
