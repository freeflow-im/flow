// The suite's apps, one manifest each (docs/specs/platform.md §6.1). The Worker's assembler (packages/edge/scripts/
// assemble.mjs), its pages (routes/pages.ts), the suite bar's tabs (@flow/suite-bar's suiteTabsFrom) and the MCP
// consent page's scope groups (directory/mcpOAuth.ts) read this list instead of each keeping its own.
import type { AppManifest } from './platform.js';

/** A preview (Mail's attachment overlay frames it) and a public link: kept out of search engines. */
const FRAMED = { 'x-frame-options': 'SAMEORIGIN', 'content-security-policy': "frame-ancestors 'self'", 'x-robots-tag': 'noindex' };
const PUBLIC = { 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex' };

export const APP_MANIFESTS: AppManifest[] = [
  {
    name: 'chat',
    path: '/chat',
    scope: 'organization',
    object: { className: 'Org', migrationTag: 'v1' },
    routes: 'org',
    kinds: [{ kind: 'channel', container: true, resolve: 'org' }, { kind: 'message', resolve: 'org' }, { kind: 'artifact', resolve: 'org' }, { kind: 'file', resolve: 'org' }],
    // Its tools, by name (their definitions: @flow/shared/tools, platform.md §5.4).
    tools: [
      'list_channels', 'list_members', 'read_messages', 'search_messages', 'read_chat_file', 'send_message', 'react', 'create_channel', 'invite_to_channel', 'leave_channel', 'upload_file', 'search_history',
      'list_users', 'join_channel', 'set_channel_indicator', 'set_channel_emoji', 'start_task', 'set_avatar', 'create_artifact', 'deliver_artifact', 'update_artifact', 'delete_artifact', 'list_artifacts', 'download_file',
    ],
    // /mcp's Chat tools (docs/specs/suite-mcp.md §4): an agent reads its channels, and posts as itself.
    scopes: [
      {
        id: 'chat',
        label: 'Chat: read, search and post',
        detail: 'The channels of the organization below that you are in, and its public channels, never your direct messages: read and search them, and post, react, make channels and add people, as the agent (marked as asked by you).',
        readOnly: { label: 'Chat: read and search', detail: 'The channels of the organization below that you are in, and its public channels, never your direct messages: read and search them.' },
        scopes: ['chat:read', 'chat:write'],
        checkedByDefault: true,
      },
    ],
    // A person's assistant asked in Chat (agents.md §1.1): the Worker runs the turn with Chat's page and its Chat tools.
    assistant: { pages: ['chat'] },
    tab: { label: 'Chat', shortcut: '2', badge: 'chat-unread' },
    // Calendar and Docs beside the conversation, as in Mail (docs/specs/side-panel.md): a Docs file dragged from the
    // panel into the message box goes in as its link.
    sidePanels: ['calendar', 'docs'],
    // Its files stay at the root, whatever its path: they are the suite's root files too (the tab icons, /privacy).
    client: { dist: 'packages/web/dist', basePath: '/' },
    // Its page is /chat (the root sends there: edge routes/pages.ts), and every other address (an invite link, a join
    // link, a sign-in link from an email) is its too: it routes in the browser. The catch-all is registered last.
    pages: [
      { path: '/chat', html: 'index.html' },
      { path: '/chat/*', html: 'index.html', passFiles: true },
      { path: '*', html: 'index.html', passFiles: true },
    ],
    events: [
      'chat.message.created',
      'chat.message.updated',
      'chat.message.deleted',
      'chat.message.purged',
      'chat.thread.reply',
      'chat.channel.created',
      'chat.channel.updated',
      'chat.channel.archived',
      'chat.member.joined',
      'chat.member.left',
      'chat.member.updated',
      'chat.reaction.added',
      'chat.reaction.removed',
      'chat.artifact.created',
      'chat.artifact.updated',
      'chat.artifact.deleted',
      'chat.notification.created',
      'chat.notification.read',
    ],
  },
  {
    name: 'docs',
    path: '/docs',
    scope: 'organization',
    object: { className: 'Docs', migrationTag: 'v2' },
    routes: 'docs',
    kinds: [{ kind: 'folder', container: true, resolve: 'app' }, { kind: 'sheet', resolve: 'app' }, { kind: 'file', resolve: 'app' }],
    // Its tools, by name (their definitions: @flow/shared/tools, platform.md §5.4).
    tools: [
      'list_files', 'search_content', 'search_files', 'get_profile', 'create_doc', 'create_deck', 'create_sheet', 'import_file', 'open_file', 'view_image', 'list_whiteboards', 'create_whiteboard', 'read_whiteboard', 'edit_whiteboard', 'create_folder', 'move_file', 'upload_file', 'upload_local_image', 'read_file',
      'edit_file', 'convert_pdf_to_markdown', 'export_pdf', 'transform_image', 'rename_file', 'delete_file', 'read_doc', 'get_doc_info', 'insert_content', 'replace_blocks', 'delete_blocks', 'replace_text',
      'format_text', 'format_blocks', 'insert_image', 'set_doc_style', 'set_page_setup', 'read_deck', 'add_slides', 'update_slide', 'edit_elements', 'delete_slides', 'move_slide', 'set_deck_theme',
      'get_sheet_overview', 'read_range', 'write_range', 'clear_range', 'format_range', 'insert_rows', 'delete_rows', 'insert_columns', 'delete_columns', 'move_columns', 'sort_range', 'set_cell_image',
      'set_cell_link', 'set_filter', 'set_filter_criteria', 'set_column_width', 'set_row_height', 'freeze', 'add_chart', 'edit_chart', 'delete_chart', 'add_tab', 'rename_tab', 'delete_tab', 'select_range',
      'open_sheet', 'open_deck', 'render_slide', 'export_deck', 'convert_pdf', 'edit_image', 'open_doc', 'request_app_change', 'request_research', 'list_sheets', 'read_other_sheet', 'list_decks',
      'find_files', 'read_stored_file',
      'list_docs', 'read_other_doc', 'list_folder', 'delete_folder', 'rename_folder', 'list_connections', 'fetch_connector_data', 'ingest_connector_data', 'web_search', 'image_search',
      // The agent's own memory (agents.md §6.1), registered with Docs' tools since the agent loop is Docs'.
      'memory',
    ],
    scopes: [
      {
        id: 'docs',
        label: 'Docs files',
        detail: 'Read, create, change, import, move and delete the documents, presentations, spreadsheets, PDFs and other files of the organization below: its Organization files and your own My files there.',
        readOnly: {
          label: 'Docs files (read only)',
          detail: 'See and read the documents, presentations, spreadsheets, PDFs and other files of the organization below: its Organization files and your own My files there.',
        },
        scopes: ['files:read', 'files:write'],
        checkedByDefault: true,
      },
    ],
    assistant: { pages: ['home', 'sheet', 'deck', 'whiteboard', 'doc', 'markdown', 'file'] },
    tab: { label: 'Docs', shortcut: '1', badge: 'none' },
    client: { dist: 'packages/docs/dist/client', basePath: '/docs/' },
    panel: { label: 'Docs', icon: 'docs', path: '/docs/panel' },
    pages: [
      { path: '/docs', html: 'docs.html', signIn: true },
      { path: '/docs/p/*', html: 'docs.html', headers: PUBLIC },
      { path: '/docs/preview/*', html: 'docs.html', headers: FRAMED },
      // One file's thumbnail, framed in Chat's card of a Docs link (client/thumb.html).
      { path: '/docs/thumb/*', html: 'docs-thumb.html', file: 'thumb.html', headers: FRAMED },
      { path: '/docs/*', html: 'docs.html', passFiles: true },
    ],
    events: ['docs.file.changed'],
  },
  {
    name: 'mail',
    path: '/mail',
    scope: 'account',
    object: { className: 'Mail', migrationTag: 'v4' },
    routes: 'mail',
    kinds: [{ kind: 'message' }],
    // Its tools, by name (their definitions: @flow/shared/tools, platform.md §5.4).
    tools: [
      'list_mail_accounts', 'list_mail_folders', 'search_mail', 'read_mail', 'save_mail_attachment_to_docs', 'mark_mail', 'move_mail', 'archive_mail', 'move_mail_to_tab', 'trash_mail', 'create_mail_draft',
      'send_mail', 'send_email', 'open_mail_message', 'draft_mail_reply', 'list_mail',
    ],
    scopes: [
      {
        id: 'mail',
        label: 'Mail: read, search, organise and draft',
        detail: 'Your own email accounts in FreeFlow Mail: search and read messages and attachments, mark, move, archive and move them to Trash, and write drafts for you to review. It cannot send them.',
        readOnly: { label: 'Mail: read and search', detail: 'Your own email accounts in FreeFlow Mail: search and read messages and attachments.' },
        scopes: ['mail:read', 'mail:write'],
        checkedByDefault: true,
      },
      {
        // Off unless the person ticks it: an agent drafts, and the person sends.
        id: 'send',
        label: 'Send email as you',
        detail: 'Send messages from your email accounts.',
        warning: 'It could send any email to anyone from your address, without asking you first. Only allow this for an agent you trust.',
        scopes: ['mail:send'],
        checkedByDefault: false,
      },
    ],
    assistant: { pages: ['mail'] },
    tab: { label: 'Mail', shortcut: '3', badge: 'mail-unread' },
    client: { dist: 'packages/mail/dist', basePath: '/mail/', optional: true },
    sidePanels: ['calendar', 'docs'],
    pages: [
      { path: '/mail', html: 'mail.html', signIn: true },
      { path: '/mail/*', html: 'mail.html', signIn: true, passFiles: true },
    ],
    events: ['mail.received', 'mail.sent'],
  },
  {
    name: 'calendar',
    path: '/calendar',
    scope: 'account',
    object: { className: 'Calendar', migrationTag: 'v5' },
    routes: 'calendar',
    kinds: [{ kind: 'calendar', container: true, resolve: 'app' }, { kind: 'event', resolve: 'app' }],
    // Its tools, by name (their definitions: @flow/shared/tools, platform.md §5.4).
    tools: [
      'list_calendars', 'get_booking_link', 'list_shared_calendars', 'list_events', 'get_event', 'find_free_time', 'create_event', 'update_event', 'delete_event', 'respond_to_event', 'share_calendar', 'unshare_calendar',
      'open_calendar_event', 'show_calendar_range', 'list_my_events',
    ],
    scopes: [
      {
        id: 'calendar',
        label: 'Calendar: see and change your events',
        detail: 'Your own calendars in FreeFlow Calendar: see your events and when you are free, create, move and delete events, invite people and answer invitations.',
        readOnly: { label: 'Calendar: see your events', detail: 'Your own calendars in FreeFlow Calendar: see your events and when you are free.' },
        scopes: ['calendar:read', 'calendar:write'],
        checkedByDefault: true,
      },
    ],
    assistant: { pages: ['calendar'] },
    tab: { label: 'Calendar', shortcut: '4', badge: 'none' },
    client: { dist: 'packages/calendar/dist', basePath: '/calendar/', optional: true },
    panel: { label: 'Calendar', icon: 'calendar', path: '/calendar/panel' },
    pages: [
      { path: '/calendar', html: 'calendar.html', signIn: true },
      // The guest scheduler's public page (docs/specs/guest-scheduler.md §4): its own small build, no sign-in, kept out of
      // search engines and referrers. Before /calendar/*, which asks a stranger to sign in.
      { path: '/calendar/book/*', html: 'calendar-book.html', file: 'book.html', headers: PUBLIC },
      { path: '/calendar/*', html: 'calendar.html', signIn: true, passFiles: true },
    ],
    events: ['calendar.event.added', 'calendar.event.updated', 'calendar.event.cancelled', 'calendar.invited', 'calendar.booked'],
  },
  {
    name: 'events',
    scope: 'organization',
    object: { className: 'Events', migrationTag: 'v6' },
    routes: 'events',
    kinds: [],
    // Its tools, by name (their definitions: @flow/shared/tools, platform.md §5.4).
    tools: [
      'list_subscriptions', 'create_subscription', 'read_events', 'ack_events', 'list_jobs', 'schedule_wake', 'list_wakes', 'cancel_wake', 'show_alert', 'speak', 'search_events',
    ],
    scopes: [
      {
        id: 'events',
        label: 'Events: read the subscriptions you make',
        detail: 'Subscribe to what happens in the organization below (messages, mail, calendar changes) and read those subscriptions: only what you can see yourself.',
        scopes: ['events:read'],
        checkedByDefault: true,
      },
    ],
    events: [],
  },
  {
    // Home: one page that brings the suite together (docs/specs/home.md). A sidebar of the apps, the person's channels and
    // the organization's agents, each opening that app's own page, and cards of what is new in each app. No object and no
    // routes: it reads the other apps' APIs. Its tab is first, with no ⌘ digit (0), so ⌘1–⌘4 stay Docs, Chat, Mail, Calendar.
    name: 'home',
    path: '/home',
    scope: 'organization',
    kinds: [],
    // The suite's one search at /mcp (docs/specs/suite-mcp.md §6), over the apps the token can also read.
    tools: ['search'],
    scopes: [
      {
        id: 'search',
        label: 'Search across your apps',
        detail: 'One search, at once, over everything on this page that the agent may read.',
        scopes: ['search:use'],
        checkedByDefault: true,
      },
    ],
    tab: { label: 'Home', shortcut: '0', badge: 'none' },
    client: { dist: 'packages/home/dist', basePath: '/home/', optional: true },
    pages: [
      { path: '/home', html: 'home.html', signIn: true },
      // FreeFlow Browser's side panel (docs/specs/browser-extension.md): framed only by the extension (its store and dev
      // builds' ids, as in packages/docs/client/src/agent/browserBridge.ts) and by the suite itself.
      {
        path: '/home/browser',
        html: 'home.html',
        signIn: true,
        headers: { 'content-security-policy': "frame-ancestors 'self' chrome-extension://dlfndpnhaonbojepfbiaonajkoonmmok chrome-extension://gnmcgiakoiplophhcoekeeaghfiipglo" },
      },
      { path: '/home/*', html: 'home.html', signIn: true, passFiles: true },
    ],
    events: [],
  },
  {
    // Meet (docs/specs/meetings.md): video meetings on Cloudflare RealtimeKit. No object and no routes file of its own:
    // a room is a row in the organization's object (org/services/meetings.ts), whose id is the room's link (/meet/<id>).
    name: 'meet',
    path: '/meet',
    scope: 'organization',
    kinds: [],
    // Its tools at /mcp (docs/specs/suite-mcp.md §5).
    tools: ['create_meeting', 'list_live_meetings', 'save_meeting_notes'],
    scopes: [
      {
        id: 'meet',
        label: 'Meet: make meeting rooms',
        detail: 'Make FreeFlow Meet rooms in the organization below, to put on events or send to people, see the meetings happening now, and save its notes of a meeting someone sent it to. It joins a meeting only when a person sends it.',
        readOnly: { label: 'Meet: see the meetings happening now', detail: 'The FreeFlow Meet meetings of the organization below that have people in them now.' },
        scopes: ['meet:read', 'meet:write'],
        checkedByDefault: true,
      },
    ],
    tab: { label: 'Meet', shortcut: '5', badge: 'none' },
    client: { dist: 'packages/meet/dist', basePath: '/meet/', optional: true },
    pages: [
      { path: '/meet', html: 'meet.html', signIn: true },
      // Meet's home with its slash: signed in only, and before the room pages, which match it too.
      { path: '/meet/', html: 'meet.html', signIn: true },
      // A meeting's link opens for anyone (phase 3): a member signs in to join, a guest types a name (ruling R2).
      { path: '/meet/*', html: 'meet.html', passFiles: true, headers: PUBLIC },
    ],
    // An agent sent to a meeting, and the meeting it was in ending (Meet phase 5, org/services/meetingAgents.ts): the
    // agent's own events, which its sponsor reads too. `meet.ended` is what the built-in "Meeting notes" automation wakes on.
    events: ['meet.agent.joined', 'meet.ended'],
  },
  {
    // The assistant (platform.md §5.5): one object per account holding its chats, settings and usage, which runs the model
    // loop with the registry's tools; the apps above give it page context and browser tools (their `assistant`).
    name: 'assistant',
    scope: 'account',
    object: { className: 'Assistant', migrationTag: 'v7' },
    routes: 'assistant',
    kinds: [],
    events: [],
  },
  {
    // Contacts (platform.md §11, phase 6.5): the fifth app, added by this manifest. One object per account: the person's own
    // contacts, which they may share with the organization (an `org` viewer grant on their list); the routes merge in the
    // organization's members and the people they wrote to from Mail. No tab of its own: Mail's folder list links to it
    // (packages/mail, Sidebar.tsx), as it is where contacts are used.
    name: 'contacts',
    path: '/contacts',
    scope: 'account',
    object: { className: 'Contacts', migrationTag: 'v8' },
    routes: 'contacts',
    kinds: [
      { kind: 'list', container: true, resolve: 'app', address: '/contacts/?list={id}', icon: '📇', label: 'Contacts' },
      { kind: 'contact', resolve: 'app', address: '/contacts/?contact={id}', icon: '👤', label: 'Contact' },
    ],
    // Its tools, by name (their definitions: @flow/shared/tools, platform.md §5.4).
    tools: ['list_contacts', 'find_contact', 'add_contact', 'email_members'],
    scopes: [
      {
        id: 'contacts',
        label: 'Contacts: see and add contacts',
        detail: 'Your contacts in FreeFlow Contacts, the members of the organization below and the people you wrote to: list and search them, and add contacts.',
        readOnly: { label: 'Contacts: see your contacts', detail: 'Your contacts in FreeFlow Contacts, the members of the organization below and the people you wrote to: list and search them.' },
        scopes: ['contacts:read', 'contacts:write'],
        checkedByDefault: true,
      },
      {
        // Members only, from FreeFlow's address with Reply-To the person: no address outside the organization (email.ts).
        id: 'email',
        label: 'Email members of your organization',
        detail: 'Send email, with attachments, to you and the other members of the organization below, from FreeFlow on your behalf. It cannot email anyone outside the organization.',
        scopes: ['contacts:email'],
        checkedByDefault: true,
      },
    ],
    assistant: { pages: ['contacts'] },
    client: { dist: 'packages/contacts/dist', basePath: '/contacts/', optional: true },
    pages: [
      { path: '/contacts', html: 'contacts.html', signIn: true },
      { path: '/contacts/*', html: 'contacts.html', signIn: true, passFiles: true },
    ],
    events: ['contacts.changed'],
  },
  {
    // People (docs/specs/people.md): the organization's leads, prospects and customers. One object per organization; no
    // page of its own: its screen is the People view of Contacts (/contacts/?view=people), kept apart from the person's
    // own contacts (§2).
    name: 'people',
    scope: 'organization',
    object: { className: 'People', migrationTag: 'v11' },
    routes: 'people',
    kinds: [
      { kind: 'person', resolve: 'app', address: '/contacts/?person={id}', icon: '🧑‍💼', label: 'Person' },
      { kind: 'list', container: true, resolve: 'app', address: '/contacts/?people_list={id}', icon: '🗂️', label: 'People list' },
    ],
    // Its tools, by name (their definitions: @flow/shared/tools, platform.md §5.4).
    tools: ['list_people', 'find_person', 'list_people_lists', 'add_people', 'update_person', 'create_people_list', 'add_to_people_list', 'remove_from_people_list', 'import_people_csv'],
    scopes: [
      {
        id: 'people',
        label: "People: see and change the organization's people",
        detail: "The organization's leads, prospects and customers in FreeFlow People: list and search them, add and change them, put them on lists and import them from CSV.",
        readOnly: { label: "People: see the organization's people", detail: "The organization's leads, prospects and customers in FreeFlow People: list and search them, with their lists and stages." },
        scopes: ['people:read', 'people:write'],
        checkedByDefault: true,
      },
    ],
    events: ['people.changed', 'people.lists.changed'],
  },
  {
    // Installed apps (docs/specs/user-apps.md, phase 1): the page that shows one in a frame (/apps/<name>), and the consent
    // page's group for their tools at /mcp. The apps themselves are data, per organization (the Org object's user_apps),
    // and their tabs come from GET /v1/workspaces/:id/apps (routes/userApps.ts). No object of its own.
    name: 'apps',
    path: '/apps',
    scope: 'organization',
    routes: 'userApps',
    kinds: [],
    scopes: [
      {
        id: 'apps',
        label: 'Installed apps',
        detail: 'Use the apps installed in the organization below, with the access you hold in each. For this agent to use an app, you also turn the app on for your agents in Organization settings → Apps. Each app runs on its author’s server.',
        scopes: ['apps:use'],
        checkedByDefault: true,
      },
    ],
    client: { dist: 'packages/apps/dist', basePath: '/apps/', optional: true },
    pages: [
      { path: '/apps', html: 'apps.html', signIn: true },
      { path: '/apps/*', html: 'apps.html', signIn: true, passFiles: true },
    ],
    events: [],
  },
  {
    // Admin (docs/specs/workspace-admin.md §2.1): the organization's settings, an app of its own rather than a view in
    // Chat. No object and no routes: it reads and writes through the directory's routes (domains, accounts) and the Org
    // object's (the workspace, members, invitations, emoji, agents). No tab: the suite bar's organization menu opens it.
    name: 'admin',
    path: '/admin',
    scope: 'organization',
    kinds: [],
    client: { dist: 'packages/admin/dist', basePath: '/admin/', optional: true },
    // The admin tools for an agent connected as an owner or admin (agents.md §1.4): off unless they tick it, never for a
    // member or a shared agent. The /mcp door checks the role again on every request.
    scopes: [
      {
        id: 'admin',
        label: 'Admin tools: manage the organization as you',
        detail: 'Only in an organization you own or administer, for an agent that acts as you: settings and policies, members and their roles, invitations, domains, agents, automations and the event log.',
        warning: 'It could change settings, roles and members as you. It asks before removing anything, but only allow this for an agent you trust.',
        scopes: ['admin:tools'],
        checkedByDefault: false,
        adminsOnly: true,
      },
    ],
    pages: [
      { path: '/admin', html: 'admin.html', signIn: true },
      { path: '/admin/*', html: 'admin.html', signIn: true, passFiles: true },
    ],
    events: [],
  },
];

/** A panel in a host's side panel (docs/specs/side-panel.md §4): the app it shows, and how. */
export interface SidePanelEntry { app: string; label: string; icon: 'calendar' | 'docs'; path: string }

/** The panels an app's side panel shows, in its order: the apps its manifest names that can be shown as a panel. */
export function sidePanelsOf(host: string): SidePanelEntry[] {
  const m = APP_MANIFESTS.find((x) => x.name === host);
  return (m?.sidePanels ?? []).flatMap((name) => {
    const panel = APP_MANIFESTS.find((x) => x.name === name)?.panel;
    return panel ? [{ app: name, ...panel }] : [];
  });
}
