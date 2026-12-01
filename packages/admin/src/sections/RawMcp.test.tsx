// Raw MCP connect (Admin › Agents), against a fetch that answers the key routes: the address, generating a key that is
// shown once, the list without the key itself, and deleting one behind a confirm.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkspaceDTO } from '@flow/shared';
import type { McpKeyDTO } from '../api';
import { RawMcp } from './RawMcp';

const org = { id: 'o1', slug: 'acme', name: 'Acme', role: 'owner' } as WorkspaceDTO;
let keys: McpKeyDTO[];
let calls: { method: string; path: string; body?: unknown }[];

beforeEach(() => {
  calls = [];
  keys = [{ id: 'k1', name: 'Old runner', hint: 'abcd', createdBy: 'Ann', createdAt: '2026-11-01T00:00:00.000Z', adminTools: false }];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url;
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ method, path, body });
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (method === 'GET' && path === '/v1/workspaces/o1/mcp-keys') return json({ mcpUrl: 'https://app.test/mcp', keys });
    if (method === 'GET' && path === '/v1/workspaces/o1/mcp-keys?all=1') return json({ mcpUrl: 'https://app.test/mcp', keys: [...keys, { id: 'k9', name: 'Bob laptop', hint: 'zzzz', createdBy: 'Bob', createdAt: '2026-11-02T00:00:00.000Z', adminTools: false }] });
    if (method === 'POST' && path === '/v1/workspaces/o1/mcp-keys') {
      const info = { id: 'k2', name: body.name || 'MCP key', hint: 'wxyz', createdBy: 'Ann', createdAt: '2026-11-30T00:00:00.000Z', adminTools: !!body.adminTools };
      keys = [info, ...keys];
      return json({ key: 'ffk_secretsecretwxyz', info }, 201);
    }
    if (method === 'DELETE' && path === '/v1/workspaces/o1/mcp-keys/k1') {
      keys = keys.filter((k) => k.id !== 'k1');
      return json({ ok: true });
    }
    return json({ error: { code: 'not_found', message: 'nope' } }, 404);
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const mount = (all = false, role: WorkspaceDTO['role'] = 'owner') => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RawMcp org={{ ...org, role }} all={all} /></QueryClientProvider>);

describe('Raw MCP connect', () => {
  it('shows the address and the keys, never a key itself', async () => {
    mount();
    const row = await screen.findByTestId('raw-mcp-key-k1');
    expect(row.textContent).toContain('Old runner');
    expect(row.textContent).toContain('ffk_…abcd');
    expect(row.textContent).toContain('never used');
    expect(screen.getByTestId('raw-mcp-url').textContent).toBe('https://app.test/mcp');
    expect(screen.getByTestId('raw-mcp-claude').textContent).toContain('Bearer <your key>');
  });

  it('generates a key, shown once and filled into the Claude Code and Codex commands, and lists it', async () => {
    mount();
    await screen.findByTestId('raw-mcp-key-k1');
    fireEvent.change(screen.getByTestId('raw-mcp-key-name'), { target: { value: 'CI runner' } });
    fireEvent.click(screen.getByTestId('raw-mcp-generate'));
    expect((await screen.findByTestId('raw-mcp-key')).textContent).toBe('ffk_secretsecretwxyz');
    expect(screen.getByTestId('raw-mcp-claude').textContent).toBe('claude mcp add --transport http freeflow https://app.test/mcp --header "Authorization: Bearer ffk_secretsecretwxyz"');
    expect(screen.getByTestId('raw-mcp-codex').textContent).toBe('export FREEFLOW_MCP_KEY=ffk_secretsecretwxyz\ncodex mcp add freeflow --url https://app.test/mcp --bearer-token-env-var FREEFLOW_MCP_KEY');
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ name: 'CI runner', adminTools: false });
    await screen.findByTestId('raw-mcp-key-k2');
    fireEvent.click(screen.getByTestId('raw-mcp-dismiss'));
    expect(screen.queryByTestId('raw-mcp-key')).toBeNull();
    expect(screen.getByTestId('raw-mcp-claude').textContent).not.toContain('ffk_');
  });

  it('deletes a key after confirming', async () => {
    mount();
    fireEvent.click(await screen.findByTestId('raw-mcp-delete-k1'));
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    fireEvent.click(await screen.findByTestId('raw-mcp-delete-confirm-k1-yes'));
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.path === '/v1/workspaces/o1/mcp-keys/k1')).toBe(true));
    expect(await screen.findByTestId('raw-mcp-keys-empty')).toBeTruthy();
  });

  it('lists only the person’s own keys, and every member’s for an admin', async () => {
    mount();
    await screen.findByTestId('raw-mcp-key-k1');
    expect(screen.queryByTestId('raw-mcp-key-k9')).toBeNull();
    expect(screen.getByTestId('card-raw-mcp').textContent).toContain('A key acts as you');
    cleanup();
    mount(true);
    expect((await screen.findByTestId('raw-mcp-key-k9')).textContent).toContain('by Bob');
    expect(screen.getByTestId('card-raw-mcp').textContent).toContain("every member's keys");
  });

  it('offers the admin tools to an owner or admin only, and marks such a key', async () => {
    mount(false, 'member');
    await screen.findByTestId('raw-mcp-key-k1');
    expect(screen.queryByTestId('raw-mcp-admin-tools')).toBeNull();
    cleanup();
    mount(false, 'admin');
    await screen.findByTestId('raw-mcp-key-k1');
    fireEvent.click(screen.getByTestId('raw-mcp-admin-tools'));
    fireEvent.click(screen.getByTestId('raw-mcp-generate'));
    await screen.findByTestId('raw-mcp-admin-badge-k2');
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ name: '', adminTools: true });
    expect((screen.getByTestId('raw-mcp-admin-tools') as HTMLInputElement).checked).toBe(false);
  });
});
