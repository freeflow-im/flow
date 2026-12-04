// A dev-only stand-in for the edge Worker's /v1/mail API (and the few suite routes the page reads), so the client runs
// with no server: `pnpm --filter @flow/mail dev:mock`. State is in memory and resets on restart. MAIL_MOCK=empty starts
// with no account (the "Connect your mail" screen). In the add-account flow, the password "wrong" answers auth_failed
// and a server host containing "bad" answers connect_failed; "stale" connects an account whose password then stops working.
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import type { Category, MailAccount, MessageSummary, NewAccount, ProviderPreset, TabCategory, ThreadSummary } from '../src/api';
import { sampleMailbox, type Mailbox, type StoredMessage } from './data';

const PRESETS: Record<string, ProviderPreset> = {
  'gmail.com': {
    name: 'Gmail',
    imap: { host: 'imap.gmail.com', port: 993, security: 'tls' },
    smtp: { host: 'smtp.gmail.com', port: 465, security: 'tls' },
    appPasswordUrl: 'https://myaccount.google.com/apppasswords',
  },
  'icloud.com': {
    name: 'iCloud Mail',
    imap: { host: 'imap.mail.me.com', port: 993, security: 'tls' },
    smtp: { host: 'smtp.mail.me.com', port: 587, security: 'starttls' },
    appPasswordUrl: 'https://account.apple.com/account/manage',
  },
  'fastmail.com': {
    name: 'Fastmail',
    imap: { host: 'imap.fastmail.com', port: 993, security: 'tls' },
    smtp: { host: 'smtp.fastmail.com', port: 465, security: 'tls' },
    appPasswordUrl: 'https://app.fastmail.com/settings/security/apps',
  },
  'outlook.com': { name: 'Outlook.com', imap: { host: 'outlook.office365.com', port: 993, security: 'tls' }, smtp: { host: 'smtp-mail.outlook.com', port: 587, security: 'starttls' } },
};

/** The sample Docs library the mock's /api routes serve. */
const MOCK_DOCS: { id: string; kind: 'doc' | 'sheet' | 'deck' | 'markdown' | 'file'; title: string; folder: string; shared?: boolean; type?: string; body: string }[] = [
  { id: 'doc1', kind: 'doc', title: 'Q4 plan', folder: '', body: 'A Word file' },
  { id: 'sheet1', kind: 'sheet', title: 'Budget 2027', folder: 'Finance', shared: true, body: 'An Excel file' },
  { id: 'file1', kind: 'file', title: 'Signed contract.pdf', folder: 'Legal', type: 'application/pdf', body: '%PDF-1.4 sample' },
  { id: 'deck1', kind: 'deck', title: 'Launch deck', folder: '', body: 'A PowerPoint file' },
  { id: 'md1', kind: 'markdown', title: 'Meeting notes', folder: 'Notes', body: '# Notes' },
];

