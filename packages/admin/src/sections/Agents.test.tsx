// Agents (docs/specs/agents.md §2), against a fetch that answers the suite's API: shared agents from the roster with their
// sponsors, personal agents from the accounts with theirs, and removing a personal agent through its account.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AccountDTO, WorkspaceDTO, WorkspaceMemberDTO } from '@flow/shared';
import { Agents } from './Agents';

const org: WorkspaceDTO = {
  id: 'o1', slug: 'acme', name: 'Acme', createdBy: 'u-ann', createdAt: '2026-01-01T00:00:00.000Z', sidebarColor: 'violet', avatarUrl: null, googleSelfRegisterDomain: null, role: 'owner',
};
const member = (name: string, extra: Partial<WorkspaceMemberDTO> = {}): WorkspaceMemberDTO => ({
  userId: `u-${name.toLowerCase()}`, displayName: name, email: `${name.toLowerCase()}@example.com`, avatarUrl: null, statusEmoji: '', statusText: '', title: '',
  isAgent: false, isBot: false, sponsorId: null, privacyMode: false, role: 'member', joinedAt: '2026-01-01T00:00:00.000Z', ...extra,
});
const account = (name: string, extra: Partial<AccountDTO> = {}): AccountDTO => ({
  id: `a-${name.toLowerCase().replace(/\s+/g, '-')}`, principalId: `u-${name.toLowerCase()}`, organizationId: 'o1', address: `${name.toLowerCase()}@acme.freeflow.im`, displayName: name,
  role: 'member', kind: 'native', state: 'active', hosted: true, createdAt: '', ...extra,
});
const MODELS = { entries: [{ id: 'e-sonnet', provider: 'anthropic', model: 'claude-sonnet-5-5', label: 'Anthropic · Claude Sonnet 5.5', ready: true }, { id: 'e-luna', provider: 'openai', model: 'gpt-6-luna', label: 'OpenAI · Luna', ready: true }], defaultId: 'e-sonnet', builtIn: true, keys: { anthropic: '••••abcd', openai: '••••wxyz', openrouter: null, brave: null } };
let calls: { method: string; path: string; body?: unknown }[];
let accounts: AccountDTO[];

beforeEach(() => {
  calls = [];
  accounts = [
    account('Ann', { role: 'owner' }),
    account('Bob'),
    account('Omni', { sponsorId: 'u-ann', agentMode: 'shared', agentRuntime: 'hosted' }),
    account('Claude Desktop', { kind: 'personal_agent', address: null, hosted: false, sponsorId: 'u-bob', agentMode: 'personal' }),
    account('Ada', { kind: 'personal_agent', address: 'ada@acme.test', hosted: true, sponsorId: 'u-ann', agentMode: 'personal', agentRuntime: 'hosted' }),
    account('Cursor', { kind: 'personal_agent', address: null, hosted: false, sponsorId: 'u-ann', agentMode: 'personal', state: 'removed' }),
  ];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url;
    const method = init?.method ?? 'GET';
    calls.push({ method, path, body: init?.body && typeof init.body === 'string' ? JSON.parse(init.body) : undefined });
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if ((path.split('?')[0] ?? '').endsWith('/members')) return json({ members: [member('Ann', { role: 'owner' }), member('Bob'), member('Omni', { isAgent: true, sponsorId: 'u-ann', statusText: 'the team helper' }), member('Ada', { isAgent: true, sponsorId: 'u-ann', kind: 'personal_agent', agentRuntime: 'hosted' })] });
    if (path.includes('/mcp-keys')) return json({ mcpUrl: 'https://app.test/mcp', keys: [] });
    if (path.endsWith('/accounts')) return json({ accounts });
    if (path === '/v1/workspaces/o1/assistant/models' && method === 'GET') return json(MODELS);
    if (path.startsWith('/v1/workspaces/o1/assistant/models')) return json({ ok: true, models: { ...MODELS, defaultId: 'e-luna' } });
    if (path === '/v1/workspaces/o1/assistant/model') return json({ settings: { provider: method === 'PUT' ? 'anthropic' : 'default', builtIn: true, agents: false, anthropicModel: 'claude-sonnet-5-5', openaiModel: 'gpt-6.1-sol', openrouterModel: '', anthropicKey: method === 'PUT' ? '••••abcd' : null, openaiKey: null, openrouterKey: null, braveKey: null } });
    if (method === 'POST' && path.endsWith('/agents/hosted')) return json({ agent: { id: 'u-pip', accountId: 'a-pip', displayName: 'Pip', mode: 'shared', self: false }, definition: { name: 'Pip', instructions: 'Be brief.', updatedAt: '2026-11-11T00:00:00.000Z' } }, 201);
    if (path.endsWith('/agents/u-omni/definition')) return json({ definition: { name: 'Omni', instructions: method === 'PUT' ? 'Updated.' : 'Help the team.', updatedAt: null }, mayEdit: true });
    if (method === 'DELETE' && path.includes('/accounts/')) {
      accounts = accounts.map((a) => (path.endsWith(a.id) ? { ...a, state: 'removed' } : a));
      return json({ account: accounts.find((a) => path.endsWith(a.id)) });
    }
    return json({ ok: true });
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const mount = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}><Agents org={org} /></QueryClientProvider>);

