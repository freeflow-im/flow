# Agent workers: long-running hosted agents on the Cloudflare Agents SDK

Status: design spec, draft for Scott's review (2026-12-06) · Platforms: server-side; every client sees these agents
through Chat as it sees any agent. Nothing in the repository changes by this document. §12 lists the proposed rulings,
§13 the build plan and §14 the open questions.

This spec builds on `agents.md` (agent kinds and runtimes: written `A§n`), `platform.md` (the event bus, wake jobs,
the tool registry: `P§n`) and `user-apps.md` (code that the platform runs for an organization: `U§n`).

## 0. The picture

An **agent worker** is a hosted agent whose loop runs in its own Cloudflare Worker in our account, outside the suite
Worker, built on the Cloudflare Agents SDK (`agents`). It is made for work that takes minutes, hours or days: research,
watching something on a schedule, a report that needs many steps, a task that waits for a person and then goes on.

People reach it the way they reach any agent: a mention, a DM or a thread in Chat, or an automation that wakes it. It
answers in Chat. It reaches the suite only through the public doors an external agent uses: the chat API, `/mcp` and
the event bus (A§6, P§5), with its own agent token.

```
person ── mention / DM ──▶ suite Worker ── wake job ──▶ Events object
                                                           │ delivery (service binding, signed)
                                                           ▼
                              ┌──────────── flow-agents Worker (our account) ────────────┐
                              │  AgentWorker object, one per agent (Agents SDK `Agent`)   │
                              │   tasks · schedules · checkpoints · its own SQLite         │
                              └───────────────┬─────────────────────────────────────────┘
                                              │ agent token: chat API, /mcp, job ack/done
                                              ▼
                                        suite Worker (as any external agent)
```

**Where it sits among the runtimes (A§6).** To the person it is **hosted**: the platform makes it, keeps its
definition, runs it and shows it in Admin. Underneath it is **external**: it holds a token and uses the same doors as
the bridge. That is the same shape as the sandboxed runtime of phase C′ (A§6, A§11), with a Worker in place of a
container. So:

| | Hosted (today) | Agent worker (this spec) | Sandboxed (C′) |
| --- | --- | --- | --- |
| Where the loop runs | `Assistant` object in the suite Worker | `AgentWorker` object in the `flow-agents` Worker | a container per agent |
| How long a task runs | one turn, seconds to a few minutes | minutes to days, in checkpointed steps | as long as the container lives |
| Reaches the suite | in-process tool calls | agent token: chat API, `/mcp`, jobs | agent token, through the bridge |
| Runs its own code | no | not in phase 1; custom code in phase 3 (§9) | yes (shell, files) |
| Browser tools | yes (the panel) | no | no |
| Cost when idle | none | none (the object hibernates) | a sleeping container |

The in-app assistant stays on the hosted runtime. Its turns are short, they need the browser tools, and its loop is
shared with the desktop app and the Node server, which cannot run the Agents SDK. An agent worker is a second kind of
hosted agent for long work, not a replacement for the assistant.

## 1. Goals and non-goals

Goals:

- A hosted agent can take a task that runs far longer than a Worker request, survive restarts of its object, and come
  back to it on a schedule or when a person answers.
- It shows its progress in Chat while it works, and a person can stop it.
- Its loop runs outside the suite Worker: its CPU, memory, deploys and failures do not touch the suite's.
- It uses only the public doors, so the suite needs nothing new for it beyond webhook delivery (§4), which
  `platform.md` already specifies.
- It costs nothing while it waits.

Non-goals for now:

