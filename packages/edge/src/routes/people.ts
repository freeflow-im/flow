// FreeFlow People's API, /v1/people/* (docs/specs/people.md §6): the caller is authenticated here (guests refused), then the
// request goes to the People object of their organization (src/people/object.ts), which answers all of it:
//   GET    /v1/people?q=&list=&stage=&sort=&dir=&cursor=&limit=   a page of people, with the count of all matches
//   POST   /v1/people                       one person, or { people: [...] } (at most 500): added, or updated by email
//   GET    /v1/people/:id | PATCH | DELETE  one person
//   POST   /v1/people/bulk                  { action, ids, stageId? | listId? }
//   POST   /v1/people/import/preview        { csv, mapping?, listId? | newListName?, stageId?, stageFor? } → the report, nothing written
//   POST   /v1/people/import                the same → written, the report
//   GET    /v1/people/import/last           the last import's report
//   GET    /v1/people/export?list=          CSV
//   GET    /v1/people/lists | POST, PATCH /lists/:id, DELETE /lists/:id, POST|DELETE /lists/:id/members { ids }
//   GET    /v1/people/stages | PUT (admins)  GET /v1/people/fields | PUT (admins)
import { Hono } from 'hono';
import type { People } from '../people/object';
import { resolveAccountCaller, type AuthEnv } from './auth';

export interface PeopleRouteEnv extends AuthEnv { PEOPLE: DurableObjectNamespace<People> }

export const peopleRoutes = new Hono<{ Bindings: PeopleRouteEnv }>();

const forward = async (c: import('hono').Context<{ Bindings: PeopleRouteEnv }>) => {
  const who = await resolveAccountCaller(c, 'People');
  const res = await c.env.PEOPLE.get(c.env.PEOPLE.idFromName(who.account.organizationId)).handle(c.req.raw, who);
  const out = new Response(res.body, res);
  out.headers.set('Cache-Control', 'no-store');
  return out;
};

peopleRoutes.all('/v1/people', forward);
peopleRoutes.all('/v1/people/*', forward);
