# Changelog

**Entries no longer live in this file.** As of 2026-08-06, every feature or fix
PR adds its own file to `changelog/` (`YYYY-MM-DD-slug.md` — format in
`changelog/README.md`), so concurrent PRs cannot conflict. FEATURES.md is
generated from those files by `scripts/build-features.mjs`.

This file keeps two things:
- the **Parity** ledger below — a change that lands on one client but not the
  others MUST still add a line here (and remove it when closed);
- the index of frozen history archives at the bottom.

## Parity

- **Virtual backgrounds in meetings are on web and desktop only (2026-12-11, Taskboard task 89).** The picker is on the Meet check screen and in the room, which macOS opens in its browser view (WKWebView: untested, Safari 17+ engine needed) and iOS in the browser, where the package does not run on iOS (closes with Meet phase 6: the RTK iOS SDK's own video filters).
- **The Docs share bar and the Files tab's "Shared from Docs" are on web and desktop only (2026-12-08, Taskboard task 83).** macOS and iOS show Docs links as cards but cannot share a file with the channel from the message box (gap to close: same `/v1/references/reach` and `/share` endpoints).
- **Opening a Docs card inside Chat, and Docs' own thumbnail on it, are on the web only (2026-12-08, Taskboard task 86).** Both frame Docs pages, which need the suite's address and cookie sign-in: the desktop app keeps the plain card preview and opens the file in Docs; macOS and iOS keep their plain cards and open the file in the browser (gap to close).
- **Chat's Calendar and Docs side panel is on the web only (2026-12-08, Taskboard task 85).** The desktop app serves Chat from `app://flow` and signs in with a token, so the panels' pages (same-address, cookie sign-in) cannot show there; macOS and iOS have no side panel (gap to close, desktop first).
- **Attaching a Docs file to a web page's upload field (`browser_attach`) is FreeFlow Browser only (2026-12-08, Taskboard task 82).** The browser tools run only through the Chrome extension, so macOS, iOS and the desktop app have no equivalent (deliberate).
- **Mail autosave to Drafts and the minimizable composer are on web and desktop only (2026-12-04, Taskboard task 78).** Mail is web only; macOS and iOS have no Mail (deliberate).
- **Agents speaking aloud plays on web and desktop only (2026-12-03, Taskboard task 76).** The player is in the suite bar; macOS and iOS do not play `speak` yet (gap to close: same part URLs with AVPlayer).
- **Pasting images into the Mail and Calendar assistant panels is on web and desktop only (2026-11-30, Taskboard task 68).** Mail and Calendar are web only; macOS and iOS have no assistant panel there (deliberate). Images pasted in Chat reach hosted agents from every client.
- **Static MCP keys (Raw MCP connect) are made in web Admin only (2026-11-30, Taskboard task 67).** The card is in Admin › Connect an agent and Admin › Agents, which macOS and iOS do not have (deliberate, as for the rest of Admin); `/mcp` accepts the keys from any client.
- **Mail unread counts capped at 500+ are on web and desktop only (2026-11-30, Taskboard task 66).** Mail and Home are web only; macOS and iOS have no Mail (deliberate).
- **Contact photos and vCard import are on web and desktop only (2026-11-29, Taskboard task 44).** They are in the suite's Contacts app, which macOS and iOS do not have; the contacts tools leave photos out (deliberate, as for the rest of Contacts).
- **Emailing a People list is on web and desktop only (2026-11-29, Taskboard task 62).** The composer and Emails sent are in the suite's Contacts app, which macOS and iOS do not have; the unsubscribe pages work in any browser (deliberate, as for the rest of People).
- **People is on web and desktop only (2026-11-29, Taskboard task 60).** The People view is in the suite's Contacts app, which macOS and iOS do not have; agents reach the same people through the MCP tools (deliberate, as for the rest of Contacts).
- **Skipping an upload a Docs folder already has is on web and desktop only (2026-11-28, Taskboard task 57).** It is in the suite's Docs file list, which macOS and iOS open in the browser (deliberate). The MCP Docs desktop app keeps numbering a copy (`notes 2.md`, deliberate), and the ChatGPT plugin's library, which uploads through its own ticket route, still adds a second file (gap to close).
- **The sound when someone else joins a meeting is on web and desktop only (2026-11-30, Taskboard task 64).** It plays in the Meet room, which macOS and iOS open in the browser (closes with Meet phase 6, native call screens).
- **Shrinking or hiding your own video in a meeting is on web and desktop only (2026-11-28, Taskboard task 59).** The Shrink button is on the Meet room's own tile, which macOS and iOS open in the browser (closes with Meet phase 6, native call screens).
- **Dropping several files on a Docs folder at once is on web and desktop only (2026-11-28, Taskboard task 55).** The file list is the suite's Docs app, which macOS and iOS open in the browser (deliberate, as for the rest of Docs).
- **The FreeFlow Browser side panel is Chrome only (2026-11-26, Taskboard task 54).** It is a Chrome extension: the panel is the suite's `/home/browser` page framed by the extension, so the desktop shell, macOS and iOS have no way to show it (deliberate; the same chat is in every client's assistant).
- **Dragging a file onto a folder of the Docs folder tree is on web and desktop only (2026-11-26, Taskboard task 53).** The tree is the suite's Docs panel, which macOS and iOS open in the browser (deliberate, as for the rest of Docs).
- **Pinning a participant in a meeting is on web and desktop only (2026-11-26, Taskboard task 49).** The pin button is on the Meet room's tiles, which macOS and iOS open in the browser (closes with Meet phase 6, native call screens).
- **The floating New message button over Mail's list is on web and desktop only (2026-11-26, Taskboard task 51).** Mail is web only; macOS and iOS have no Mail (deliberate).
- **Choosing the camera, microphone and speaker for a meeting is on web and desktop only (2026-11-25, Taskboard task 48).** The pickers are on the Meet check screen and in the room, which macOS and iOS open in the browser; Safari (including iOS) has no speaker choice, so the Speaker picker is hidden there (closes with Meet phase 6, native call screens).
- **The off-today chip and arrowed Today button are web and desktop only (2026-11-25, Taskboard task 43).** macOS and iOS have no Calendar day or week views yet (gap to close with Calendar there).
- **Send as email from Docs is on web and desktop only (2026-11-24, Taskboard task 37).** File › Send as email opens Mail's composer beside the file; Mail is web only, so macOS and iOS do not offer it (deliberate).
- **The reconnect-calendar label is web and desktop only (2026-11-24, Taskboard task 38).** It is drawn by the suite bar, so macOS and iOS do not show it; their calendars sync through the same server, which stops at `auth_failed` (gap to close: a native banner).
- **Editing an automation is in web Admin only (2026-11-23, Taskboard task 32).** The Edit button is in Admin › Automations, which macOS and iOS do not have (deliberate, as for the rest of Admin); the PATCH route serves any client.
- **Sending an agent to a meeting is on web and desktop only (2026-11-23, Meet phase 5, Taskboard task 29).** "Send an agent" is in the Meet room's People panel, which macOS and iOS open in the browser; the agent's Notes are ordinary Docs files and its chat lines reach every client. Bridge (external) agents cannot be sent yet: they do not see meeting chats (gap to close).
- **Recording a meeting is on web and desktop only (2026-11-22, Meet phase 4, Taskboard task 28).** The Record button and badge are in the Meet room, which macOS and iOS open in the browser; the saved video and transcript are ordinary Docs files and the chat line reaches every client (closes with Meet phase 6, native call screens).
- **Choosing among several organization models, and pinning an agent to one, is in web Admin only (2026-11-22, Taskboard task 26).** Every client's agents run on the pinned or default model, because the server resolves it; macOS and iOS have no Admin (deliberate, as for the rest of Admin).
- **Agent alerts (`show_alert`) show on web only (2026-11-22).** The cards come from the suite bar, whose alert socket signs in with the same-origin session cookie; macOS and iOS have no suite bar, and the desktop shell (served from `app://flow`) is not checked (gap to close: native cards or APNs pushes, and a token sign-in for the desktop shell's socket).
- **Chat's address names the organization and channel on web and the desktop shell only (2026-11-22, Taskboard task 24).** `/chat/<org-slug>/<channel>`; macOS and iOS have no address bar, and their share and deep links still use `?open=channel:<id>`, which keeps working (deliberate, unless native apps learn to open these paths).
- **The assistant panels name the agent and its model (2026-11-22, Taskboard task 23).** Mail, Calendar, Docs and the suite panel (Home, Admin, installed apps) on web and in the desktop shell; macOS and iOS have no assistant panel yet (gap to close with the native assistant panel).
- **Agents' AI usage is in web Admin only (2026-11-21, Taskboard task 22).** The Usage link and chart (input by uncached, cache writes and cache reads; a By model table and filter) are in Admin › Members, which macOS and iOS do not have (deliberate, as for the rest of Admin).
- **Sign-in codes found in mail, and their desktop notifications, are on web only (2026-11-20, Taskboard task 21; 2026-11-21).** Mail is web only; macOS and iOS have no Mail (deliberate).
- **The unread dot on the tab icon is web only (2026-11-20, Taskboard task 20).** A browser tab has no app badge, so web Chat dots its favicon; macOS, iOS and the desktop shell show their dock/app badge instead (deliberate).
- **The global scratchpad is web only (2026-11-20, Taskboard task 16).** The button beside the suite bar's bell and its popup are on every web page and in the desktop shell; macOS and iOS have no suite bar and show no button, though the "Global Scratchpad" whiteboard is an ordinary Docs file (gap to close: a native button opening it).
- **Muting a mail conversation is web only (2026-11-19, Taskboard task 10).** Mail is web only; macOS and iOS have no Mail (deliberate).
- **Meeting alerts under the suite bar and their desktop notifications are web only (2026-11-19, Taskboard tasks 12 and 15).** A card slides down from the suite bar 2 minutes before each timed event not declined, with Join, on every web page and in the desktop shell, and since task 15 it raises a desktop notification too; macOS and iOS show neither the card nor the notification (gap to close: a native banner, or the meeting's notification).
- **Email sign-in codes and the new sign-in design are on web only (2026-11-17, docs/specs/onboarding.md §1).** macOS and iOS keep their own sign-in (password, links, Google, Apple); the server's code routes are ready for them (gap to close).
- **Workspace setup and the Welcome page are on web only (2026-11-17, docs/specs/onboarding.md).** The five setup steps run in web Home (and the desktop shell); a new person on macOS or iOS starts in the workspace chooser as before, and Omni and the ready-made automations reach them through the server (gap to close: open setup in the browser from the native chooser).
- **Installed apps and building them are on web and desktop only (2026-11-17, docs/specs/user-apps.md §10).** The Apps menu, the `/apps/<name>` pages, the Build app page (with its "Understanding apps" help) and Admin → Apps are in the web clients; macOS and iOS show no Apps menu (gap to close: open an app in the artifact panel's web view on macOS, the system browser on iOS). Agents on every client get the apps' tools and the building tools. Sign-in to other services (OAuth, 2026-11-22, task 30) is part of this: its forms are in the web Admin and Build pages.
- **Approving an agent's email is on web only (2026-11-17, decision_log R-E).** The Send message card is in the web assistant panels and Home; on macOS and iOS the agent's DM note shows the email and its Review and send link opens Home in the browser (gap to close with the native assistant panel).
- **The panel's agent picker and the Admin-page admin tools are on web only (2026-11-29, docs/specs/agents.md §1.4).** On web Admin (and the desktop shell) an owner's or admin's own assistant has the admin tools; macOS and iOS have no Admin app and no agent picker (deliberate for Admin; picker is a gap to close with the native assistant panel).
- **Meetings in Chat and the in-meeting chat are web only (2026-11-16, docs/specs/meetings.md §9 3b).** Web Chat's Meetings list and Meet's Chat tab; macOS and iOS get a meeting chat's mentions (Activity, push) and open its channel from them, but have no Meetings list (gap to close; Meet itself is web and desktop only).
- **Channel visitors are invited and labelled on web only (2026-11-16, docs/specs/chat-visitors.md).** Invite a visitor, the Visitors section and the visitor's own page are web Chat (V11, deliberate); the Visitor label on a visitor's name is web only too, so macOS and iOS show a visitor's messages with no label (gap to close, phase 3 of the spec).
- **Picking the address coworkers see is on web only (2026-11-15).** A person without a hosted address picks a linked mailbox in web Mail's account settings; macOS and iOS have no Mail and show no addresses (deliberate).
- **Your own email aliases are managed on web only (2026-11-16).** Members add and remove aliases in web Mail's account settings, and admins manage addresses in web Admin; macOS and iOS have no Mail or Admin (deliberate).
- **Emailing someone from a calendar event is web only (2026-11-16).** The mail icon by a guest opens Mail's composer beside Calendar; macOS and iOS have no Mail (deliberate).
- **Meet and huddle calls run on web and desktop only (2026-11-16, docs/specs/meetings.md).** The Meet app and its rooms run in the browser and the desktop shell; on macOS and iOS the Huddle button and ring card open the room in the browser (gap to close in Meet phase 6, native call screens).
- **Channels an agent made are nested under the agent on web only (2026-11-15).** Web Home and Chat (and the desktop shell) list them under the agent's row; macOS and iOS still list them under Channels (gap to close; the data is `createdBy`, already on every client).
- **The side panel is on web only (2026-11-13, docs/specs/side-panel.md).** Mail on the web and the desktop shell shows Calendar and Docs in a side panel; macOS has none (gap to close later), and iOS has none by design (no room beside the main view).
- **Creating members and the Set your password page are web-only (2026-11-13).** Create member is in the web Admin app (no native admin surface, by ruling); the emailed setup link opens the web page on every device, as reset links always have. The server's "Forgot password" change reaches every client. Deliberate.
- **The reconnect bar is gone from web Chat only (2026-11-13).** Web no longer draws the animated line under the channel header while the socket reconnects or catches up (Scott asked for it removed); macOS (`SyncBar.swift`) and iOS (`ChannelScreen`) still show theirs. Decide whether to remove it there too.
- **Message search is on web only (2026-11-13, docs/specs/search.md).** The search runs on the server for every client (`GET /v1/workspaces/:id/search`, the assistant's `search_messages`, the bridge's `search_history`); web Chat's suite bar search opens a results view. macOS and iOS keep their in-conversation find only (gap to close; deferred by Scott for now).
- **Agent memory is seen and edited on web only (2026-11-13, docs/specs/agents.md §6.1).** Agents remember on every client (the memory is the server's), and the web panel labels memory steps; the Memory tab is in the web Admin app (web-only by ruling), and the native apps show no memory steps. Gap to close with the native assistant panel.
- **Several private agents per person are made and picked on web only (2026-11-12, docs/specs/agents.md §1.3).** Every client lists the extra agents as members and shows their Chat messages, and Chat routing is on the server; making, editing and removing them is in the web Admin app (web-only by ruling), and the panel picker is web's. macOS and iOS can DM and mention them; gap to close with the native assistant picker.
- **Removing someone from a channel is on web only (2026-11-12).** Web's channel members list has Remove on the rows the server allows: every member for an owner or admin, and a person's own assistant for that person. macOS and iOS have no such button; the server rule (`DELETE /v1/channels/:id/members/:userId`) is the same everywhere (gap to close).
- **The Calendar booking page is set up on web only (2026-11-12, docs/specs/guest-scheduler.md).** Guests book on a public web page, and bookings are ordinary events on every client; turning the page on and editing its settings is in the web Calendar app only, and "Copy booking link" is in the web suite bar's account menu only. macOS and iOS have no Calendar settings screen (gap to close with Calendar there).
- **The assistant as a Chat member is named and configured on web only (2026-11-11, docs/specs/agents.md §1.1).** Every client lists a person's assistant and its messages (it is a member with `isAgent`), and the server enforces who may DM it; naming it, its mail allowlist and the "Assistant · of Ann" kind are web-only (Docs' panel prompt, Organization settings → Your assistant). macOS and iOS show it as an ordinary agent and do not read `kind` (gap to close).
- **The assistant panel's agent picker and the assistant's definition are web-only (2026-11-11, docs/specs/agents.md §6).** Docs', Mail's and Calendar's web panels pick the agent and Docs' Settings names the assistant and sets its instructions; macOS and iOS have no assistant panel (gap to close when they gain one).
- **The Event log is in the Admin app, web-only (2026-11-11, docs/specs/workspace-admin.md §3.6).** macOS and iOS have no admin surface by ruling; the log is readable there only through the API. Deliberate, like the other admin sections.
- **A DM with a shared agent says it is not private on web only (2026-11-11, docs/specs/agents.md §1).** Chat's web header shows "Not private: anyone in <org> can ask <agent>" under a DM with an agent; macOS and iOS show the DM as before (gap to close). The Share dialog's warning and the consent page are web-only surfaces already.
- **Home (`/home`) is web-only (2026-11-11, docs/specs/home.md).** The suite bar's Home tab opens it in the browser and the desktop shell; macOS and iOS have no Home screen (gap to close once the web version settles).
- **Start-up reads are trimmed on web only (2026-11-10, tab switching).** Web's Chat shares an identical GET that is under way, and Mail, Calendar and Docs read their data once at the start; macOS and iOS were not measured and are unchanged (gap to close after the web numbers are in).
- **`email_members` is at `/mcp` and the hosted assistant only (2026-11-10).** The bridge door does not offer it (bridge agents send from their own mailbox with `send_mail`), and the MCP Docs desktop app and the AWS-hosted plugin have no Contacts. Deliberate, while Contacts lives on the Worker.
- **The assistant's web tools are web-only, in Chromium browsers with the prototype extension (2026-11-10).** The Workspace, Mail and Calendar panels pass `browser_*` calls to `packages/browser-extension`; macOS, iOS and the desktop shell have no extension and are never offered the tools (the desktop shell could use Electron's own debugger later). Gap to close. The extension is packaged for the Chrome Web Store (unlisted) on 2026-11-11.
- **Organization settings are the Admin app, web-only (2026-11-09, docs/specs/workspace-admin.md).** `/admin` is reached from every web app's suite bar; macOS and iOS have no admin surface (web-only by ruling) and keep their member list. Deliberate, like Manage users before it.
- **Account kinds are managed on web only (2026-11-09, guest accounts).** Web's Manage users has the Kind column, "Make every member a guest" and the new-members policy; macOS and iOS have no admin panel (web-only by ruling) and simply show no address for a guest. Deliberate, like the rest of Manage users.
- **FreeFlow Contacts (`/contacts`) is web-only (2026-11-07, platform phase 6.5).** The suite bar's Contacts tab opens it in the browser (and the desktop shell); macOS and iOS have no Contacts tab or page. Gap to close, as Mail's and Calendar's.
- **Reference chips and intents are web-only (2026-11-07, platform phase 6.4).** Web draws FreeFlow addresses in messages as chips resolved through `/v1/references` and handles `?open=artifact|channel|message:` and `?share=`; macOS and iOS show those addresses as plain links and do not resolve them. Gap to close.
- **The Domains tab is web-only (2026-11-07, platform phase 5.1).** Web's Manage users has Domains (add, verify, records, primary, remove); macOS and iOS have no domain management and show addresses as they come. Gap to close.
- **Artifact grants are web and API only (2026-11-06, platform phase 3.4).** Web has the artifact Share dialog (phase 6.4) and draws the share notice's address as a chip; macOS and iOS show an artifact shared with the reader if opened by id, have no share UI, and render the notice's address as plain text. Gap to close.
- **The Automations page is web-only (2026-11-06, platform phase 2.5).** Web lists a member's event-bus subscriptions and their wake jobs and creates wake, post and scheduled automations; macOS and iOS have no Automations page. Gap to close.
- **Only web sends `since` on reconnect (2026-11-06, platform phase 2.3).** Web replays the event log's backlog after a drop; macOS and iOS still reconnect without a cursor and rely on their REST refetch. Gap to close.
- **Account addresses and organization policies are shown on web only (2026-11-06, platform phase 1.3).** Web shows members' addresses (with Copy email address on an agent's card since phase 5.4) and the Organization section of Manage users (policies, Transfer ownership); macOS and iOS ignore the new fields. Gap to close.
- **The FreeFlow suite bar and the blue accent are web-only for now (2026-11-02, FreeFlow suite §2.5).** Web replaced the workspace rail and the sidebar's status footer with the bar, and re-pointed the violet to the suite's blue and navy; macOS, iOS and the desktop shell keep the rail and the violet until phase 6 brings the suite to them. Gap to close.
- **The Calendar tools are on the hosted suite only (2026-11-05, Calendar MCP).** `/mcp` on app.freeflow.im and the Worker's Docs assistant have them; the MCP Docs desktop app and the AWS-hosted plugin have no Calendar. Deliberate, while Calendar lives on the Worker.
- **FreeFlow Calendar (`/calendar`) is web-only for now (2026-11-04, FreeFlow suite).** The suite bar's Calendar tab opens it in the browser (and so in the desktop shell); macOS and iOS have no Calendar yet. Gap to close with the suite's phase 6, as Mail's.
- **FreeFlow Mail (`/mail`) is web-only for now (2026-11-03, FreeFlow suite).** The suite bar's Mail tab opens it in the browser (and so in the desktop shell); macOS and iOS have no Mail yet. Gap to close with the suite's phase 6.
- **The Docs assistant's mail tools are on the hosted Workspace only (2026-11-03, Mail MCP).** The Worker's copy of the assistant can search and read the user's mail and write drafts; the MCP Docs desktop app and the AWS-hosted plugin have no Mail. Deliberate, while Mail lives on the Worker.
- **The Assistant panel is in Mail on web only, and Chat's Assistant button still opens Docs (2026-11-04).** Mail opens the assistant beside the mail; Chat (web) still sends the button to `/workspace?assistant`, and macOS/iOS have no Mail. Gap to close.
- **The Slack provider is removed on every client (2026-11-01, FreeFlow suite §2.0).** Web ships on merge; macOS and iOS carry it until their next release, which closes this line.
- **Slack connections are removed from web (2026-11-01, FreeFlow suite §2.0); macOS and iOS still carry the Slack provider until their own removal PRs land.** Gap to close, not a divergence to keep.
- Multi-server huddles (#541): web leaves the room when switching server; native keeps it running with a return control. Both limit the client to one joined room.
- Web composer dictation (#594) is browser-web only, by design: it wraps the browser's SpeechRecognition API, while macOS and iOS already get system dictation in their text fields (Fn-Fn / keyboard mic). **The desktop (Electron) app hides the mic button**: Electron's Chromium exposes the API but has no speech service behind it, and macOS/Windows system dictation works in its text fields anyway. Native in-app dictation would need separate Speech framework work, and no ticket asks for it.
- Background sync across connected servers (#542) is web + macOS, by design: iOS keeps its foreground/background lifecycle and push when suspended, and the spec promises no continuously running background sockets there. That is why the iOS aggregate badge is a client-side sum reconciled on foreground, with no exact icon badge while suspended.
- The web app's `?register` link (opens the Register form) is web-only, by design: it is the entry point for the Sign up buttons on flow.freeflow.im, and the native apps are never opened from a web link that way.

### Gaps to close
- **Spreadsheet previews are web + desktop only.** A message with an xlsx,
  ods or csv attachment shows a grid and opens a full reader with sheet tabs
  on web (and so in the Electron shell); macOS and iOS show the plain file
  chip. Closing it needs a native parser (CoreXLSX or similar) and a grid
  view; no ticket asks for it yet.
- **The desktop (Electron) client signs in, chats and notifies; no installer
  yet** (`docs/specs/desktop-electron.md` M1–M3). It runs from source on
  macOS, Windows and Linux with OS banners, an app badge summed across
  connections, and a tray on Windows/Linux. Still open (M4–M5): screen-share
  picker, downloads to the Downloads folder (a save dialog today), mini-app
  windows, multi-window, installers and the updater. Two banner gaps against
  macOS: **banners come from the foreground connection only** (the web client
  raises none for background servers; macOS banners every connection), and
  **Windows shows a dot, not a number**, on the taskbar (no numeric badge API).
  The macOS parity items it closes: registration and password reset in-app,
  Google through the system browser, credentials in the OS store, and the
  channel name as a banner subtitle (#460).
- **One workspace list across connections is not on iOS.** Web and macOS list
  every connection's workspaces (other servers) on the rail, in
  the sidebar menu and in the chooser; the iOS drawer still shows only the
  foreground connection's.
- **The channel Docs list is searchable and collapsible on web only** (#574).
  macOS and iOS list a channel's artifacts as a plain run of rows with no
  group header, filter or fold. Web now matches that for one to three docs
  and shows the header from four up. Closing it is the same `DocsGroup` shape
  in each native sidebar; no ticket asks for it yet.
- **The aggregate switcher badge has no bridge equivalent** (#542). The agent
  bridge speaks to one backend per process, so "how much is waiting on your
  other servers" has no meaning there yet. Closing it needs a bridge-side
  connection registry, which no ticket asks for.
- **A mid-session 401 signs you out on macOS + iOS, but not on web** (#540, which
  built the mechanism on all three). Both native clients tear the session down
  and drop to the sign-in screen; web now records the connection as
  `unauthorized` in the registry but leaves the UI signed in, reading from its
  caches until the next failure surfaces in a component. The auth-generation
  guard that makes a *stale* 401 harmless is in all three. Closing it is a
  handler in `packages/web/src/App.tsx` that runs the existing `signOut`
  teardown — deliberately out of scope here, because #540's own acceptance
  criteria required no behaviour change on upgrade.
- **The lightened mention highlight is macOS + iOS only** (#531, which scoped
  web out). Both native clients now draw an in-message mention as accent text
  on a 10% accent wash (20% for a mention of you); `packages/web`'s
  `renderBody` still paints `bg-accent/15 font-semibold` and a solid
  `bg-accent` block for the strong case. Closing it is two class strings in
  `packages/web/src/lib/format.tsx`.
- **Sending a message never re-pins the scroll on web** (#494, which scoped
  itself to the native clients). Both native clients follow *my own* send back
  to the end however far up I was reading; web's `MessageList` pins on
  proximity to the bottom only, so a back-scrolled sender — in a channel or in
  the thread panel over the same component — watches their own message land off
  screen. Closing it is one own-message check where `pinnedRef` is set.
- **In-channel search has a different shape on each client, and one real gap**
  (#518 built the find bar on web + macOS, #570 the iOS half). All three share
  the matching model (`ChatSearch` in Swift, `chatSearch.ts` on web), so a hit
  means the same thing everywhere. What differs is deliberate: web and macOS
  step a ⌘F cursor through highlights in place, iOS lists matching messages and
  taps through to one — a phone has no ⌘G and no room for a counter. The gap is
  scope: the desktop bars search only the *loaded* transcript, while iOS
  searches the channel's whole cached history and can page in more. Closing it
  means pointing the desktop bars at the same cached-history query.
- **Ongoing agent calls are iOS-only.** One-to-one agent DMs on iPhone can
  listen, send each pause as a normal message, speak the answer and minimize
  into a persistent call bar. Web and macOS keep text agent conversations.
- **Screen-share audio is Chromium-web only** (#435). The web client asks for
  it (`getDisplayMedia({ audio: true })`) and Chromium supplies tab audio;
  Firefox/Safari ignore the flag and share silently, which is the intended
  degradation. **macOS and iOS share silently too** — LiveKit's Swift
  `setScreenShare` publishes video only, and macOS system-audio capture needs a
  separate ScreenCaptureKit audio stream. Closing the macOS half is that
  stream published as a second track; iOS cannot close it without a Broadcast
  Upload Extension.
- **iOS can view any screen share but only publishes Flow's own content**
  (#435, deliberate for this PR). Full-screen capture on iOS requires a
  Broadcast Upload Extension — a separate target, its own entitlement and an
  App Group — which the issue explicitly deferred. Web and macOS publish
  whatever the picker chose.
- **The ring is in-app only, on every client** (#436, Track A). It reaches a
  live socket, so a closed tab or a backgrounded iPhone is treated as
  unavailable and the call is missed instantly. Closing this is Track B
  (APNs/PushKit/CallKit, Web Push/VAPID) — a separate feature, not a client
  gap: no client can close it alone.
- Push notifications name their conversation on the phone only (#460). The
  APNs alert carries a `subtitle` row (`#channel`, or the members for a DM),
  but the **macOS** banner is built locally in `Banners.swift` from the WS
  event and still sets title + body only — closing the gap is one
  `content.subtitle` there off the channel it already has in hand. **Web**
  cannot close it: the browser Notification API has no third row, so its
  equivalent would be folding the channel into the title.
- **Apps section in the left nav** (#394) landed on web and macOS only; iOS was
  explicitly out of scope for the issue. The server query
  (`GET /v1/workspaces/:id/app-artifacts`) is client-agnostic and complete, so
  closing the gap is an iOS sidebar section over it plus the join-then-open tap
  — the same shape as `AppsSection` on macOS.
- Built-in **help docs** (#383) ship on web and macOS (#384); **iOS has no help
  viewer**. The content and the API are client-agnostic (`docs/help/*.md` behind
  `GET /v1/help/topics` and `/v1/help/pages/:slug`), so closing the gap is one
  more viewer — the macOS one is ~200 lines over `MarkdownBlocks`, which iOS
  already compiles. Web also hides help below the `md` breakpoint, so a
  phone-width browser window has no way in.
- Mini apps in a **frame** don't work in Safari, on any client. The #371 spike
  measured it: WebKit neither stores the guard's `SameSite=None` cookie in a
  frame nor sends one already established first-party, and the guard's 302 to
  the clean url drops the token — so re-minting per load can't help either. Web
  routes Safari to a new tab, which works. Closing the gap needs a guard-side
  change (bridge): keep the session in a url the guard controls, or have the 401
  page call `requestStorageAccess()`.
  **The native clients are not affected** — #372 (macOS panel `WKWebView`) and
  #373 (iOS in-app `WKWebView` and mobile Safari) each re-ran the spike and both
  pass: the app loads as a *top-level* document, so the guard's cookie is
  first-party and ITP has nothing to block (document, subresource and XHR all
  authenticated). The limitation is iframe-specific, not WebKit-wide.
- **Chat polish** (#387) landed on web and macOS only; iOS was out of scope for
  the issue. The white chat background is an `MC.chat` token macOS uses and iOS
  does not, and the message-body rhythm (1.5 line-height, block/list spacing,
  `list-disc`-sized bullets) plus the inline-code chip live in the macOS
  `MessageListView` and behind `MentionRendering.attributed(codeChips:)`, which
  defaults off. Closing the gap is adopting both in the iOS message list.
- **Invite to workspace** on the profile popup (#358) landed on web and macOS
  only; iOS was explicitly out of scope for the batch. The server side (#357
  agents, #359 people) is client-agnostic and complete, so closing this is a
  `MemberProfileSheet` equivalent plus Accept/Decline cards on the iOS
  workspace switcher — the same two views the other clients grew. Until then an
  iOS-only user can be invited but cannot accept in the app.
- The channel Files list (#347/#348) shows a video's first frame on web only.
  The browser can paint one from the presigned stream URL for free; macOS and
  iOS render a play badge on a tinted block instead, because AVFoundation would
  have to decode a frame to produce the same thing. The duration badge itself
  is on all three. Closing this means either a server-side video thumbnail
  (needs a decoder the server doesn't have) or a one-frame AVAssetImageGenerator
  pass on the native clients.
- Jump-to-message does not land in a transcript deep enough to need paging
  (#332): with the target more than one 100-row window back, `ChannelScreen`
  widens the window and the centring scroll still leaves the row off screen.
  Shallower jumps, and jumps inside a thread, land on every client. macOS pages
  differently (no window) and is unaffected; web is unaffected.
- Clearing a channel's Activity unreads on open without waiting for the server
  (#227) landed on macOS and iOS only. Web still leaves the badge up until the
  `notification.read` round trip returns; the fix is an optimistic cache write
  in `useMarkRead`/`ChannelView`, and web's `markRead` is gated behind the
  message query in the same way the native one was.
- "Share to Flow" from the system share sheet is iOS-only (#214, extended to
  videos and documents in #219). macOS supports
  share extensions too and the extension's logic is platform-agnostic
  (`APIClient` + `ImagePrep` + a channel picker), so this is a target and an
  entitlement rather than new work. Web has no OS share sheet to hook.
- Auto-linked channel topics (#194) land on web and macOS only. iOS now shows
  the topic in its header (#202) but as plain text — the link logic lives in
  the shared `Support/MentionRendering.swift`, which the iOS target already
  compiles, so this is a small port rather than new work.
- A transcript with no history cached yet renders as bare background on web and
  macOS while the first page is in flight (#191) — on a slow link that reads as
  a lost conversation. iOS now shows a loading state instead; the shared
  `AppState.loadingHistory` the engine publishes is client-agnostic, so both are
  a pure client port.
- Custom emoji (#175) are web-only: macOS and iOS render a custom reaction as
  the literal text `:shortcode:` rather than the image. The reaction itself is
  correct everywhere (count, who reacted, notifications) — only the glyph is
  missing. Each client needs to fetch `GET /v1/workspaces/:id/emoji` and swap in
  the image. Custom emoji inline in *message text* are web-only as well.
- Emoji inside message text draw at 1.4x the text size on web only (Slack's
  look); macOS and iOS still draw them at text size.
- Scroll-position memory exists on no client: leaving a channel mid-history and
  coming straight back always re-opens at the newest message. Tried on iOS
  (#159) and removed — tracking the on-screen row needs per-row geometry, which
  makes every layout pass touch every row and freezes the app on a channel
  switch. Needs a `UIViewRepresentable` over `UICollectionView` (or the web
  equivalent) to do safely.
- Reopening the last-viewed channel on launch is iOS-only (#242). The storage
  and the validation live in the shared `WindowState`, so macOS is one call to
  `restorableLastChannel` away — it deliberately still opens on the workspace
  it remembers and nothing more. Web has no launch-restore either.
- The two native clients decide "follow the newest message?" differently since
  #159: iOS keys off a deliberate 200pt finger-drag, macOS classifies content
  growth vs user scroll (`classify` in its `MessageListView`). Same intent,
  different mechanism — worth converging on one if either misbehaves again.
- iOS: no text zoom (#105). macOS scales every font from a `\.textZoom`
  environment value driven by ⌘+/⌘−/⌘0. iOS wants Dynamic Type instead — a
  system-wide setting with no keyboard shortcut — so it's a different mechanism,
  not a port. The shared `Support/` layer already carries the scale.
- Sign in with Apple is iOS-only (#124): web + macOS still offer only
  Google/password. `/v1/auth/apple` is client-agnostic; macOS can use the same
  native ASAuthorization flow, web needs Apple's JS flow (Services ID +
  redirect setup — more than a pure port).
- iOS: optimistic-send failures aren't recoverable — web + macOS keep a failed
  message in the stream with a Retry/Discard affordance (retry re-POSTs with the
  original `clientMsgId`); iOS still needs the `failed` flag on its message row,
  the un-bump/re-bump rollup handling, and the retry UI. Server is already
  idempotent on `(channelId, clientMsgId)`, so it's a client-only port.
- iOS: a thread-reply *Activity-feed* row lands in the originating channel but
  does not open the thread or scroll to the reply (web + macOS open the thread
  and flash the reply). Only the feed row is left: #332 gave `ThreadScreen` its
  jump target and #476 wired `WindowState.openNotification`'s thread half all
  the way through from a push tap, so closing this is the Activity row passing
  the reply's `threadRootId` the way `PushDelegate` now does — it deliberately
  targets only top-level messages today.
- Phase 11 unfurls: the §10 settings UI (per-user "don't unfurl my links",
  per-workspace switch/allowlist) is missing on *every* client — API-only.
- iOS artifacts, what's still missing after #157 (2026-07-30). Viewing is done —
  header Docs button, count badge, dropdown, full-screen viewer, co-browsing
  mini-browser, and auto-open of agent-created ones. What's left:
  - **No pin-as-artifact.** Web + macOS can pin a message's file; iOS can't.
    Needs a message long-press action and a naming flow. Pure client port —
    `createArtifact` is already in the shared `SyncEngine`.
  - Deliberate: the badge counts **all** artifacts in the channel, not unseen
    ones — no client tracks per-user last-seen for artifacts and the server
    doesn't model it, so an unseen count on iOS alone would disagree with macOS
    about the same channel.
- macOS co-browse re-points a link artifact just by opening it: `WKWebView`
  canonicalizes `https://host` to `https://host/` on commit, and
  `CoBrowserWebView` compares literally, so the didCommit handler reads its own
  programmatic load as a user navigation and PATCHes. Every viewer's page
  changes (cosmetically) because someone looked. iOS compares scheme/host/port/
  path/query/fragment instead (#157); macOS wants the same fix — web is
  unaffected (the iframe can't see cross-origin navigation at all).
- Link-artifact mini-browser: the web client renders link artifacts in a sandboxed
  `<iframe>`, which has two browser limits the native macOS `WKWebView` doesn't:
  (1) sites sending `X-Frame-Options`/CSP `frame-ancestors` can't be embedded
  (web shows a best-effort "Open in new tab" fallback; macOS has no such block),
  and (2) the URL bar can't follow cross-origin in-page navigation (same-origin
  policy), so on web only URL-bar edits broadcast to co-browsers — in-page link
  clicks broadcast on macOS (navigation delegate) but not web. Typing a URL
  syncs everyone on both. Inherent to iframes; revisit only if we add a
  server-side page proxy.
- macOS/iOS: video playback downloads the whole file before playing (streamed
  to disk, not RAM); web streams in place via the presigned URL. Matters at
  the new 500 MB scale — native fix is AVPlayer on the `/v1/files/:id/url`
  presigned URL.
- iOS: no mention-of-non-member CTA after @mentioning someone outside the
  channel (web + macOS offer "Add to channel" — matters most for agents, which
  never see mentions in channels they haven't joined). iOS has its own composer
  (not the shared macOS one), so the CTA needs porting there.
- Web composer: browser-native undo degrades after programmatic splices
  (autocomplete/suggestion inserts) — contenteditable limitation; macOS undo is clean.
- macOS: pasting a non-image file URL inserts its path as text; web handles
  arbitrary files via drop/picker. (Drag-drop attach works on both.)
- Web: one session token per browser origin — two accounts in two tabs collide
  (macOS profiles handle multi-account). Candidate phase-3-adjacent fix.
- macOS: workspace-chooser tiles ignore AX activation (real click required) — a11y gap.
- No syntax highlighting in code blocks (both clients; never scoped).
- macOS has no in-app registration, password-reset, or passwordless sign-in
  link against real servers — by design it links to the web (email-first flow +
  app-link handoff); the dev-only autoVerify register remains for the local dev
  server. iOS diverged 2026-08-12 (App Review Guideline 4 rejection): it now
  registers in-app (email-first Register tab) and runs Google sign-in in an
  in-app web-auth sheet instead of Safari. Deliberate for macOS — it ships
  outside the App Store, and the browser handoff is normal there. iOS still
  has no in-app password reset (the emailed flows land on the web, which is
  fine — App Review only flagged browser-based sign-in/registration).
- iOS: no inline video preview/playback card — video attachments render as a
  name+size chip that opens in QuickLook (which does play them); web/macOS
  render inline players with an expand affordance.
- iOS: no member-profile popup at all — tapping another user's avatar does
  nothing (web + macOS open a profile card; macOS also shows an agent's
  "Sponsored by" row). Needs a new `MemberProfileSheet` on iOS plus avatar taps
  wired through `MessageListView`. `UserDTO.sponsorId` (shared) already carries
  the data.
- iOS: the new channel drawer (2026-07-23) omits several sidebar affordances the
  web + macOS sidebars carry — the workspace color picker and the Manage Users
  workspace-menu item (Manage Apps went with the Slack-compatible API,
  2026-11-01). Channel context actions
  (mute/leave/archive) are also not yet wired on iOS. The drawer's structure
  makes these straightforward ports; none are backed on-device yet. (The "new
  DM" composer was closed 2026-08-16, #257 — sidebar "+" and a profile-card
  Message button. "Invite People" was closed 2026-08-18, #283 — which also
  brought #85's join-link management to iOS. "Invite to channel" was closed
  2026-08-21 — ⋯ menu item + drawer long-press. Virtual agent rows were closed
  2026-08-25, #361 — the Agents section carries them on all three clients.)
- macOS + iOS: message editing still uses an inline/dedicated edit field — web
  moved editing into the prompt editor (↑ and ✏️ load the body into the composer,
  Enter saves, Esc restores the draft; 2026-07-23 ui_nits). Both clients already
  have the PATCH plumbing; only the composer-reuse UX needs porting.
- macOS + iOS: the self-DM row still shows an unread badge — web fixed this
  2026-07-23 (ui_nits). Client-only sidebar tweak. (DM alphabetical sorting was
  closed on both clients 2026-07-24.)
- iOS: no **Invite your Agent** CTA (phase 15) — web and macOS have a sidebar
  button + dialog that mints a one-time invite code (`npx flow-agent-bridge
  <code>`) above the profile footer. iOS can't yet generate a code, so onboarding
  an agent from a phone still means grabbing the code from another client.
  Closes when iOS ports the `POST /v1/workspaces/:id/agent-invites` call + the
  display sheet. No approval surface is needed any more (redemption is
  immediate). (macOS ported 2026-07-26.)

- macOS: no passwordless "Email me a sign-in link" button — web + iOS have it
  (iOS added 2026-07-24). The shared `SyncEngine.sendSigninLink` is already there,
  so it's a UI-only add on the macOS `AuthView`.
- iOS: the emailed sign-in link opens the **web** (`app.flowtoo.org/?signin=…`),
  not the native app — tapping it signs in on web, then the flow://signin handoff
  can bring you into the app. A one-tap native flow needs **Universal Links**:
  an `apple-app-site-association` served by the server (scoped to a distinct
  sign-in path), an Associated Domains entitlement (`applinks:app.flowtoo.org`)
  with the capability enabled on the App ID, and in-app consumption via
  `POST /v1/auth/signin-link/consume`.

- iOS: the channel header avatar stack is still decorative — web and macOS make
  it open a member list (names, presence, status, tap-through to the profile
  card) as of 2026-07-25 (#70). iOS's header is a different construction with no
  stack to hang it on, so it needs a members affordance chosen for the phone
  (a header button or a row in the channel sheet) plus the
  `GET /v1/channels/:id/members` fetch both other clients now use.

- iOS: auto-scroll has the follow latch fixed on macOS 2026-07-28 — its
  jump-pill at-bottom check unpins on content growth, so a tall arriving
  message can silently stop the follow. Needs the same pinned-follow port
  (web and macOS now share the model; iOS's `MessageListView` is a separate
  copy with a settle-scroll timer to reconcile).
- iOS: no inline video player at all — video attachments render as a file chip,
  so the #96 aspect-ratio fix (macOS 2026-07-28) has nothing to land on there.
  Web was already correct: its `<video>` carries only max-width/max-height and
  CSS replaced-element sizing keeps the intrinsic ratio. Closes when iOS gets an
  inline player (AVKit, same sizing rule as macOS).
- iOS: no channel activity spinner (#137) — web and macOS spin a channel's
  sidebar row while an agent works there. Server API and the `channel.indicator`
  event are client-agnostic and `ChannelDTO.indicator` carries the initial
  state, so this is a pure client port. The slot itself now exists on iOS: the
  channel emoji (#396) draws there since #438, so closing this one also means
  porting macOS's precedence rule — spinner while it is up, emoji back when it
  clears, never both.

- **APNs push notifications are iOS-only** (#249). The phone now registers a
  device token, banners what it should, badges the icon and routes a tap; macOS
  still posts local banners only while it is running, and web has none at all.
  The server halves (registry, outbox, payload builder and — since #250 — the
  real APNs driver) are client-agnostic, so macOS closes this with signing +
  provisioning it doesn't have today (`PUSH_APNS.md` open question 4) and web
  would need a Web Push seam that does not exist yet.
  Two rules learned the hard way on iOS (#458) travel with this gap when macOS
  closes it: a `UNUserNotificationCenterDelegate` completion handler must be
  called *on the main thread* (the `async` bridge does not), and a tapped push
  may only be routed once the app is signed in — bootstrap passes through
  `.signedOut`, which clears the window's selection.
- **Deep-linking a notification tap into a thread is iOS-only** (#476). Tapping
  an APNs alert for a thread reply opens the thread scrolled to the reply;
  macOS and web have no equivalent because neither receives a push at all yet
  (the gap above), so this closes with their push support rather than
  separately — both already open a thread from an *Activity* row.

### Deliberate divergences (ruled)
- **Inline chat find (cmd-F) is web + macOS only** (#518, as specified). Both
  clients open a find bar over the loaded transcript; iOS was scoped out because
  there is no hardware find shortcut to hang it on. Nothing about the search is
  desktop-specific — `Support/ChatSearch.swift` already compiles into the iOS
  target — so closing it later is a bar and a way to summon it, not a new
  engine.
- **Side-panel keep-alive is web + macOS only** (#513). Both keep a link
  artifact's frame mounted while another tab shows; iOS has nothing to keep —
  its artifact viewer is a full-screen sheet, so dismissing it *is* closing the
  artifact and there is no other tab to toggle to. Not a gap to close.
- **Community email is web-only** (#481, #484, #486, #492, as specified).
  Composing a broadcast is an admin desk job — a markdown editor with a preview
  pane, a "Send test to me" button on the confirm step, and now image paste —
  and the issues scoped it to web deliberately. Nothing about it is client-specific: the endpoints
  (`POST /v1/workspaces/:id/email` and its `…/email/preview` and `…/email/test`
  siblings) are plain REST, render server-side and would work unchanged from a
  native composer, so this is a scope decision rather than a platform limit.
  #492's image upload is the same shape — `POST …/email/images` adopts an
  ordinary uploaded file, which every client already knows how to produce.
  Not a gap to close unless someone asks to compose one from a phone.
- The **hardened-runtime device entitlements** (#469) are a macOS packaging
  concern with no counterpart elsewhere: only the macOS release signs with
  `--options runtime`, so only it can be refused the mic and camera before TCC
  is consulted. iOS grants capture through its usage strings and the App Store
  signature; web goes through the browser's own permission model. The *client*
  half of the same fix — `DeviceAccess.request(_:)`, which stops a refusal the
  user never saw being reported as one they chose — is in shared code and so
  lands on macOS and iOS together. Not a gap to close.
- **"Keep banners on screen"** (`persistentBanners`) is a web-only toggle, and
  stays that way after macOS gained its prefs pane (#464) and iOS gained its
  screen (#251). The browser Notification API takes `requireInteraction`; on
  macOS and iOS, banner-vs-alert is the user's own OS setting and no app can
  override it, so a toggle there would be a lie. The key still round-trips
  untouched through both native clients, so a web user's choice survives a flip
  made on a phone. Not a gap to close.
- The **frame-one channel switch** fix (#447) is macOS-only, and the other two
  clients need nothing: web mounts `<ChannelView key={channelId}>` per channel
  over React Query's synchronous cache, and iOS pushes `ChannelScreen`
  `.id(channelId)`, so neither can render the channel it just left. macOS keeps
  one view across channels on purpose — remounting it would reset
  `MessageListView`, whose scroll-memory restore fires on the transcript
  changing — so it re-keys the reads instead. Not a gap to close.
- The **Directory's search field** is a plain text field on all three clients
  (#432), rather than iOS's system `.searchable`. On iOS 26 the system field
  only takes the navigation bar when the view also declares a toolbar item, and
  otherwise drops to a floating bar at the bottom of the screen, over the last
  card — three attempts to hold it in place (the `.navigationBarDrawer`
  placement hint, modifier reordering, a safe-area inset) each moved it back.
  Drawing the field explicitly gives all three clients the same search row and
  the same pinned live count. Not a gap: nothing is missing on any client.
- The **"Post to" picker in the schedule dialog** scrolls its preselected
  destination into view on macOS and states it in one `.navigationLink` row on
  iOS (#424); web leaves its list parked at the top. Opening the dialog from
  the composer preselects the current conversation, which in a busy workspace
  is far down the list — so on web the prefill is invisible and reads as "it
  didn't prefill anything". The native fixes are an improvement web should
  adopt, not a native quirk; small enough to fold into whatever next touches
  `ScheduleMessageModal.tsx`.
- The **workspace avatar in the sidebar header** was web-only and is now gone
  (#422): web drew it beside the workspace name as well as in the left rail,
  while macOS and iOS only ever drew it in the rail. Removing it aligns web
  with the native clients — nothing to port. Not a gap to close.
- The **workspace-colored channel banner** is iOS-only (#427). iOS replaced the
  system navigation bar with a floating header pill (#298) and now fills it with
  the workspace's `SidebarPalette` gradient; web and macOS draw their channel
  header as ink on the base surface, with no colored fill to follow the setting.
  Nothing to port. Not a gap to close.
- **Channel visit history** with back/forward buttons (#386) is web + macOS
  only. iOS was out of scope on purpose: the phone navigates a push/pop stack
  that already has its own back affordance, so a second, differently-scoped
  history in the header would compete with it rather than complete it. The
  model (`NavHistory`) is 60 lines and would port, but only alongside a
  decision about what "back" means on a stack — not a gap to close blindly.
- The **hover ⋯ menu on sidebar rows** (#399) ships on web and macOS and not on
  iOS, for the same reason as the topic tooltip below: a touch client has no
  hover to reveal it on. iOS reaches channel options from the channel screen
  instead (`ChannelOptionsSheet`), so nothing is out of reach; its sidebar
  long-press stays the one-item Invite menu it is today. Not a gap to close.
- The **channel topic tooltip** (#392) ships on web and macOS and not on iOS —
  the issue scoped it that way, because a touch client has no hover to hang it
  on. iOS already shows the topic under the channel name in the header, so
  nothing is hidden there; a phone equivalent would be a different affordance
  (tap-and-hold), not this one. Not a gap to close.
- Mini apps open **inline on macOS and iOS, in a new tab on web** (#380). The
  native clients load the app top-level in their co-browser web view, where the
  guard's cookie is first-party; web's artifact pane is a cross-site iframe,
  which WebKit blocks (see the frame gap above), so it keeps the #371 new-tab
  hand-off. Not a gap to close on web until that guard-side change lands.
- Co-browsing is suppressed for `isApp` artifacts on macOS and iOS (#380) and
  has no meaning on web, which never framed an app. An app is opened, not
  co-browsed: each viewer mints their own token into their own guard session, so
  broadcasting one member's navigation — or the guard's 302 on every open —
  would re-point the shared artifact for the whole channel. `MiniApp` holds the
  rule for both native clients and its tests compile into both.
- Clamping the side panel to the space available, and making image and video
  attachment cards fit the transcript column (#354), are both macOS-only. Web
  has the same fixed-width panel and the same card caps, but flexbox squeezes
  where SwiftUI's `HStack` and fixed `frame`s clip, and below the `md`
  breakpoint web's panel becomes a full-screen overlay instead — so neither
  defect exists there. iOS pushes Files and threads full-screen and has no split
  to break. If macOS ever wants web's behaviour at
  its narrowest widths, that is a follow-up, not a gap this leaves open.
- Workspace avatars (#336) are *managed* from web and macOS only; iOS displays
  the mark but offers no upload or remove, as the issue specified. iOS has no
  workspace-settings surface at all today — the sidebar colour isn't editable
  there either — so this inherits that gap rather than adding a new one.
- Scrolling the active channel into view on non-click navigation (#319) is web
  + macOS only. iOS has no persistent channel list — its `SidebarDrawer` is
  dismissed the moment you pick a channel, so there is no stale scroll position
  to correct. If the drawer ever becomes persistent, the fix is the same
  `ScrollViewReader` + nil anchor the macOS `SidebarView` now uses.
- The floating pill header (#298) is iOS-only, by operator ruling. It answers a
  phone problem — a full-screen conversation with no sidebar beside it to carry
  the workspace colour. macOS and web both show the channel list next to the
  transcript and already read as one surface.
- Within iOS, the pill is on the channel screen only. The thread screen keeps
  the system bar: hiding it costs the interactive edge-swipe pop, which
  `ThreadNavTests` catches. Gap to close if the gesture can be kept.
- Per-channel scroll-position memory (10-min TTL) is macOS-only, by operator
  ruling: a desktop sidebar switch should return you to your back-scroll spot,
  while a phone's full-screen channel change makes bottom-on-return the
  expected behavior, so iOS deliberately skips it. Web has no equivalent
  either; if it ever wants one, the model is `MessageScrollMemory` + the
  top-visible-row preference in the macOS `MessageListView`.
- The transcript's re-stick-on-shrink rule (#280) is iOS-only. macOS keeps
  `.defaultScrollAnchor(.bottom)` in its all-roles form, so the framework
  re-anchors on content size changes for free; iOS dropped the `.sizeChanges`
  role in #159 because that free behaviour yanked short back-pulls to the
  bottom, and `TranscriptFollow` is what replaces it. Web sets `scrollTop =
  scrollHeight` against real DOM heights and never estimates, so it cannot
  overshoot either. Not a gap.
- The hand cursor over hyperlinks (#81, widened to table cells and the channel
  topic in #276) is macOS-only: web gets it from the browser's own `cursor:
  pointer`, and iOS has no pointer. Not a gap.
- The version label shows the build number on iOS (`Version 2.0 (21)`) but not
  on macOS: every TestFlight build of a release shares one marketing version, so
  the number is what identifies which build a tester is running. macOS versions
  are unique per release and already carry a commit SHA.
- Multiple independent windows (⌘N, each with its own workspace/channel/thread
  selection) are macOS-only: the browser already gives web this via tabs, and
  the iPhone is a single-screen app. Inherent to the platforms, not a gap.
- Text zoom (#105) is not built into the web client: the browser's own ⌘+/⌘−
  already zooms it, and an in-app control would fight it. Not a gap.
- Google sign-in on macOS/iOS goes through the **browser handoff**, not a native
  SDK: the native button opens the system browser at `/?native=google`, which
  runs Google Identity Services, calls `POST /v1/auth/google`, mints a one-time
  app-link code and returns via `flow://signin?code=…`. Web runs GIS in-page.
  Same server endpoint, same session, no Google SDK or new OAuth client on
  native — and it reuses the handoff the "Open the desktop app" button has used
  since phase 3. A fully in-app flow (`ASWebAuthenticationSession` / Google
  Sign-In SDK posting the ID token directly) would need an iOS/macOS OAuth
  client id added to the accepted `aud` set; worth doing only if the browser
  round-trip proves unpopular.
  Both clients share the browser's session on purpose (the iOS sheet sets
  `prefersEphemeralWebBrowserSession = false`): #279 fixed the silent sign-in
  in the handoff page itself, so the shared cookies now only mean Google's
  account chooser opens already listing the device's accounts. Not a gap.
- Copy message text: explicit "Copy" item in the message menu on iOS + macOS
  (their custom Text rows aren't natively selectable); web omits it because
  browser text selection + Cmd/Ctrl-C already copies message text.
- Emoji picker: custom grid + search on web and iOS (reaction sheet); native
  character palette on macOS.
- iOS composer: plain text + @-mention autocomplete only — no live-styled
  fence/code composer (PM ruling per phase7.md recommendation, pending
  operator review). Markdown still renders fully; sugar expands at send time.
- Mention/emoji typeahead presentation: web + macOS float a vertical list over
  the transcript above the composer; iOS keeps its inline horizontal chip row
  (keyboard-driven reflow is native there, and its list never had the macOS
  scroll-blanking bug).
- iOS message actions: long-press context menu (no hover on touch).
- Link cursor (#81) and hover-menu tooltips (#110): macOS only. The browser
  gives web both for free, and touch has neither a cursor nor hover.
- Agent-skill download link on the logged-out home: web only — the native
  clients link out to the web for the whole signed-out/auth surface (see the
  in-app-registration divergence in Gaps), so the skill CTA lives there too.
- Agent management UI (agents roster, remove agent, pairing approval): web
  only (operator ruling 4, like Apps). All clients render the 🤖 badge.
- User admin panel (Manage Users — role changes + remove from workspace):
  web only, consistent with Apps/Agents management UIs. macOS shows neither the
  menu item nor the sidebar row. The server endpoints are platform-neutral, so
  a macOS UI can be added later. See History 2026-07-21.
- Local per-device (not synced) prefs: sidebar width, thread-panel width,
  image collapsed/expanded state (ruled).
- webm videos play inline on web only: AVFoundation has no VP8/VP9/webm
  support, so macOS shows the file chip (Download / open externally) for
  webm attachments (ruled — see decision_log 2026-07-20).
- A `.heic` uploaded from Chrome or Firefox still lands with no thumbnail and
  no dimensions, where macOS, iOS and Safari convert it to JPEG first (#243).
  Neither end can fix it: those browsers can't decode HEIC, and the server's
  prebuilt libvips reads the HEIF container but can't decode HEVC pixels.
- Responsive/mobile layout (drawer nav, viewport-capped media and modals):
  web only, and inherently so — the native clients lay themselves out per
  platform, and the iOS app is the native phone experience. Not a gap.

## History

Archived by phase — this file keeps only the Parity ledger. Work after
2026-08-06 has one file per change in `changelog/`.

| Archive | Span | Contents |
|---|---|---|
| `CHANGES_ARCHIVE_PHASE1-11.log` | through 2026-07-22 | phases 1-11, up to and including URL unfurling |
| `CHANGES_ARCHIVE_PHASE12-16.log` | 2026-07-22 → 2026-07-26 | phases 12-16: #Activity feed, artifacts, signed macOS distribution, agent invites, Sign in with Google |
| `CHANGES_ARCHIVE_PHASE17.log` | 2026-07-26 → 2026-08-06 | phase 17 (re-domain to freeflow.im) + join links, thread parking, sub-channels, agent interrupts, pins, custom emoji, per-PR CI |
| `changelog/` directory | 2026-08-06 → | one file per change, ongoing |