describe('the Agents section', () => {
  it('lists shared agents with their sponsor, and personal agents with theirs, leaving removed ones out', async () => {
    mount();
    await screen.findByTestId('agent-Omni');
    expect(screen.getByTestId('agent-Omni').textContent).toContain('sponsored by Ann');
    await screen.findByTestId('personal-agent-a-claude-desktop');
    // A person's assistant is a member too, but it is listed once: as Ann's assistant, with its address and no Remove.
    expect(screen.queryByTestId('agent-Ada')).toBeNull();
    expect(screen.getByTestId('personal-agent-a-ada').textContent).toContain('hosted, private to Ann · ada@acme.test');
    expect(screen.queryByTestId('personal-agent-remove-a-ada')).toBeNull();
    expect(screen.getByTestId('personal-agent-a-claude-desktop').textContent).toContain('Claude Desktop');
    expect(screen.getByTestId('personal-agent-a-claude-desktop').textContent).toContain('personal agent of Bob');
    expect(screen.queryByTestId('personal-agent-a-cursor')).toBeNull();
    expect(screen.queryByTestId('personal-agents-empty')).toBeNull();
  });

  it('makes a hosted agent with a name and instructions, and edits a hosted agent’s instructions in place', async () => {
    mount();
    await screen.findByTestId('agent-Omni');
    expect(screen.getByTestId('agent-Omni').textContent).toContain('hosted here');
    // An admin's form starts on Shared (agents.md §1.3: the kind is chosen once, here).
    expect((screen.getByTestId('create-agent-shared') as HTMLInputElement).checked).toBe(true);
    fireEvent.change(screen.getByTestId('create-agent-name'), { target: { value: 'Pip' } });
    fireEvent.change(screen.getByTestId('create-agent-instructions'), { target: { value: 'Be brief.' } });
    fireEvent.click(screen.getByTestId('create-agent-make'));
    await screen.findByTestId('create-agent-made');
    expect(calls.find((c) => c.method === 'POST' && c.path === '/v1/workspaces/o1/agents/hosted')?.body).toEqual({ name: 'Pip', instructions: 'Be brief.' });
    fireEvent.click(screen.getByTestId('agent-instructions-Omni'));
    const text = (await screen.findByTestId('agent-instructions-text-Omni')) as HTMLTextAreaElement;
    await waitFor(() => expect(text.value).toBe('Help the team.'));
    fireEvent.change(text, { target: { value: 'Help the team briefly.' } });
    fireEvent.click(screen.getByTestId('agent-instructions-save-Omni'));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT' && c.path === '/v1/workspaces/o1/agents/u-omni/definition')).toBe(true));
    expect(calls.find((c) => c.method === 'PUT' && c.path.endsWith('/definition'))?.body).toEqual({ instructions: 'Help the team briefly.' });
  });

  it('lists the organization’s models with the default, adds one, and makes another the default (task #26)', async () => {
    mount();
    await screen.findByTestId('model-Anthropic · Claude Sonnet 5.5');
    expect(within(screen.getByTestId('model-Anthropic · Claude Sonnet 5.5')).getByTestId('model-default-badge')).toBeTruthy();
    fireEvent.click(screen.getByTestId('model-make-default-OpenAI · Luna'));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT' && c.path === '/v1/workspaces/o1/assistant/models/e-luna/default')).toBe(true));
    fireEvent.change(screen.getByTestId('model-add-provider'), { target: { value: 'openrouter' } });
    fireEvent.change(screen.getByTestId('model-add-model'), { target: { value: 'qwen/qwen3.8-max-0902' } });
    fireEvent.change(screen.getByTestId('model-add-key'), { target: { value: 'sk-or-test' } });
    fireEvent.click(screen.getByTestId('model-add-save'));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST' && c.path === '/v1/workspaces/o1/assistant/models')?.body).toEqual({ provider: 'openrouter', model: 'qwen/qwen3.8-max-0902', key: 'sk-or-test' }));
  });

  it('pins a hosted agent to one of the models from its editor (task #26)', async () => {
    mount();
    fireEvent.click(await screen.findByTestId('agent-instructions-Omni'));
    const pick = (await screen.findByTestId('agent-model-Omni')) as HTMLSelectElement;
    await waitFor(() => expect(pick.disabled).toBe(false));
    fireEvent.change(pick, { target: { value: 'e-luna' } });
    fireEvent.click(screen.getByTestId('agent-instructions-save-Omni'));
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT' && c.path.endsWith('/agents/u-omni/definition'))?.body).toEqual({ modelId: 'e-luna' }));
  });

  it('removes a personal agent through its account, after a confirmation', async () => {
    mount();
    fireEvent.click(await screen.findByTestId('personal-agent-remove-a-claude-desktop'));
    fireEvent.click(await screen.findByTestId('personal-agent-remove-confirm-a-claude-desktop-yes'));
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.path === '/v1/workspaces/o1/accounts/a-claude-desktop')).toBe(true));
    await waitFor(() => expect(screen.queryByTestId('personal-agent-a-claude-desktop')).toBeNull());
    // Claude Desktop is gone; Ann's assistant stays (it goes only with her).
    await waitFor(() => expect(screen.queryByTestId('personal-agent-a-claude-desktop')).toBeNull());
    expect(screen.getByTestId('personal-agent-a-ada')).toBeTruthy();
  });
});
