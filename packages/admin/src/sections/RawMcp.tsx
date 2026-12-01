// Raw MCP connect: the suite's MCP address and static keys, so a client connects without OAuth and nothing has to be
// registered as an agent. Any member makes keys in Connect an agent; a key acts as them, with their permissions. In Admin ›
// Agents (`all`) an owner or admin sees every member's keys and may delete any. A key is shown once, when it is made.
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import type { WorkspaceDTO } from '@flow/shared';
import { mcpKeysApi } from '../api';
import { Button, Card, Confirm, ErrorLine } from '../components/ui';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function RawMcp({ org, all = false }: { org: WorkspaceDTO; all?: boolean }) {
  const qc = useQueryClient();
  const queryKey = ['mcp-keys', org.id, all];
  const list = useQuery({ queryKey, queryFn: () => mcpKeysApi.list(org.id, all) });
  const url = list.data?.mcpUrl ?? `${window.location.origin}/mcp`;
  const keys = list.data?.keys ?? [];
  const [name, setName] = useState('');
  // The admin tools (agents.md §1.4) are offered to owners and admins only; the server checks again.
  const admin = org.role === 'owner' || org.role === 'admin';
  const [adminTools, setAdminTools] = useState(false);
  const [fresh, setFresh] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const create = useMutation({
    mutationFn: () => mcpKeysApi.create(org.id, name, admin && adminTools),
    onSuccess: async (r) => {
      setFresh(r.key);
      setName('');
      setAdminTools(false);
      await qc.invalidateQueries({ queryKey });
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => mcpKeysApi.remove(org.id, id),
    onSuccess: async () => {
      setConfirming(null);
      await qc.invalidateQueries({ queryKey });
    },
  });
  const copy = async (what: string, text: string) => {
    await navigator.clipboard?.writeText(text).catch(() => undefined);
    setCopied(what);
    setTimeout(() => setCopied(null), 1500);
  };
  const key = fresh ?? '<your key>';
  const commands = [
    { id: 'claude', label: 'Claude Code', text: `claude mcp add --transport http freeflow ${url} --header "Authorization: Bearer ${key}"` },
    { id: 'codex', label: 'Codex', text: `export FREEFLOW_MCP_KEY=${key}\ncodex mcp add freeflow --url ${url} --bearer-token-env-var FREEFLOW_MCP_KEY` },
  ];
  return (
    <Card
      title="Raw MCP connect"
      intro={
        all
          ? "Connect Claude Code, Codex or any MCP client without registering an agent: generate a key, then add this address with the key as “Authorization: Bearer <key>”. Every member can make keys in Connect an agent; each acts as its maker, with their permissions, and only an owner's or admin's key may get the admin tools. Below are every member's keys: delete one to end its access at once."
          : 'Connect Claude Code, Codex or any MCP client without registering an agent: generate a key, then add this address with the key as “Authorization: Bearer <key>”. A key acts as you, with your permissions. Keys are stored hashed and shown only once; delete one to end its access at once.'
      }
      testid="card-raw-mcp"
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium">MCP address</span>
          <code className="rounded-md border border-hairline bg-panel px-2 py-1 text-sm" data-testid="raw-mcp-url">{url}</code>
          <Button onClick={() => void copy('url', url)} testid="raw-mcp-copy-url">{copied === 'url' ? 'Copied' : 'Copy'}</Button>
        </div>
        <div className="flex flex-col gap-2" data-testid="raw-mcp-commands">
          <div className="text-sm font-medium">Connect from a terminal{fresh ? ' (with your new key filled in)' : ''}:</div>
          {commands.map((c) => (
            <div key={c.id} className="flex flex-col gap-1">
              <div className="flex items-center gap-2 text-xs text-muted">
                <span>{c.label}</span>
                <Button kind="link" onClick={() => void copy(c.id, c.text)} testid={`raw-mcp-copy-${c.id}`}>{copied === c.id ? 'Copied' : 'Copy'}</Button>
              </div>
              <pre className="overflow-auto rounded-md border border-hairline bg-panel p-2 text-xs whitespace-pre-wrap break-all" data-testid={`raw-mcp-${c.id}`}>{c.text}</pre>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input className="min-w-0 flex-1 rounded-md border border-hairline px-2 py-1 text-sm text-ink" placeholder="Key name, e.g. CI runner" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} data-testid="raw-mcp-key-name" />
          <Button kind="primary" disabled={create.isPending} onClick={() => create.mutate()} testid="raw-mcp-generate">{create.isPending ? 'Generating…' : 'Generate key'}</Button>
        </div>
        {admin && (
          <label className="flex items-start gap-2 text-sm" data-testid="raw-mcp-admin-tools-label">
            <input type="checkbox" className="mt-1" checked={adminTools} onChange={(e) => setAdminTools(e.target.checked)} data-testid="raw-mcp-admin-tools" />
            <span>
              Allow admin tools
              <span className="block text-xs text-muted">The key can also manage this organization as you (members, agents, settings), for as long as you are an owner or admin.</span>
            </span>
          </label>
        )}
        <ErrorLine error={create.isError ? errorText(create.error) : null} />
        {fresh && (
          <div className="flex flex-col gap-2 rounded-lg border border-hairline bg-panel p-3" data-testid="raw-mcp-new-key">
            <div className="text-sm font-medium">Copy this key now: it will not be shown again.</div>
            <div className="flex flex-wrap items-center gap-2">
              <code className="break-all rounded-md border border-hairline bg-white px-2 py-1 text-xs" data-testid="raw-mcp-key">{fresh}</code>
              <Button onClick={() => void copy('key', fresh)} testid="raw-mcp-copy-key">{copied === 'key' ? 'Copied' : 'Copy key'}</Button>
              <Button kind="link" onClick={() => setFresh(null)} testid="raw-mcp-dismiss">Done</Button>
            </div>
          </div>
        )}
        {list.isError && <ErrorLine error={errorText(list.error)} />}
        {list.isSuccess && keys.length === 0 && <p className="text-sm text-muted" data-testid="raw-mcp-keys-empty">No keys yet.</p>}
        {keys.length > 0 && (
          <ul className="divide-y divide-hairline rounded-lg border border-hairline" data-testid="raw-mcp-keys">
            {keys.map((k) => (
              <li key={k.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm" data-testid={`raw-mcp-key-${k.id}`}>
                <span className="font-medium">{k.name}</span>
                <code className="text-xs text-muted">ffk_…{k.hint}</code>
                {k.adminTools && <span className="rounded bg-warn-bg px-1.5 py-0.5 text-xs text-warn" data-testid={`raw-mcp-admin-badge-${k.id}`}>admin tools</span>}
                <span className="text-xs text-muted">
                  by {k.createdBy || 'unknown'} · made {new Date(k.createdAt).toLocaleDateString()}
                  {k.lastUsedAt ? ` · used ${new Date(k.lastUsedAt).toLocaleString()}` : ' · never used'}
                </span>
                <span className="flex-1" />
                {confirming === k.id ? (
                  <Confirm question={`Delete ${k.name}? Clients using it stop at once.`} busy={remove.isPending} onYes={() => remove.mutate(k.id)} onNo={() => setConfirming(null)} testid={`raw-mcp-delete-confirm-${k.id}`} />
                ) : (
                  <button type="button" className="rounded p-1 text-muted hover:bg-hover hover:text-danger" aria-label={`Delete ${k.name}`} title="Delete key" onClick={() => setConfirming(k.id)} data-testid={`raw-mcp-delete-${k.id}`}>
                    <Trash2 size={16} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        <ErrorLine error={remove.isError ? errorText(remove.error) : null} />
      </div>
    </Card>
  );
}