const mockContacts: { id: string; source: string; name: string; emails: string[]; userId?: string }[] = [
  { id: 'c1', source: 'member', name: 'Bob Martin', emails: ['bob@acme.test'], userId: 'u-bob' },
  { id: 'c2', source: 'own', name: 'Eli Novak', emails: ['eli@novak.test'] },
];

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export function createMockApi(empty = false) {
  const boxes = new Map<string, Mailbox>();
  if (!empty) {
    const box = sampleMailbox();
    boxes.set(box.account.id, box);
  }
  const boxOf = (id: string) => {
    const b = boxes.get(id);
    if (!b) throw new HttpError(404, 'not_found', 'No such account');
    return b;
  };
  /** Invitations answered in the mock (by UID): the person's response. */
  const invites = new Map<string, 'accepted' | 'declined' | 'tentative'>();
  let codeFoundAt: number | null = null;
  const counted = (b: Mailbox) =>
    b.folders.map((f) => {
      const inFolder = b.messages.filter((m) => m.folder === f.path);
      return { ...f, total: inFolder.length, unread: inFolder.filter((m) => !m.seen).length };
    });
  /** The tab a message shows in: the sender's chosen tab, else its own, and Primary for a tab that is off. */
  const tabOf = (b: Mailbox, m: StoredMessage): Category => {
    const c = b.overrides.get(m.from?.address.toLowerCase() ?? '') ?? m.category ?? 'primary';
    return c !== 'primary' && b.account.tabs.includes(c) ? c : 'primary';
  };
  const withTab = (b: Mailbox, m: StoredMessage, s: MessageSummary): MessageSummary => (m.folder === 'INBOX' && b.account.tabs.length ? { ...s, category: tabOf(b, m) } : s);
  /**
   * The conversation each message is in, by its In-Reply-To and References (as the server threads mail without Gmail's
   * thread ids): messages linked to one another share the thread of the oldest, named `t:<its Message-ID>`.
   */
  const threadIds = (b: Mailbox): Map<StoredMessage, string> => {
    const byId = new Map(b.messages.filter((m) => m.messageId).map((m) => [m.messageId!, m]));
    const parent = new Map<StoredMessage, StoredMessage>();
    const rootOf = (m: StoredMessage): StoredMessage => {
      let r = m;
      while (parent.get(r) && parent.get(r) !== r) r = parent.get(r)!;
      return r;
    };
    const join = (a: StoredMessage, c: StoredMessage) => {
      const ra = rootOf(a), rc = rootOf(c);
      if (ra === rc) return;
      // The older message's thread wins.
      ra.date <= rc.date ? parent.set(rc, ra) : parent.set(ra, rc);
    };
    for (const m of b.messages) for (const ref of [m.inReplyTo, ...m.references]) { const other = ref && byId.get(ref); if (other) join(m, other); }
    return new Map(b.messages.map((m) => { const r = rootOf(m); return [m, `t:${r.messageId ?? `${r.folder}:${r.uid}`}`]; }));
  };
  const summary = (m: StoredMessage, threadId?: string): MessageSummary => ({
    uid: m.uid,
    folder: m.folder,
    messageId: m.messageId,
    ...(threadId ? { threadId } : {}),
    from: m.from,
    to: m.to,
    cc: m.cc,
    subject: m.subject,
    snippet: m.snippet,
    date: m.date,
    seen: m.seen,
    flagged: m.flagged,
    answered: m.answered,
    hasAttachments: m.hasAttachments,
    size: m.size,
    // As the server lists them (body.ts listedAttachments): the indexes the message opens with, less the cid: pictures.
    ...(m.attachments.some((a) => !(a.inline && a.contentId))
      ? { attachments: m.attachments.flatMap((a, index) => (a.inline && a.contentId ? [] : [{ index, filename: a.filename, mimeType: a.mimeType, size: a.bytes.length }])) }
      : {}),
  });
  const find = (b: Mailbox, folder: string, uid: number) => {
    const m = b.messages.find((x) => x.folder === folder && x.uid === uid);
    if (!m) throw new HttpError(404, 'not_found', 'No such message');
    return m;
  };
  const verify = (a: { password?: string | undefined; imap?: { host: string } | undefined; smtp?: { host: string } | undefined }) => {
    if (a.password === 'wrong') throw new HttpError(400, 'auth_failed', 'The mail server refused the user name or password (AUTHENTICATIONFAILED).');
    if (a.imap?.host.includes('bad') || a.smtp?.host.includes('bad')) throw new HttpError(502, 'connect_failed', `Could not connect to ${a.imap?.host}: connection timed out.`);
  };

  return async function handle(method: string, url: URL, body: unknown): Promise<{ status: number; json?: unknown; bytes?: { data: Buffer; type: string; disposition: string } }> {
    const p = url.pathname;
    const q = url.searchParams;
    let m: RegExpMatchArray | null;
    if (p === '/v1/me') return { status: 200, json: { id: 'u1', email: 'ann@example.com', displayName: 'Ann Lee', avatarUrl: null, statusEmoji: '', statusText: '' } };
    if (p === '/v1/me/workspaces') return { status: 200, json: { workspaces: [{ id: 'w1', name: 'Acme', avatarUrl: null, role: 'owner', unreadCount: 3 }] } };
    if (p === '/v1/auth/logout') return { status: 200, json: { ok: true } };
    // Invitations (the Calendar API Mail's card asks, src/calendar/invites.ts): read from the message's part with a few
    // regexes, answered in memory. Not on a calendar until answered; the cancelled one is on it until removed.
    // The organization's address book, for the person card (src/components/PersonCard.tsx): Bob is a member, Eli an own contact.
    if (p === '/v1/contacts' && method === 'GET') {
      return { status: 200, json: { contacts: [...mockContacts] } };
    }
    if (p === '/v1/contacts' && method === 'POST') {
      const b = body as { name: string; emails: string[] };
      const contact = { id: `c${mockContacts.length + 1}`, source: 'own', name: b.name, emails: b.emails };
      mockContacts.push(contact);
      return { status: 201, json: { contact } };
    }
    if (/^\/v1\/workspaces\/[^/]+\/dms$/.test(p) && method === 'POST') return { status: 200, json: { id: 'dm-mock' } };
    if (p.startsWith('/v1/calendar/invites') && method === 'POST') {
      const b = body as { account: string; messageId: { folder: string; uid: number }; part: number; response?: 'accepted' | 'declined' | 'tentative' };
      const box = boxOf(b.account);
      const msg = box.messages.find((x) => x.folder === b.messageId.folder && x.uid === b.messageId.uid);
      const part = msg?.attachments[b.part];
      if (!part) throw new HttpError(404, 'not_found', 'no such attachment');
      const ics = part.bytes.toString('utf8').replace(/\r\n[ \t]/g, '');
      const prop = (name: string) => new RegExp(`^${name}(?:;[^:\\r\\n]*)?:(.*)$`, 'm').exec(ics)?.[1]?.trim() ?? null;
      const when = (v: string | null) => (v ? `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}T${v.slice(9, 11)}:${v.slice(11, 13)}:00.000Z` : '');
      const person = (line: string) => ({ name: /CN=([^;:]+)/.exec(line)?.[1] ?? null, email: /mailto:(.+)$/i.exec(line)?.[1]!.toLowerCase() ?? '', role: 'required' as const, response: (/PARTSTAT=([A-Z-]+)/.exec(line)?.[1]?.toLowerCase() ?? 'needs-action') as 'accepted' });
      const attendees = [...ics.matchAll(/^ATTENDEE.*$/gm)].map((x) => person(x[0])).map((a) => (a.email === box.account.email ? { ...a, self: true as const } : a));
      const uidOf = prop('UID')!;
      const action = (prop('METHOD') ?? 'REQUEST').toLowerCase() as 'request' | 'cancel' | 'reply';
      if (!invites.has(uidOf) && action === 'cancel') invites.set(uidOf, 'accepted');
      if (p.endsWith('/respond')) invites.set(uidOf, b.response!);
      const removed = p.endsWith('/cancel') && invites.delete(uidOf);
      const mine = invites.get(uidOf) ?? null;
      const organizer = /^ORGANIZER.*$/m.exec(ics);
      return {
        status: 200,
        json: {
          action,
          event: { uid: uidOf, summary: prop('SUMMARY') ?? '', location: prop('LOCATION'), description: null, start: when(prop('DTSTART')), end: when(prop('DTEND')), allDay: false, timezone: 'UTC', status: action === 'cancel' ? 'cancelled' : 'confirmed',
            organizer: organizer ? person(organizer[0]) : null, attendees, myResponse: 'needs-action', recurrence: prop('RRULE') ? [`RRULE:${prop('RRULE')}`] : [], sequence: 0,
            ...(prop('X-GOOGLE-CONFERENCE') ? { conference: { url: prop('X-GOOGLE-CONFERENCE'), label: 'Google Meet' } } : {}) },
          onCalendar: mine ? { calendarId: 'work', id: `work:${uidOf}`, eventId: `work:${uidOf}`, myResponse: mine, cancelled: false } : null,
          organizerIsMe: false,
          calendars: [{ id: 'work', name: 'Work', color: '#3b82f6', isDefault: true }, { id: 'home', name: 'Home', color: '#10b981', isDefault: false }],
          ...(p.endsWith('/respond') ? { replied: 'server' } : {}), ...(p.endsWith('/cancel') ? { removed } : {}),
        },
      };
    }
    if (p === '/v1/mail/providers') {
      const domain = (q.get('email') ?? '').split('@')[1]?.toLowerCase() ?? '';
      return { status: 200, json: PRESETS[domain] ?? null };
    }
    if (p === '/v1/mail/accounts' && method === 'GET') return { status: 200, json: { accounts: [...boxes.values()].map((b) => b.account) } };
    if (p === '/v1/mail/accounts' && method === 'POST') {
      const a = body as NewAccount;
      verify(a);
      // "stale" connects, then behaves as an account whose password later stopped working.
      const stale = a.password === 'stale';
      const account: MailAccount = {
        id: `acc_${boxes.size + 1}_${Date.now()}`,
        email: a.email,
        displayName: a.displayName,
        imap: a.imap,
        smtp: a.smtp,
        status: stale ? 'auth_failed' : 'ok',
        tabs: [],
        ...(stale ? { statusMessage: 'AUTHENTICATIONFAILED: Invalid credentials' } : {}),
      };
      const box = sampleMailbox();
      box.account = account;
      boxes.set(account.id, box);
      return { status: 201, json: { account } };
    }
    if ((m = p.match(/^\/v1\/mail\/accounts\/([^/]+)$/))) {
      const b = boxOf(decodeURIComponent(m[1]!));
      if (method === 'DELETE') {
        boxes.delete(b.account.id);
        return { status: 200, json: { ok: true } };
      }
      const patch = body as Partial<NewAccount> & { tabs?: TabCategory[]; codeAlerts?: boolean };
      verify(patch);
      if (patch.tabs) b.account = { ...b.account, tabs: (['promotions', 'social', 'updates', 'forums'] as const).filter((t) => patch.tabs!.includes(t)) };
      b.account = { ...b.account, ...(patch.displayName ? { displayName: patch.displayName } : {}), ...(patch.imap ? { imap: patch.imap } : {}), ...(patch.smtp ? { smtp: patch.smtp } : {}) };
      if (patch.password) b.account = { ...b.account, status: 'ok' };
      if (patch.codeAlerts !== undefined) b.account = { ...b.account, codeAlerts: patch.codeAlerts };
      delete b.account.statusMessage;
      return { status: 200, json: { account: b.account } };
    }
    if ((m = p.match(/^\/v1\/mail\/accounts\/([^/]+)\/(.*)$/))) {
      const b = boxOf(decodeURIComponent(m[1]!));
      const rest = m[2]!;
      if (b.account.status !== 'ok') throw new HttpError(400, b.account.status, b.account.statusMessage ?? 'The mail server refused the login.');
      if (rest === 'folders') return { status: 200, json: { folders: counted(b) } };
      if (rest === 'threads' && method === 'GET') {
        const folder = q.get('folder') ?? 'INBOX';
        const limit = Number(q.get('limit') ?? 50);
        const before = q.get('before') ? Number(q.get('before')) : Infinity;
        const category = folder === 'INBOX' && b.account.tabs.length ? (q.get('category') as Category | null) : null;
        const ids = threadIds(b);
        const rows = new Map<string, ThreadSummary>();
        for (const x of [...b.messages].sort((x, y) => y.uid - x.uid)) {
          if (x.folder !== folder || x.uid >= before || (category && tabOf(b, x) !== category)) continue;
          const id = ids.get(x)!;
          // Muted conversations are left out of the inbox, as the server does.
          if (folder === 'INBOX' && b.muted?.has(id)) continue;
          const all = b.messages.filter((y) => ids.get(y) === id).sort((x, y) => x.date.localeCompare(y.date));
          const row = rows.get(id);
          if (row) {
            row.uids.push(x.uid);
            continue;
          }
          const latest = withTab(b, x, summary(x, id));
          rows.set(id, {
            threadId: id, folder, uid: x.uid, uids: [x.uid], latest, count: all.length, unread: all.filter((y) => !y.seen).length, flagged: all.some((y) => y.flagged),
            participants: all.flatMap((y) => (y.from ? [y.from] : [])).filter((a, i, list) => list.findIndex((o) => o.address === a.address) === i),
            date: all[all.length - 1]!.date, folders: [...new Set(all.map((y) => y.folder))], ...(latest.category ? { category: latest.category } : {}), ...(b.muted?.has(id) ? { muted: true as const } : {}),
          });
        }
        const page = [...rows.values()].slice(0, limit);
        await new Promise((r) => setTimeout(r, 150));
        return { status: 200, json: { threads: page, next: rows.size > limit ? page[page.length - 1]!.uid : null } };
      }
      if ((m = rest.match(/^threads\/(.+)$/)) && method === 'GET') {
        const id = decodeURIComponent(m[1]!);
        const ids = threadIds(b);
        const all = b.messages.filter((y) => ids.get(y) === id).sort((x, y) => x.date.localeCompare(y.date));
        if (!all.length) throw new HttpError(404, 'not_found', 'No such conversation');
        await new Promise((r) => setTimeout(r, 100));
        return {
          status: 200,
          json: { thread: { threadId: id, muted: !!b.muted?.has(id), messages: all.map((x) => ({ ...x, threadId: id, attachments: x.attachments.map((a, index) => ({ index, filename: a.filename, mimeType: a.mimeType, size: a.bytes.length, contentId: a.contentId, inline: a.inline })) })) } },
        };
      }
      if (rest === 'messages' && method === 'GET') {
        const folder = q.get('folder') ?? 'INBOX';
        const limit = Number(q.get('limit') ?? 50);
        const before = q.get('before') ? Number(q.get('before')) : Infinity;
        const text = (q.get('q') ?? '').toLowerCase();
        // A tab of INBOX (ignored while searching, or with tabs off).
        const category = folder === 'INBOX' && !text && b.account.tabs.length ? (q.get('category') as Category | null) : null;
        const all = b.messages
          .filter((x) => x.folder === folder && x.uid < before)
          .filter((x) => !text || [x.subject, x.text ?? '', x.from?.name ?? '', x.from?.address ?? ''].some((s) => s.toLowerCase().includes(text)))
          .filter((x) => !category || tabOf(b, x) === category)
          .sort((x, y) => y.uid - x.uid);
        const page = all.slice(0, limit);
        await new Promise((r) => setTimeout(r, 150));
        const ids = threadIds(b);
        return { status: 200, json: { messages: page.map((x) => withTab(b, x, summary(x, ids.get(x)))), next: all.length > limit ? page[page.length - 1]!.uid : null } };
      }
      if (rest === 'code-alerts') {
        // The sample sign-in code, as if found while prefetching when the page first asked.
        if (b.account.codeAlerts === false) return { status: 200, json: { alerts: [] } };
        codeFoundAt ??= Date.now();
        const since = Number(q.get('since') ?? 0);
        const alerts = b.messages.filter((x) => x.folder === 'INBOX' && x.accessCode && codeFoundAt! > since)
          .map((x) => ({ key: `uid:${x.folder}/${x.uid}`, code: x.accessCode!, folder: x.folder, uid: x.uid, from: x.from?.name || x.from?.address || '', subject: x.subject, foundAt: codeFoundAt! }));
        return { status: 200, json: { alerts } };
      }
      if (rest === 'tabs') {
        // The badges, as the server counts them from its cache: by the message's tab, after what was seen.
        const after = new Map((q.get('after') ?? '').split(',').filter(Boolean).map((p) => { const [t, u] = p.split(':'); return [t!, Number(u)] as const; }));
        const tabs = ['primary', ...b.account.tabs] as Category[];
        const inbox = b.messages.filter((x) => x.folder === 'INBOX');
        const ids = threadIds(b);
        return { status: 200, json: { tabs: tabs.map((category) => {
          const mine = inbox.filter((x) => (b.account.tabs.length ? tabOf(b, x) : 'primary') === category).sort((x, y) => y.uid - x.uid);
          const seen = after.get(category);
          return { category, total: mine.length, unread: mine.filter((x) => !x.seen).length, new: seen === undefined ? 0 : mine.filter((x) => x.uid > seen).length, newest: mine[0] ? summary(mine[0], ids.get(mine[0])) : null };
        }) } };
      }
      if (rest === 'contacts') {
        // The people on the sample mail, the ones written to first, as the server answers.
        const me = b.account.email.toLowerCase();
        const seen = new Map<string, { name: string; address: string; sent: number; received: number; lastAt: number }>();
        const note = (a: { name: string; address: string } | null | undefined, sent: number, received: number, at: string) => {
          const address = (a?.address ?? '').toLowerCase();
          if (!address || address === me) return;
          const c = seen.get(address) ?? { name: '', address, sent: 0, received: 0, lastAt: 0 };
          c.sent += sent; c.received += received; const t = Date.parse(at) || 0;
          if (a?.name && t >= c.lastAt) c.name = a.name;
          c.lastAt = Math.max(c.lastAt, t); seen.set(address, c);
        };
        for (const x of b.messages) { if ((x.from?.address ?? '').toLowerCase() === me) for (const a of [...x.to, ...x.cc]) note(a, 1, 0, x.date); else note(x.from, 0, 1, x.date); }
        const needle = (q.get('q') ?? '').trim().toLowerCase();
        const contacts = [...seen.values()].filter((c) => !needle || c.address.startsWith(needle) || (' ' + c.name.toLowerCase()).includes(' ' + needle)).sort((x, y) => y.sent - x.sent || y.received - x.received || y.lastAt - x.lastAt).slice(0, Number(q.get('limit') ?? 8));
        return { status: 200, json: { contacts } };
      }
      if (rest === 'messages/category') {
        const { folder, uids, category } = body as { folder: string; uids: number[]; category: Category };
        const senders = [...new Set(uids.map((uid) => find(b, folder, uid).from?.address.toLowerCase() ?? '').filter(Boolean))];
        const previous = senders.map((address) => ({ address, category: b.overrides.get(address) ?? null }));
        for (const s of senders) b.overrides.set(s, category);
        return { status: 200, json: { ok: true, senders, previous } };
      }
      if (rest === 'senders/category') {
        for (const s of (body as { senders: { address: string; category: Category | null }[] }).senders) {
          if (s.category) b.overrides.set(s.address, s.category);
          else b.overrides.delete(s.address);
        }
        return { status: 200, json: { ok: true } };
      }
      if (rest === 'messages' && method === 'PATCH') {
        const { folder, uids, seen, flagged } = body as { folder: string; uids: number[]; seen?: boolean; flagged?: boolean };
        for (const uid of uids) {
          const x = find(b, folder, uid);
          if (seen !== undefined) x.seen = seen;
          if (flagged !== undefined) x.flagged = flagged;
        }
        return { status: 200, json: { ok: true } };
      }
      // Mute: the conversation leaves INBOX for Archive (its later mail would too); unmute moves nothing back.
      if ((m = rest.match(/^threads\/(.+)\/mute$/)) && method === 'POST') {
        const id = decodeURIComponent(m[1]!);
        const muted = !!(body as { muted?: boolean }).muted;
        const ids = threadIds(b);
        b.muted ??= new Set();
        if (!muted) { b.muted.delete(id); return { status: 200, json: { ok: true, muted, moved: 0 } }; }
        b.muted.add(id);
        const archive = b.folders.find((f) => f.specialUse === 'archive')?.path;
        const moving = archive ? b.messages.filter((x) => x.folder === 'INBOX' && ids.get(x) === id) : [];
        for (const x of moving) { x.folder = archive!; x.uid = b.nextUid++; }
        return { status: 200, json: { ok: true, muted, moved: moving.length } };
      }
      if (rest === 'messages/move' || rest === 'messages/delete') {
        const { folder, uids, to } = body as { folder: string; uids: number[]; to?: string };
        const trash = b.folders.find((f) => f.specialUse === 'trash')!.path;
        for (const uid of uids) {
          const x = find(b, folder, uid);
          if (rest === 'messages/delete' && folder === trash) b.messages.splice(b.messages.indexOf(x), 1);
          else {
            x.folder = rest === 'messages/move' ? to! : trash;
            x.uid = b.nextUid++;
          }
        }
        return { status: 200, json: { ok: true } };
      }
      // Drafts (docs/specs/mail-api.md, Drafts): a save appends a new copy and deletes the one it replaces.
      if (rest === 'drafts' && method === 'POST') {
        const s = body as { to: { name: string; address: string }[]; cc?: { name: string; address: string }[]; bcc?: { name: string; address: string }[]; subject: string; html: string; text?: string; inReplyTo?: string; references?: string[]; replacesDraft?: { folder: string; uid: number } };
        const folder = b.folders.find((f) => f.specialUse === 'drafts')!.path;
        const uid = b.nextUid++;
        const messageId = `<draft${uid}@mock.test>`;
        b.messages.push({
          uid, folder, messageId,
          from: { name: b.account.displayName, address: b.account.email },
          to: s.to ?? [], cc: s.cc ?? [], bcc: s.bcc ?? [], replyTo: [],
          subject: s.subject ?? '', snippet: (s.text ?? '').slice(0, 160), date: new Date().toISOString(),
          seen: true, flagged: false, answered: false, hasAttachments: false, size: (s.html ?? '').length,
          inReplyTo: s.inReplyTo ?? null, references: s.references ?? [], html: s.html ?? '', text: s.text ?? null, attachments: [],
        });
        const old = s.replacesDraft && b.messages.find((x) => x.folder === s.replacesDraft!.folder && x.uid === s.replacesDraft!.uid);
        if (old) b.messages.splice(b.messages.indexOf(old), 1);
        return { status: 201, json: { ok: true, folder, uid, messageId } };
      }
      if ((m = rest.match(/^drafts\/(\d+)$/)) && method === 'DELETE') {
        const x = find(b, q.get('folder') ?? 'Drafts', Number(m[1]));
        b.messages.splice(b.messages.indexOf(x), 1);
        return { status: 200, json: { ok: true } };
      }
      if (rest === 'send') {
        const s = body as { to: { name: string; address: string }[]; cc?: []; subject: string; html: string; text?: string; inReplyTo?: string; references?: string[]; attachments?: { filename: string; contentType: string; contentBase64: string; contentId?: string; inline?: boolean }[] };
        const id = `<sent${b.nextUid}@mock.test>`;
        b.messages.push({
          uid: b.nextUid++,
          folder: b.folders.find((f) => f.specialUse === 'sent')!.path,
          messageId: id,
          from: { name: b.account.displayName, address: b.account.email },
          to: s.to,
          cc: s.cc ?? [],
          bcc: [],
          replyTo: [],
          subject: s.subject,
          snippet: (s.text ?? '').slice(0, 160),
          date: new Date().toISOString(),
          seen: true,
          flagged: false,
          answered: false,
          hasAttachments: !!s.attachments?.length,
          size: s.html.length,
          inReplyTo: s.inReplyTo ?? null,
          references: s.references ?? [],
          html: s.html,
          text: s.text ?? null,
          attachments: (s.attachments ?? []).map((a) => ({ filename: a.filename, mimeType: a.contentType, contentId: a.contentId ?? null, inline: !!(a.inline || a.contentId), bytes: Buffer.from(a.contentBase64, 'base64') })),
        });
        const original = s.inReplyTo && b.messages.find((x) => x.messageId === s.inReplyTo);
        if (original) original.answered = true;
        const draft = (body as { replacesDraft?: { folder: string; uid: number } }).replacesDraft;
        const replaced = draft && b.messages.find((x) => x.folder === draft.folder && x.uid === draft.uid);
        if (replaced) b.messages.splice(b.messages.indexOf(replaced), 1);
        return { status: 200, json: { ok: true, messageId: id } };
      }
      if ((m = rest.match(/^messages\/(\d+)\/attachments\/(\d+)$/))) {
        const x = find(b, q.get('folder') ?? 'INBOX', Number(m[1]));
        const a = x.attachments[Number(m[2])];
        if (!a) throw new HttpError(404, 'not_found', 'No such attachment');
        return { status: 200, bytes: { data: a.bytes, type: a.mimeType, disposition: `${q.get('inline') ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(a.filename)}` } };
      }
      if ((m = rest.match(/^messages\/(\d+)$/))) {
        const x = find(b, q.get('folder') ?? 'INBOX', Number(m[1]));
        await new Promise((r) => setTimeout(r, 100));
        return {
          status: 200,
          json: { message: { ...x, threadId: threadIds(b).get(x), attachments: x.attachments.map((a, index) => ({ index, filename: a.filename, mimeType: a.mimeType, size: a.bytes.length, contentId: a.contentId, inline: a.inline })) } },
        };
      }
    }
    throw new HttpError(404, 'not_found', `No mock for ${method} ${p}`);
  };
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : undefined;
}

