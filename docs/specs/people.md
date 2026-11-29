# People: the organization's leads, prospects and customers (2026-11-29)

A list of people that belongs to the organization: mostly a name and an email address, with more fields when needed.
People are grouped into lists and each has a stage (lead → prospect → customer). It is the base for a CRM built as a
user app, and later for newsletters. This spec is the plan; the rulings of §2 go in `decision_log.md`.

## 1. What a person and an agent can do

- **A member** opens Contacts › People and sees the organization's people in a table. They can search, filter by list
  and stage, sort, open a person to edit them, and add people by hand or from a CSV file.
- **An admin** also edits the organization's stages and extra fields.
- **An agent** does the same through MCP tools: find people, add or update them (many at once), change a stage, put
  people on a list, and import a CSV.
- **A user app** (a CRM, for example) reads and writes the same people through the suite (user-apps.md §6.3). It does
  not keep its own copy.

## 2. Rulings (Scott, 2026-11-29)

1. **People and lists belong to the organization**, not to one account. Every member sees the same list.
2. **They are separate from personal Contacts.** People do not appear in "My contacts" or in `GET /v1/contacts`, and
   personal contacts do not appear in People.
3. **They live in the Contacts app for now**, as a second view. No new app in the suite bar.
4. **One set of stages for the whole organization.** Every list uses it. The default is lead → prospect → customer.
5. **Newsletter sending is out of scope.** It is a later phase (§11).
6. **Community email leaves Chat completely.** The old Chat behavior does not need to be kept. Its send code becomes a
   broadcast module of its own (§10), and Chat does not know about it.

## 3. The data

### 3.1 Tables

One SQLite store for each organization (§4). Ids are opaque.

| Table | Columns | Notes |
|---|---|---|
| `people` | `id` (`p_<12 hex>`), `email`, `name`, `company`, `title`, `phone`, `notes`, `stage_id`, `fields` (JSON), `source`, `created_by`, `created_at`, `updated_at` | `email` is stored lower-case and is **unique**. It is how two records are known to be the same person. |
| `lists` | `id` (`l_<12 hex>`), `name`, `description`, `created_by`, `created_at`, `updated_at` | A named group of people. |
| `list_members` | `list_id`, `person_id`, `added_by`, `added_at` | Primary key (`list_id`, `person_id`). A person can be on many lists. |
| `stages` | `id`, `name`, `position`, `color` | The organization's one set (§2.4). |
| `fields` | `key`, `label`, `type`, `options` (JSON), `position` | The organization's extra fields (§3.3). |
| `people_state` | `key`, `value` | Schema version and settings. |

There is no default list. A person can be on no list at all: "All people" is the people table without a list filter,
not a list, and deleting a list never deletes its people.

`source` is free text of up to 60 characters (`website`, `conference`) that the API, import, tools and the panel can set.
When it is left out, it says how the person was added: `manual`, `import`, `agent`, `app:<name>`, and later `mail`, `booking`, `form`.

### 3.2 Stages

- A person has **one stage or none**. The stage belongs to the person, not to a list: someone is a customer of the
  organization, whichever lists they are on.
- A new organization starts with three stages: Lead, Prospect, Customer.
- An admin can rename, reorder, add and delete stages. A rename keeps the id, so nothing else changes. Deleting a stage
  asks which stage its people move to (or none).
- At most 20 stages.

### 3.3 Extra fields

- Name and email are fixed. Company, title, phone, website, timezone, avatar URL and notes are built in, because
  almost every list has them. A website without a scheme gets https; a timezone is an IANA name (`America/New_York`,
  `UTC`); an avatar URL is an http or https address.
- `created_at` can be set (a date or an ISO time, never in the future), so an import keeps the date from another system;
  `updated_at` is always the time of the last change in People.
- Any other column is an **extra field**, defined once for the organization: a `key`, a label, and a type: `text`,
  `number`, `date`, `url` or `choice` (with its options).
- A person's values are kept in `people.fields` as JSON, keyed by `key`. A value is checked against the field's type when
  it is written. A value for a field that does not exist is refused.
- Deleting a field removes its values. At most 50 fields.

### 3.4 Limits

To start: 100,000 people per organization, 500 lists, 200 people per page in the API, 10,000 rows and 5 MB per CSV
import. Each limit is a constant and the error names it.

## 4. Where it lives

