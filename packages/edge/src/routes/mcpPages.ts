// The pages of the MCP endpoint's OAuth (routes/mcp.ts): consent with what the agent may use (one group per app's scopes,
// from the manifests: Chat, Docs, Mail, sending email, Calendar, Events, search, Meet, Contacts, installed apps) and the choice of organization, the device code, and the errors. The ChatGPT plugin's pages
// (docs/plugin/server/oauth.ts), in FreeFlow's colours: plain, centred, neutral.
import { offeredGroups, SCOPE_GROUPS, type OfferedGroup } from '../directory/mcpOAuth';

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/**
 * Each checkbox: its title, and what it lets the agent do (for the scopes the client asked for), from the group in the
 * apps' manifests; its read-only text when the client asked for none of the group's `:write` scopes.
 */
function groupText(g: OfferedGroup): { title: string; detail: string; warning?: string } {
  const group = SCOPE_GROUPS.find((x) => x.id === g.id)!;
  const text = group.readOnly && !g.scopes.some((s) => s.endsWith(':write')) ? group.readOnly : group;
  return { title: text.label, detail: text.detail, ...(group.warning ? { warning: group.warning } : {}) };
}

const POLICY_LINKS = '<p class="muted small"><a href="/privacy" target="_blank" rel="noopener">Privacy Policy</a></p>';