/** The Vite plugin: answers /v1/* from the mock before anything else. */
export function mailMock(): Plugin {
  const handle = createMockApi(process.env.MAIL_MOCK === 'empty');
  return {
    name: 'flow-mail-mock',
    configureServer(server) {
      // The few Docs routes "Attach from Docs" reads (lib/docsFiles.ts), over a small sample library.
      server.middlewares.use((req: IncomingMessage, res: ServerResponse, next: () => void) => {
        if (!req.url?.startsWith('/api/')) return next();
        const url = new URL(req.url, 'http://mock');
        const json = (status: number, body: unknown) => ((res.statusCode = status), res.setHeader('content-type', 'application/json'), res.end(JSON.stringify(body)));
        if (url.pathname === '/api/recents') return json(200, { files: MOCK_DOCS.slice(0, 3).map((d) => ({ kind: d.kind, id: d.id, name: d.title, folder: d.folder, ...(d.shared && { shared: true }), lastUsed: '2026-11-12T10:00:00Z' })), system: false });
        if (url.pathname === '/api/library/search') {
          const q = (url.searchParams.get('q') ?? '').toLowerCase();
          const shared = url.searchParams.get('shared') === '1';
          const hits = MOCK_DOCS.filter((d) => !!d.shared === shared && d.title.toLowerCase().includes(q));
          return json(200, {
            folders: [],
            docs: hits.filter((d) => d.kind !== 'file').map((d) => ({ id: d.id, kind: d.kind, title: d.title, folder: d.folder, ...(d.shared && { shared: true }) })),
            files: hits.filter((d) => d.kind === 'file').map((d) => ({ id: d.id, filename: d.title, folder: d.folder, type: d.type, size: d.body.length, ...(d.shared && { shared: true }) })),
            truncated: false,
          });
        }
        const m = /^\/api\/files\/([^/]+)\/(export|download)$/.exec(url.pathname);
        const d = m && MOCK_DOCS.find((x) => x.id === m[1]);
        if (!d) return json(404, { error: 'File not found' });
        const ext = m[2] === 'export' ? url.searchParams.get('format') : null;
        const name = ext ? `${d.title}.${ext}` : d.title;
        res.setHeader('content-type', ext || !d.type ? 'application/octet-stream' : d.type);
        res.setHeader('content-disposition', `attachment; filename="${name}"; filename*=UTF-8''${encodeURIComponent(name)}`);
        res.end(d.body);
      });
      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
        if (!req.url?.startsWith('/v1/')) return next();
        try {
          const out = await handle(req.method ?? 'GET', new URL(req.url, 'http://mock'), await readBody(req));
          res.statusCode = out.status;
          if (out.bytes) {
            res.setHeader('content-type', out.bytes.type);
            res.setHeader('content-disposition', out.bytes.disposition);
            res.end(out.bytes.data);
          } else {
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify(out.json));
          }
        } catch (e) {
          const err = e instanceof HttpError ? e : new HttpError(500, 'server_error', String(e));
          res.statusCode = err.status;
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify({ error: { code: err.code, message: err.message } }));
        }
      });
    },
  };
}