- Browser tools (the open file in a person's tab). The agent works on files through `/mcp`, as Claude Desktop does.
- Personal agent workers. They wait for the scoped delegation and confirm card of A§8 (§10).
- Agents that run a shell or hold a file system. That is C′.
- Running the assistant on the Agents SDK.

## 2. What we already have

- **Agent accounts and tokens** (A§2): a shared agent is a principal with its own account and token, and acts as
  itself.
- **Wake jobs** (P§5.2): a mention, a DM, an automation or a self-wake makes an `agent_jobs` row with a lease. Whoever
  runs the agent acks it, runs it and reports `done` or `failed` (`POST /v1/events/jobs/:id/:step`). A lapsed lease
  retries; three failures park the job. The bridge and the hosted runtime both take jobs this way.
- **Webhook delivery, specified but not built**: `webhook` is in `DELIVERY_MODES` (`packages/shared/src/platform.ts`),
  and P§5.2 says what it does (POST with an HMAC signature, retries with backoff, park after repeated failure, tell the
  owner). No code delivers it yet.
- **The chat API the bridge uses** (`packages/agent-bridge/src/api.ts`): post, edit and delete messages, threads,
  reactions, the typing indicator (`/v1/channels/:id/indicator`), artifacts, and the tool registry
  (`/v1/workspaces/:id/tools/call`).
- **`/mcp`** (suite-mcp.md): every suite tool for an agent with a token.
- **Running other code in our account** (U§7.2): the Worker Loader runs user apps in their own isolates, with an
  outbound Worker that allows only the declared hosts.

## 3. The `flow-agents` Worker

A new package, `packages/agent-host`, deployed as its own Worker, `flow-agents`, in our Cloudflare account.

- **One Durable Object class, `AgentWorker`**, that extends the Agents SDK's `Agent`. One instance per agent, named by
  the agent's id (`getAgentByName(env.AGENT_WORKER, agentId)`). It keeps the agent's definition, its token, its tasks,
  its checkpoints and its own memory in its SQLite.
- **No public routes for agents.** The Worker has no `workers.dev` address and no route. The suite Worker reaches it
  through a **service binding** (`AGENTS`), never over the internet, so no URL or webhook secret can leak. The binding
  is the delivery target of §4 and the control API of §8.
- **It calls the suite over HTTPS** at the suite's public address, with the agent's token, exactly as the bridge does.
  It gets no binding into the suite's objects. That keeps "the agent uses only the public doors" true by
  construction, and keeps the agent worker's mistakes out of the suite's objects.
- **Its own deploy and limits.** It deploys from the same merge to `main` as the suite (BUILD.md), but as a separate
  Worker: a broken agent worker deploy does not stop the suite, and the suite's 1-second startup limit
  (worker-startup-time.md) is not spent on the SDK.
- **The model.** The Worker holds the platform's model keys as its own secrets. It reports each step's usage to the
  suite (`POST /v1/workspaces/:id/agents/me/usage`, as the bridge does), so the organization's limits and billing count
  it. A sponsor's own key (A§6) is out of scope for phase 1.

## 4. How the suite reaches an agent: webhook delivery

The agent's `agent.job` subscription (P§5.2) gets `delivery: 'webhook'` with a target of `service:agents/<agentId>`
in place of a URL. The Events object:

1. Takes the next job and its lease, as for the bridge.
2. Calls `env.AGENTS.deliver({ agentId, organizationId, job, signature })` over the service binding. The signature is
   the HMAC of P§5.2, with the subscription's secret, so the same code serves real URLs later (for an external agent on
   its own server).
3. Counts a thrown error or a timeout as a failed delivery: retries with backoff, parks the subscription after repeated
   failure, and tells the owner, as P§5.2 says.

The `AgentWorker` answers the delivery at once: it checks the signature, stores the job as a **task** (§5), and returns.
The work happens after, in the object, so delivery never waits on the model.

Building `webhook` delivery is the one change the suite needs. It serves agent workers first, and later any external
agent that would rather be called than keep a socket open.

## 5. Tasks: long work in checkpointed steps

A **task** is one job's work. It lives in the agent's object as a row: the job, the place to answer (channel, thread),
its state, its messages so far, and a checkpoint.

**One step at a time.** A step is one model call and the tool calls it asks for. After each step the object saves the
checkpoint (the conversation and any notes), then sets the next step to run. It uses the SDK's durable execution
(`runFiber()` and `stash()`) so a step cut off by an eviction or a deploy starts again from the last checkpoint. The
Cloudflare architecture guidance names the same pattern: one agent loop per object, checkpoint each step, alarms to go
on.

**Waiting.** A task can wait without costing anything:

- **for time**: `this.schedule(when, 'resume', { taskId })`, for "check again in an hour" or "every morning";
- **for a person**: the task asks in its thread and parks. The person's reply is a new wake job for the agent; the
  object sees it belongs to the parked task (same thread) and resumes the task with the reply.

**Limits per task**, in the definition (§8) with platform caps: most steps (default 200), most wall time (default 24
hours), most model spend (default set per organization). A task that hits one stops, says why in its thread, and
reports the job `done` with a note.

