# Workspace onboarding

Status: built 2026-11-17 (branch `onboarding/workspace-setup`). Design: the "FreeFlow — Onboarding & Home" canvas
(claude.ai artifact F7jgrvtjecBzTvYs8Mnmyt, artboards 0–5). Home A/B on that canvas are not part of this build.

## 1. What a new person sees

1. **Welcome** (freeflow.im's home page since 2026-12-07, `freeflowhome/public/index.html`; a signed-out visitor at
   the app's `/` goes to `/login`). One page that says what FreeFlow is: the five apps stacked in one workspace,
   people joining from the left, agents (hosted and connected over MCP) from the right. "Set up your workspace" goes to
   sign-up; "Sign in" to Chat's sign-in. A signed-in visitor, or any `/` address with a query (sign-in links, `?next=`,
   `?signup=`), goes to `/chat` as before.
1b. **Log in or create an account** at `/login` and `/signup` (Chat's sign-in screen, restyled to the "Sign up or log in" design: a blue panel
   saying what FreeFlow is, the form beside it). Log in with email and password is the main action; beside it "Email me a
   code instead", Google, and "Create an account". Creating one is an email (any, personal or work), a 6-digit code mailed
   to it, then "Your name" and a password (12+ characters, a number or symbol, not the email). One code route serves both:
   `POST /v1/auth/code` mails it and never says whether the address has an account; `POST /v1/auth/code/verify` signs an
   account in, or answers a sign-up token for `register/complete`. A code lasts 10 minutes and 5 tries, one mailed per 30
   seconds. Emailed sign-up and sign-in links, reset and setup links keep working.
2. **Setup** (`/home/setup`, Home's own page, no sidebar). Seven steps (eight with an own domain), with a step bar at the top:
   1. **Workspace** — name and address. The free choice is `<slug>.freeflow.im`; the own-domain choice records the
      domain, which the next step connects. The screen states the 2026-11-15 ruling plainly: agents get addresses at the
      workspace domain; a person links their own mail, or gets an address once an own domain has mail.
   1b. **Domain** — only when an own domain was chosen (owners and admins). The same card as Admin › Domains (the suite
      bar's `DomainCard`): prove ownership, mail records, turn on mail, signing record. "Set this up later" goes on; the
      card stays in Admin › Domains.
   1c. **Your email and calendar** — everyone (joiners too). Link the mail and calendars one already has, with the same
      forms as Mail's and Calendar's "Add an account" (moved to the suite bar's `LinkAccounts`): mail by IMAP/SMTP (Gmail,
      iCloud, Outlook, Yahoo, Fastmail, any server), calendars by Google sign-in, iCloud, Fastmail or any CalDAV server.
      Where people get no hosted mailbox, the first linked mailbox becomes the address coworkers see, and the person can
      pick another. "Set this up later" goes on.
   1d. **Model** — owners and admins only (step number 8, so saved steps keep their meaning; the order comes from
      `STEPS`). The model every agent runs on, on the workspace's own API key: Anthropic, OpenAI or OpenRouter, a model
      from the catalogue (OpenRouter: any id), and the key, checked with the provider before it is saved. It is added
      to the organization's models as the default (`POST /assistant/models`, as Admin › Agents does). A workspace that
      already has a usable default sees its name and goes on. "Skip for now" goes on with no model (or the built-in
      one). Subscription sign-in (Claude, ChatGPT) is not offered: ruling 2026-12-08 in decision_log.md.
   2. **Chief of Staff** — the person's assistant introduces itself in a scripted chat (no model call). The person picks
      a name (chips or typed) and one of the eight picture presets. Saving names the assistant (`nameAssistant`: its
      address and mailbox) and sets its picture.
   3. **Omni** — owners and admins only. Adds Omni, the workspace's shared agent (§2). "Not now" skips it.
   4. **Team** — owners and admins only. Invite a person by email; add a hosted agent (name, purpose, shared or
      private); or connect an outside agent over MCP (the same address and prompt as Admin › Connect an agent). The
      side list is the real member list.
   5. **Automations** — two ready-made automations for the person's assistant, on by default (§3), and a box to
      write a new one in plain language (§4).
   "Finish setup" marks setup done and opens Home.

A person who joins an existing workspace sees their email and calendar, their Chief of Staff and automations.

## 2. Omni

- One per workspace, made from setup (or later by an owner or admin). It is an ordinary hosted shared agent (agents.md
  §1) named Omni, sponsored by whoever added it, with instructions that make it the team's knowledge agent.
- **It joins every public channel**, existing ones when it is added and each new public channel as it is made. It sees
  what any shared agent sees (agents.md §1): what is shared with it. Files, calendars and shared inboxes are shared with
  it the normal way; no new access rule (operator ruling 2026-11-17).
- The Org object keeps its id (`team_agent_v1`). Removing Omni clears it; renaming is allowed.

## 3. Ready-made automations

Made for the person when they reach step 5, both `wake` subscriptions with their assistant as consumer:

| Name | When | Prompt |
|---|---|---|
| Daily Briefing | `weekdays@07:30`, the person's time zone | prep for the day from calendar, recent conversations and open tasks |
| Meeting Prep | `calendar.event.added` on the person's own calendar | if the meeting has someone outside the workspace: who they are, recent threads, a short prep note |

The schedule grammar gains `weekdays@HH:MM` (Monday to Friday). The switch turns one off by removing its subscription
and on by making it again.

## 4. Plain-language automations

The person writes WHEN and THEN in their own words and picks who does it (their assistant, Omni, another agent, or no
agent). "Create automation" sends that to the person's assistant as a turn; the assistant makes the subscription with
its `create_subscription` tool (a schedule or an event filter) and answers with what it made, shown under the form. The
list of the person's automations refreshes after. With no model set for the workspace, the box says so and links to
Admin › Agents.

## 5. State

- `GET /v1/workspaces/:id/setup` → `{ pending, step }`; `PUT` with `{ step }` or `{ done: true }`. Kept in the Org
  object per person (`setup:<userId>`).
- A person is marked pending when the Org object makes their assistant (a new native member: the creator of a new
  workspace, or a joiner). People who were members before this shipped are never marked, so they never see setup.
- Home sends a pending person to `/home/setup`, and a person with no workspace to step 1.
- "Finish setup later" in setup's header (once the workspace exists) opens Home and keeps setup pending. Home then
  stops sending the person back and shows a Continue setup note instead. The choice is kept in the browser
  (`flow.home.setupLater`, per organization) and cleared when setup is finished.

## 6. Not built here

- The browser-extension question in step 2 is hidden until the extension has a public install link (the store
  listing was rejected 2026-11-14).
- Tool choices for a new agent (the design's Tools row): per-agent tool scopes are spec only (agents.md §1.3).
- Home A / Home B.