export function page(title: string, body: string, wide = false): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(title)}</title>
<style>
:root{--bg:#fbfaf8;--card:#fff;--ink:#39342f;--soft:#635d56;--line:#e7e3db;--accent:#1a73e8;--accent-ink:#fff;--error:#c5221f;--pick:#f4f8fe}
@media (prefers-color-scheme:dark){:root{--bg:#1a1c20;--card:#23262b;--ink:#ece9e4;--soft:#a9a49c;--line:#3a3d43;--accent:#5b9cf2;--accent-ink:#10141a;--error:#f28b82;--pick:#26303d}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
main{max-width:440px;margin:56px auto;padding:28px;background:var(--card);border:1px solid var(--line);border-radius:12px}
main.wide{max-width:1040px}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:0 24px}
@media (max-width:720px){.cols{grid-template-columns:1fr}}
@media (max-width:480px){main{margin:16px;padding:22px}}
.brand{font-weight:600;letter-spacing:.01em;color:var(--soft);margin:0 0 18px;font-size:13px;text-transform:uppercase}
h1{font-size:21px;font-weight:600;margin:0 0 10px}
p{margin:10px 0}.muted{color:var(--soft)}.small{font-size:13px}.error{color:var(--error)}
a{color:var(--accent)}
ul{padding-left:20px;margin:8px 0 14px}li{margin:4px 0}
fieldset{border:0;padding:0;margin:14px 0}legend{font-weight:600;padding:0;margin-bottom:6px}
.org{display:flex;gap:10px;align-items:center;padding:10px 12px;border:1px solid var(--line);border-radius:8px;margin:6px 0;cursor:pointer}
.org:has(input:checked){border-color:var(--accent);background:var(--pick)}
.org input{margin:0;accent-color:var(--accent)}
.pick{align-items:flex-start}.pick input{margin-top:3px}.pick strong{display:block;font-weight:600}.pick .small{display:block;margin-top:2px}
.warn{color:var(--error)}
table.scopes{width:100%;table-layout:fixed;border-collapse:separate;border-spacing:0;border:1px solid var(--line);border-radius:8px;overflow:hidden;background:var(--card)}
.scopes tr+tr td,.scopes tr+tr th{border-top:1px solid var(--line)}
.scopes tr:has(.tick input:checked){background:var(--pick)}
.scopes td,.scopes th{padding:6px 10px;vertical-align:top;text-align:left}
.scopes .tick{width:24px;padding-right:0}.scopes .tick input{margin:3px 0 0;accent-color:var(--accent)}
.scopes th{font-weight:600;font-size:14px;width:330px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.scopes th label{cursor:pointer}
.scopes .what{font-size:12px;line-height:1.4;color:var(--soft)}
.scopes .what .warn{display:block;margin-top:2px}
.scopes .line{display:flex;gap:8px;align-items:baseline}
.scopes .desc{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.scopes .more{position:absolute;opacity:0;pointer-events:none}
.scopes .more:checked+.line .desc{white-space:normal}
.scopes .morelink{color:var(--accent);cursor:pointer;font-size:12px;white-space:nowrap}
.scopes .morelink::after{content:'more'}.scopes .more:checked+.line .morelink::after{content:'less'}
.scopes .more:focus-visible+.line .morelink{outline:2px solid var(--accent);outline-offset:1px}
@media (max-width:720px){.scopes th{width:38%;white-space:normal}}
label.field{display:block;margin:12px 0 4px;font-weight:600}
input[type=text]{width:100%;padding:9px 10px;border:1px solid var(--line);border-radius:8px;font:inherit;background:var(--card);color:inherit}
.btn{display:inline-block;padding:9px 16px;border:1px solid var(--line);border-radius:8px;background:var(--card);color:inherit;font:inherit;cursor:pointer;text-decoration:none}
.btn.primary{background:var(--accent);border-color:var(--accent);color:var(--accent-ink)}
.row{display:flex;gap:10px;justify-content:flex-end;margin-top:18px}
form.single .btn.primary{width:100%;margin-top:14px}
</style></head><body><main${wide ? ' class="wide"' : ''}><p class="brand">FreeFlow</p>${body}</main></body></html>`;
}

export interface ConsentView {
  pendingId: string;
  csrf: string;
  clientName: string;
  scopes: string[];
  email: string;
  device: { origin: string } | null;
  organizations: { id: string; name: string }[];
  preselect: string | null;
  /** The agents the person sponsors, to reconnect one (agents.md §1), with the name of each one's organization. */
  agents: { id: string; displayName: string; mode: 'personal' | 'shared'; organizationId: string; organizationName: string }[];
  /** The organizations the person owns or administers: a group `adminsOnly` is offered only when there is one. */
  adminOrganizations?: string[];
  error?: string;
}

export function consentPage(v: ConsentView): string {
  const name = escapeHtml(v.clientName);
  // The admin tools (agents.md §1.4) only for someone who owns or administers one of their organizations.
  const adminsOnly = new Set(SCOPE_GROUPS.filter((g) => g.adminsOnly).map((g) => g.id));
  const groups = offeredGroups(v.scopes.join(' ')).filter((g) => !adminsOnly.has(g.id) || !!v.adminOrganizations?.length);
  // One row per group (Scott, 2026-11-29: the boxes were hard to read, then too tall): the box, the name, and the
  // description in small type on one line until "more" opens it. The toggle has no name, so the form never sends it; the warning always shows.
  const picks = groups
    .map((g) => {
      const t = groupText(g);
      const id = `grant_${g.id}`;
      // One line of the wide column holds about 105 characters: a shorter description needs no "more".
      const long = t.detail.length > 105;
      return `<tr><td class="tick"><input type="checkbox" id="${id}" name="${id}" value="on"${g.checked ? ' checked' : ''}></td><th scope="row"><label for="${id}">${escapeHtml(t.title)}</label></th><td class="what">${long ? `<input type="checkbox" class="more" id="more_${g.id}" aria-label="Show the whole description">` : ''}<span class="line"><span class="desc">${escapeHtml(t.detail)}</span>${long ? `<label class="morelink" for="more_${g.id}"></label>` : ''}</span>${t.warning ? `<span class="warn">${escapeHtml(t.warning)}</span>` : ''}</td></tr>`;
    })
    .join('');
  const mail = groups.some((g) => g.id === 'mail' || g.id === 'send');
  const device = v.device
    ? `<p class="error">Only allow this if you started this sign-in yourself, from an agent you trust. The request came from ${escapeHtml(v.device.origin)}, and "${name}" is the name the agent gave itself.</p>`
    : '';
  if (!v.organizations.length) {
    return page('No organization', `<h1>No organization yet</h1><p class="muted">Signed in as <strong>${escapeHtml(v.email)}</strong>.</p><p>${name} works in an organization’s FreeFlow apps, and you are not in one yet. <a href="/">Create or join one</a>, then start again from your agent.</p>`);
  }
  const orgs = v.organizations
    .map((o) => `<label class="org"><input type="radio" name="org" value="${escapeHtml(o.id)}"${o.id === v.preselect ? ' checked' : ''} required> <span>${escapeHtml(o.name || 'Unnamed organization')}</span></label>`)
    .join('');
  // Connect as (agents.md §1): a personal agent (the default), a new shared agent with a name, or one of the person's own.
  const existing = v.agents
    .map((a) => `<label class="org pick"><input type="radio" name="as" value="existing:${escapeHtml(a.id)}"> <span><strong>${escapeHtml(a.displayName)}</strong><span class="muted small">${a.mode === 'personal' ? 'Your personal agent' : 'Shared agent'} in ${escapeHtml(a.organizationName || 'an organization')}; reconnect it rather than make another.</span></span></label>`)
    .join('');
  const connectAs = `<fieldset>
    <legend>Connect ${name} as</legend>
    <label class="org pick"><input type="radio" name="as" value="personal" checked> <span><strong>My personal agent</strong><span class="muted small">It acts as you and sees what you see; only you can use it.</span></span></label>
    <label class="org pick"><input type="radio" name="as" value="shared"> <span><strong>A shared agent</strong><span class="muted small">A member with its own address; it sees only what is shared with it; everyone in the organization can use it and it keeps no secrets from them.</span><input type="text" name="agent_name" maxlength="80" placeholder="Its name, e.g. Omni" aria-label="The shared agent’s name" style="margin-top:6px;display:block;width:100%;box-sizing:border-box"></span></label>
    ${existing}
  </fieldset>`;
  return page(
    `Allow ${v.clientName}?`,
    `<h1>Allow ${name} to use FreeFlow?</h1>
<p class="muted">Signed in as <strong>${escapeHtml(v.email)}</strong>.</p>
${device}
${v.error ? `<p class="error">${escapeHtml(v.error)}</p>` : ''}
<form method="post" action="/oauth/decision">
  <input type="hidden" name="p" value="${escapeHtml(v.pendingId)}">
  <input type="hidden" name="csrf" value="${escapeHtml(v.csrf)}">
  <input type="hidden" name="scopes_form" value="1">
  <fieldset>
    <legend>${name} may use</legend>
    <table class="scopes">${picks}</table>
  </fieldset>
  <div class="cols">
  <fieldset>
    <legend>Organization</legend>
    ${orgs}
    ${mail ? '<p class="muted small">Mail is your own, whichever organization you choose.</p>' : ''}
  </fieldset>
  ${connectAs}
  </div>
  <div class="row">
    <button class="btn" type="submit" name="allow" value="no" formnovalidate>Deny</button>
    <button class="btn primary" type="submit" name="allow" value="yes">Allow</button>
  </div>
</form>
<p class="muted small">A personal agent acts as you and sees this account's email address. You can disconnect it in <a href="/admin/connect">Connect an agent</a>.</p>
${POLICY_LINKS}`,
    true,
  );
}

/** Where the person enters the code an agent showed them. */
export function devicePage(error?: string): string {
  return page(
    'Connect an agent',
    `<h1>Connect an agent to FreeFlow</h1>
<p class="muted">Enter the code your agent showed you.</p>
<p><strong>Only enter a code from an agent you started yourself.</strong> Whoever started it will be able to use your FreeFlow apps as you allow on the next page.</p>
${error ? `<p class="error">${escapeHtml(error)}</p>` : ''}
<form method="post" action="/oauth/device" class="single">
  <label class="field" for="code">Code</label>
  <input type="text" id="code" name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX" required autofocus>
  <button class="btn primary" type="submit">Continue</button>
</form>
${POLICY_LINKS}`,
  );
}

export function deviceDonePage(allowed: boolean): string {
  return allowed
    ? page('Agent connected', '<h1>Agent connected</h1><p>You can close this page and go back to your agent.</p>')
    : page('Not connected', '<h1>Not connected</h1><p class="muted">You did not allow access, so the agent cannot use your files.</p>');
}

export function errorPage(message: string): string {
  return page('Sign-in problem', `<h1>Sign-in problem</h1><p class="error">${escapeHtml(message)}</p>`);
}