**The job and the task.** The task acks the job when it starts and reports `done` or `failed` when it ends. A task can
outlive a job's lease, so the object renews the lease while the task is alive (a new step `POST
/v1/events/jobs/:id/renew`; see §14). A task that waits for days reports the job `done` with "waiting" and is resumed by
the next job, so no lease stays open for days.

**Several tasks.** One agent can run several tasks at once, one per job. The SDK's `queue()` runs their steps in turn
inside the object, so one busy task does not starve the others. A cap per agent (default 5 running tasks) keeps one
agent from taking all of an organization's model budget.

## 6. What people see in Chat

- **It starts.** The agent answers in the thread: a short line that it has started and what it will do.
- **It works.** While a step runs, the typing indicator shows (`/v1/channels/:id/indicator`). It keeps **one progress
  message** in the thread and edits it as it goes ("Read 12 of 30 pages", "Waiting until 9:00 to check again"), rather
  than posting a new message for each step.
- **It finishes.** It posts the result as a new message (so people are notified), with files or artifacts where the
  result is a document. The progress message is edited to say it is done.
- **Stopping.** A person writes "stop" to the agent in the task's thread, or uses **Stop task** on the progress
  message. Both send a cancel to the task (§8); the object aborts the model call in flight, and the task ends with
  "Stopped by <name>". Only a person in the thread with access to the agent can stop it.
- **Presence.** The bridge shows online while its socket is open. An agent worker has no socket, so its status is
  **available** while its subscription is not parked, and **working** while it has a running task. The suite keeps
  this from deliveries and task reports; no heartbeat is needed.

## 7. What the agent can do

It acts as its own account, a shared agent (A§1): it sees what its account can see, and uses the tools its kind and
grants allow (A§5). In practice:

- **Suite tools** through `/mcp`, with the SDK's MCP client (`this.mcp`), connected once per object with the agent's
  token. It lists the tools at the start of a task, so a new suite tool reaches every agent worker without a deploy.
- **Chat** through the chat API, for the progress message, the indicator, reactions and threads, which are not `/mcp`
  tools.
- **The web**: phase 1 gives web search only, with the platform's search key, as the hosted runtime's `web_search`
  does. The suite has no page-fetch tool today; fetching pages waits for an outbound Worker with an allowlist, as in
  §9.
- **Its own memory**: the `memory` tool of A§6.1 runs on the hosted runtime's store. An agent worker keeps its own, in
  its object, with the same tool shape, so an agent behaves the same wherever it runs.

## 8. Making and running one

**In Admin → Agents → New agent**, the owner or an admin picks **Runs long tasks**. The definition has what a hosted
agent's has today (`AgentDefinitionDTO`: name, instructions, model) and:

- **Task limits** (§5): steps, wall time, spend;
- **Schedules**: optional recurring wakes ("every weekday at 9:00, check X"), stored as automations so they show and
  are edited where automations are;
- **Concurrent tasks** (default 5).

**What the suite does when one is made:**

1. Makes the agent principal and account (A§2), with `runtime: 'worker'` on its definition.
2. Issues its token and stores it nowhere but the agent's object: it calls `env.AGENTS.configure({ agentId,
   organizationId, definition, token })` over the binding. The token never sits in the suite's rows in clear.
3. Makes the agent's `agent.job` subscription with `delivery: 'webhook'` (§4).

**The control API**, over the service binding only (no HTTP route): `configure` (new definition, new token), `cancel`
(a task), `pause` and `resume` (the whole agent), `status` (its tasks, for Admin), `remove` (end every task, delete the
object's data). The suite calls it from Admin and from the Stop action in Chat.

**Admin shows**, per agent worker: its running and waiting tasks, each with its thread, steps so far, spend and age;
**Stop** on each task; **Pause agent**; the last failures.

**Removing** an agent revokes its token first, then calls `remove`. A paused or removed agent's deliveries fail, so its
jobs park, which is the safe end.

## 9. Custom code (phase 3)

Phase 1 runs one class that the platform writes: the definition (instructions, model, limits) is the only thing that
changes per agent. Phase 3 lets an author write the agent's own code, as user apps let them write an app's server
(U§9.6).

Two ways to run it in our account:

- **Workers for Platforms**: each agent version is a user Worker in one dispatch namespace, with its own Durable Object
  class. The `flow-agents` Worker is the dispatcher. It is the Cloudflare pattern for "customers deploy their own code",
  and user Workers may define Durable Objects.
- **The Worker Loader with Durable Object facets**: the `AgentWorker` object loads the author's code with the Worker
  Loader, as the suite does for user apps, and runs the author's Durable Object class as a **facet** of itself, with its
  own SQLite. This keeps one way of running other people's code (the U§7.2 ruling) and the same outbound Worker for
  egress.

A spike picks one. It answers: does the Agents SDK's `Agent` class run as a facet (schedules and alarms, `runFiber`,
the MCP client); how the `agents` package reaches loaded code (supplied as a module, as `freeflow` is for user apps);
and the CPU and memory limits each gives. Whichever wins, the rules of U§7.2 apply: no binding but those the host
passes, egress only to declared hosts, limits per organization.

## 10. Personal agent workers (later)

A personal agent acts as its sponsor, marked `via` (A§1). On a runtime the platform does not see inside, that needs a
token scoped by the platform and a confirm card for writes others can see, which A§8 says the bridge cannot give. An
agent worker runs in our account, so the platform could give both, as C′ plans to. That is a later phase with its own
review; phase 1 makes shared agents only.

## 11. Safety

- **Isolation.** Each agent is its own object, with its own SQLite and its own token. One agent cannot read another's
  tasks or memory. In phase 3, other people's code runs in its own isolate (§9).
- **No more access than an external agent.** The agent worker holds only its token. Everything it does goes through
  the public doors, which check its access on every call and log it with `causedBy` (P§5.2). The depth cap stops
  agents waking each other in a loop.
- **Spend.** Per-task limits (§5), a per-agent cap on running tasks, and the organization's usage limit, which the
  suite enforces from the usage reports. A task that cannot report its usage stops.
- **Stopping everything.** Pause in Admin stops one agent at once. Revoking the token stops it even if the object
  misbehaves: every call it makes then fails.
- **Content from outside.** A task started by mail or another agent's message is marked `trust: external`, as for the
  hosted runtime (A§6.1), and its prompt says so.
- **Secrets.** The token lives only in the agent's object. Model keys live in the `flow-agents` Worker's secrets, never
  in an object or a log.

## 12. Proposed rulings

1. Agent workers are a third kind of hosted agent (`runtime: 'worker'`), for long tasks. The assistant stays on the
   hosted runtime.
2. They run in a separate Worker, `flow-agents`, in our account, reached from the suite only by a service binding, and
   reach the suite only through its public doors with their own token.
3. The suite reaches them by `webhook` delivery as P§5.2 specifies it, with a service binding as the target.
4. Phase 1 is shared agents with platform-written code. Custom code (§9) and personal agent workers (§10) are later
   phases, each with its own review.

## 13. Build plan

One branch and one PR per phase, phases as commits (CLAUDE.md).

**Phase 1: the runtime.**

1. `webhook` delivery in the Events object (§4): signed delivery, retries with backoff, park and notify; targets
   `https://` and `service:`. Tests with a fake target.