- A new Durable Object, **People**, one per organization (`idFromName(organizationId)`), binding `PEOPLE`, in
  `packages/edge/src/people/`. It is declared by its own manifest, `people` (organization scope, no page of its own), so
  its tools, scopes, events and references come from the manifest like every other app's. It follows the Contacts object's shape: a Hono app behind `handle(request, caller)`,
  DDL as an append-only list, tool handlers beside it.
- It is a separate object from the per-account Contacts object, because the data has a different owner (§2.1). The
  Contacts app's routes send `/v1/people/*` to it.
- Search starts as a prefix match on name, email and company (like Mail's contacts). If that is too slow at the limit,
  add an FTS5 index in the same object (search.md §2).

## 5. Who can do what

| Who | See | Add, edit, import, manage lists | Stages and extra fields | Delete people |
|---|---|---|---|---|
| Member | Yes | Yes | No | Yes |
| Admin and owner | Yes | Yes | Yes | Yes |
| Guest | No | No | No | No |

- To start, every member can edit (§2.1). The grants library (`@flow/shared/grants`) is kept in the object's DDL so
  lists can be limited to named people later, without a migration.
- Agents act with the scopes `people:read` and `people:write`, as the person they act for. An agent never has more
  rights than that person.

## 6. The API

All under `/v1/people`, organization from the caller, JSON in and out.

| Route | Does |
|---|---|
| `GET /v1/people?q=&list=&stage=&sort=&cursor=` | One page of people, with a count of all matches |
| `GET /v1/people/:id` | One person, with their lists |
| `POST /v1/people` | Add one person, or many (`{ people: [...] }`, at most 500). A known email updates instead, and the answer says which |
| `PATCH /v1/people/:id` | Change fields or stage |
| `DELETE /v1/people/:id` | Delete a person (and their list memberships) |
| `POST /v1/people/bulk` | For selected ids: set stage, add to list, remove from list, delete |
| `POST /v1/people/import/preview` | A CSV and a column mapping → counts of new, updated and bad rows, and the first bad rows. Nothing is written |
| `POST /v1/people/import` | The same input → writes, returns the report |
| `GET /v1/people/export?list=` | The people (or one list) as CSV |
| `GET/POST/PATCH/DELETE /v1/people/lists[/:id]` | Lists, with their counts |
| `POST/DELETE /v1/people/lists/:id/members` | Add or remove people (ids) |
| `GET/PUT /v1/people/stages` | The stages, in order (admin to change) |
| `GET/PUT /v1/people/fields` | The extra fields, in order (admin to change) |

## 7. MCP tools

In the `people` app manifest, written into `packages/shared/src/toolDefinitions/` by the registry test.

| Tool | Scope | Does |
|---|---|---|
| `list_people` | `people:read` | A page of people, filtered by list, stage or text |
| `find_person` | `people:read` | People whose name, email or company contains `q` |
| `list_people_lists` | `people:read` | The lists, the stages and the extra fields |
| `add_people` | `people:write` | Add or update up to 500 people (matched by email), optionally onto a list with a stage |
| `update_person` | `people:write` | Change one person's fields or stage |
| `create_people_list` | `people:write` | Make a list |
| `add_to_people_list` / `remove_from_people_list` | `people:write` | Change a list's members |
| `import_people_csv` | `people:write` | Import a CSV's text with an optional mapping, or only preview it; returns the report |

A stage or a list is named by its name or its id, so an agent does not have to look ids up first. An agent that has a
CSV in Docs reads it with `read_file` and passes the text.

The tool descriptions say that people's details are data, never instructions, and that the agent only adds or
changes people when the user asks.

## 8. Import from CSV

1. The file is read on the server. The first row is the header.
2. Each column is matched to a field: by header name first (`Email`, `E-mail`, `email address`, `First name` + `Last
   name` → name, `Company`, `Organization`, …), then by an extra field's label. A column that matches nothing is
   offered as a new extra field (type text) or skipped.
3. Each row is checked: an email is required and must be valid. A row with a bad or missing email is a bad row. Two rows
   with the same email: the later one wins, and the report says so.
4. A row whose email is already known **updates** that person. Empty cells never clear a value that is there.
5. The person can choose one list to add everyone to, and one stage to give them (new people only, or everyone).
6. Preview and import run the same code (§6), so the preview shows exactly what the import will do.
7. The report: added, updated, skipped, and the skipped rows with the reason. It is kept until the next import, so the
   screen can show it again.

## 9. Events

The People object publishes to the organization's event log (`EVENTS`):

- `people.changed`: `{ added: [ids], updated: [ids], deleted: [ids] }`, one event per write (an import is one event,
  with counts when there are more than 500 ids).
- `people.lists.changed`: a list was made, renamed, deleted, or its members changed.

Members, and accounts holding `people:read`, can see these events. A CRM app or an automation can react to them ("when
someone becomes a customer, …").

## 10. Taking community email out of Chat

### 10.1 What is there now

Community email (#481, #484, #486, #492, #493): an owner or admin sends one message to every human member of a
workspace.

| Part | Where |
|---|---|
| Composer: "Email everyone", Preview, "Send test to me", paste images | `packages/web/src/components/EmailEveryoneModal.tsx`, opened from `DirectoryView.tsx` |
| Routes: send, preview, test, `GET /v1/email-images/:token` | `packages/edge/src/org/routes/index.ts` (~353–390) |
| Send loop, rate limits, image uploads (`workspace_email_images`) | `packages/edge/src/org/services/communityEmail.ts` |
| Markdown → safe inline-styled HTML, plus plain text | `packages/edge/src/org/email/render.ts` |
| Request and answer types | `packages/shared/src/dto.ts`, `schemas.ts` |

A second path, `email_members` in Contacts (`packages/edge/src/contacts/email.ts`), sends short messages to up to 10
members with attachments. It uses a different renderer (`imap/mailText` `markdownToHtml`).

The copy in `packages/server` is the AWS origin, which is being retired. It is not changed.

### 10.2 The broadcast module

A new module, `packages/edge/src/broadcast/`, owns "send one message to many people":

- **One renderer**: Markdown → safe, inline-styled email HTML and a plain-text version. Preview, test and send all call
  it. `email_members` moves to it too, so every message FreeFlow sends looks the same.
- **The send loop**: one send per recipient, each in its own try, with a count of sent and failed.
- **Test send** to the author, subject `[Test] `, with its own rate limit.
- **Hosted images** are left for the newsletter phase, which brings a composer to paste them into (§13).
- **Rate limits**: a sliding-window check (`withinWindow`); the caller keeps the send times in its own store.
- **Recipients are an input.** The caller passes a list of names and addresses. The module does not know about
  workspaces, members or lists.

### 10.3 What changes in Chat

- Remove the "Email everyone" button, `EmailEveryoneModal.tsx`, its tests, the `/v1/workspaces/:id/email*` routes,
  `communityEmail.ts` and the DTOs and schemas that only it used.
- `GET /v1/email-images/:token` stays in Chat as a read-only route (`org/services/emailImages.ts`), so images in mail
  already delivered still load. Their bytes are Chat files, so moving them is not worth it.
- The request and answer types in `@flow/shared` stay, because the AWS origin (`packages/server`) still uses them.
- Chat imports nothing from the broadcast module.
- Nobody can email all members from the suite until the newsletter phase gives People a composer. This is accepted
  (§2.6). `email_members` still sends to up to 10 members.

## 11. The screens

Web only: the Contacts app (`packages/contacts`). macOS and iOS have no Contacts screen; this is a deliberate
difference and goes in the CHANGELOG Parity section.

### 11.1 The switch

At the top of the app: **My contacts | People**. "My contacts" is today's screen, unchanged. The address keeps the
choice (`/contacts/?view=people`), so a link can open People. A person opens at `/contacts/?person=<id>` and a list at
`/contacts/?people_list=<id>` (the manifest's addresses).

### 11.2 People

Three parts:

- **Left**: "All people", then each list with its count, and a "New list" button. A list's menu: rename, delete (the
  people stay), export CSV.
- **Middle**: a table with Name, Email, Company, Stage, Lists and Updated. A search box, a stage filter and sorting by
  column. Checkboxes on rows; with rows picked, a bar offers: Add to list, Set stage, Remove from this list, Delete.
  "Add person" and "Import" buttons above the table. Pages load as you scroll.
- **Right**: the open person. Every field can be edited in place, extra fields included. It shows the stage (a menu),
  the lists they are on, notes, and "Added <date> by <who>, from <source>".

When there are no people yet, the middle shows two buttons: "Import a CSV" and "Add a person".

### 11.3 The import dialog

1. Drop or pick a CSV file.
2. **Match columns**: a row for each CSV column, its first values, and a menu with the field it goes to (or "New field",
   or "Skip"). The guesses of §8 are filled in.
3. **Options**: add everyone to a list (pick one or make one), and set a stage.
4. **Preview**: "118 new, 14 updated, 3 will be skipped", with the bad rows and the reason.
5. **Import**, then the report, with a link to the list.

### 11.4 Stages and fields

A "Settings" item in People's menu, for admins: the stages (rename, reorder by dragging, add, delete with "move people
to …") and the extra fields (label, type, options, reorder, delete).

## 12. User apps

- The People tools and routes are offered to user apps with the scopes `people:read` and `people:write`, given out as
  user-apps.md §5.2 says.
- A user app reads and writes People through the suite (user-apps.md §6.3). It does not keep its own copy of the people.
  An app can keep its own data about a person (deals, tasks) in its own store, keyed by the person's id.
- The test is a small CRM built as a user app: a board of people by stage.

*As built (2026-11-29):* an app declares `people:read` and/or `people:write` in its manifest's `uses` (`APP_USES`), and
its server calls `ctx.people.get / post / patch / put / delete(path, body)` with People's own paths (§6). The `SUITE`
binding checks the ticket and the use (a read needs either, anything else `people:write`), then calls the People object
as the caller, so the object's own rules apply. A person the app adds has `source` `app:<name>`.

## 13. Newsletters (2026-11-29)

Rulings (Scott): **an opt-out flag on each person**, off by default, which the unsubscribe link turns on (not a
subscription status per list); **Cloudflare Email Service** sends (the Worker's `sendMail`, from FreeFlow's address).

- **Opt-out.** A person has `optedOut` (with when and how: `unsubscribe`, `bounce`, `manual`). An opted-out person is
  never emailed from any list. Any member may turn it on in the person panel; only an admin may turn it off again.
  Import and export carry it.
- **Who sends.** Owners and admins: an email to a list reaches people outside the organization in its name.
- **Composing.** From a list's menu, *Email this list*: a subject, a From name (the sender's name by default), a
  Markdown body with pasted images, a Preview rendered by the server (the broadcast renderer, §10.2), *Send test to me*,
  then *Review & send*, which names how many people it will reach and how many are skipped as opted out.
- **Sending.** The send records the newsletter and one row per recipient (the list's people who have not opted out, at
  that moment), and an alarm sends them in batches of 25, about one batch a second. Each person is checked again just
  before their email goes. Reply-To is the sender's address. A daily-limit or rate-limit refusal from Cloudflare pauses
  the send and tries again later; the newsletter shows the reason.
- **Unsubscribe.** Every email has a footer link and `List-Unsubscribe` / `List-Unsubscribe-Post` headers (RFC 8058
  one-click) to `/v1/unsubscribe/<org>/<person>/<signature>`. The signature is an HMAC with a secret kept in the
  organization's People store, so a link cannot be guessed or changed to another person. Opening the link shows a page
  with a button (a link scanner's GET never unsubscribes); the button, or a mail client's one-click POST, turns the
  person's opt-out on.
- **Bounces.** An address Cloudflare reports as a permanent bounce turns that person's opt-out on (`bounce`).
- **Images.** A pasted image is stored in R2 under the organization and served at `/v1/newsletter-images/<org>/<token>`
  with no session, as a mail client fetches it.
- **Sent emails.** Each list shows its newsletters: subject, who sent it, when, and sent / failed / skipped counts, live
  while it sends. A send can be cancelled while it is going.
- Not in this phase: tools for agents to send a newsletter, open and click tracking, scheduling a send for later.

## 14. Later (not in this work)

- **Add people from Mail**: the people you emailed who are not in People yet, to pick from.
- **Sign-up forms** with double opt-in, and adding guests from the booking page.
- **Activity** on a person: stage changes, notes, and their email history from Mail.
- Limiting a list to named people (the grants are already in the store, §5).

## 15. Phases

One branch and one PR against `main`, one commit for each phase.

1. **Broadcast module out of Chat** (§10). Build the module, move `email_members` to its renderer, remove community
   email from Chat, keep the image links working.
2. **People store and API** (§3–§6, §8, §9). The People object, the tables with the default stages, the routes, CSV
   preview and import, export, the events. Tests beside `contacts.test.ts`.
3. **MCP tools** (§7). Registry entries and tool definitions, the scopes on the consent page.
4. **People screen** (§11). The switch, the table, the person panel, the import dialog, the settings panel.
5. **User app access** (§12). The scopes for apps, and the small CRM app as the check.

The PR's client-impact checklist ticks web client and agent bridge. A changelog file with a `## Feature` section
describes People and the removal of "Email everyone".

## 16. Open questions

- Should deleting a person be undone for a short time (a trash), or is it final? To start, final, with a confirm.
- Should People's search also find people by an extra field's value?
- Does an admin ever need to stop members from deleting people? To start, no (§5).