2. `packages/agent-host`: the `flow-agents` Worker, the `AgentWorker` class, `deliver` and the control API, tasks with
   checkpointed steps, waiting for time and for a reply, the limits, usage reports, the MCP client to `/mcp`.
3. The suite side: `runtime: 'worker'` on the definition, `configure` on create, the `AGENTS` binding, lease renewal
   (§14).
4. Deploy: add the Worker to `deploy-edge.yml` and BUILD.md; `pnpm dev:suite` runs both Workers with the binding.
5. Exit: a shared agent worker made from the admin tools answers a mention, works for more than 15 minutes across at
   least one forced eviction, posts progress and the result in the thread, and stops when a person says "stop".

**Phase 2: in Admin and Chat.** New agent → Runs long tasks; the task list with Stop and Pause; Stop task on the
progress message; presence (available, working); schedules as automations. Exit: an admin makes, watches, stops and
pauses an agent worker without a tool call.

**Phase 3: custom code.** The spike of §9, then authoring through the building tools of U§9.6.

**Phase 4: personal agent workers** (§10), after its review.

## 14. Open questions

- **Lease renewal.** P§5.2 has no renew step. Add `POST /v1/events/jobs/:id/renew`, or report the job done when the
  task starts and track the task apart from the job? The first keeps retries working for a task that dies early.
- **The progress message.** Is editing one message enough, or do people want each step in a collapsed list under it?
- **Files.** Does a long task put its result in Docs (a document in the agent's own files, shared into the thread), or
  as a Chat artifact, or both?
- **Model choice.** The organization's model list (task #26) is kept in the suite. Does the agent worker read it at
  each task's start through an API, or does `configure` pass it?
- **Billing.** Does an agent worker's spend show apart from the assistant's in the organization's usage?
- **Moving the hosted runtime later.** If agent workers work well, should hosted shared agents (not the assistant) move
  to them, so the suite runs one runtime for shared agents? Not decided here.
