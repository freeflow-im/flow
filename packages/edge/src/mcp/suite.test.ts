// The suite's /mcp server (docs/specs/suite-mcp.md §3): it says it is FreeFlow, lists Docs' tools as the plugin describes
// them by the token's scopes, and runs them in the Docs object (here a stand-in that records the calls).
import { describe, expect, it } from 'vitest';
import { TOOL_DEFINITIONS } from '@flow/shared/tools';
import { handleSuiteMcp, type DocsPort, type SuiteDeps } from './suite.ts';
import { toolsFor } from '../registry';
import { adminOf } from './contexts.ts';

const calls: { name: string; args: Record<string, unknown> }[] = [];
const docs = (pdf = false): DocsPort => ({
  pdf,
  call: async (name, args) => {
    calls.push({ name, args });
    return { content: [{ type: 'text', text: `ran ${name}` }], structuredContent: { ran: name } };
  },
  importFile: async () => ({ file: {}, warnings: [] }),
});

type Tool = { name: string; description?: string; inputSchema?: unknown; annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean } };
async function rpc(scope: string, method: string, params: Record<string, unknown> = {}, deps: SuiteDeps = { docs: docs() }, endpoint = '/mcp') {
  const req = new Request(`https://app.test${endpoint}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-11-25' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const res = await handleSuiteMcp(req, { userId: 'u1', email: 'u1@test', orgId: 'o1', scope, endpoint, origin: 'https://app.test' }, deps);
  return (await res.json()) as { result?: { tools?: Tool[]; content?: { type: string; text: string }[]; structuredContent?: unknown; isError?: boolean; instructions?: string; serverInfo?: { name: string; title?: string } } };
}
const names = async (scope: string, deps?: SuiteDeps) => ((await rpc(scope, 'tools/list', {}, deps)).result?.tools ?? []).map((t) => t.name);

describe('the suite’s /mcp server', () => {
  it('says it is FreeFlow, with the suite’s instructions and Docs’ section', async () => {
    const init = await rpc('files:read', 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
    expect(init.result?.serverInfo).toMatchObject({ name: 'freeflow', title: 'FreeFlow' });
    expect(init.result?.instructions).toMatch(/^FreeFlow:/);
    expect(init.result?.instructions).toMatch(/\nDocs:/);
    expect(init.result?.instructions).not.toMatch(/MCP Docs/);
  }, 60_000);

  it('lists Docs’ tools by the token’s scopes, as the registry gives them', async () => {
    const want = (scopes: string[]) => toolsFor('mcp', { scopes }).filter((t) => t.definition.app === 'docs' && t.definition.name !== 'export_pdf').map((t) => t.definition.name).sort();
    expect((await names('files:read')).sort()).toEqual(want(['files:read']));
    expect((await names('files:read files:write')).sort()).toEqual(want(['files:read', 'files:write']));
    expect(await names('files:read')).not.toContain('write_range');
    expect(await names('mail:read')).toEqual([]);
    expect(await names('files:read files:write', {})).toEqual([]);
    expect(await names('files:write', { docs: docs(true) })).toContain('export_pdf');
  }, 60_000);

  it('describes each Docs tool as its definition does, annotations included', async () => {
    const tools = (await rpc('files:read files:write', 'tools/list')).result!.tools!;
    for (const t of tools) {
      const def = TOOL_DEFINITIONS.find((d) => d.name === t.name && d.doors.includes('mcp'))!;
      expect(t.description, t.name).toBe(def.description);
    }
    expect(tools.find((t) => t.name === 'read_doc')?.annotations?.readOnlyHint).toBe(true);
    expect(tools.find((t) => t.name === 'delete_file')?.annotations?.destructiveHint).toBe(true);
  }, 60_000);

  it('runs a Docs tool in the Docs object, and refuses one the scopes do not allow', async () => {
    calls.length = 0;
    const r = await rpc('files:read', 'tools/call', { name: 'read_doc', arguments: { doc_id: 'd1' } });
    expect(r.result?.content?.[0]?.text).toBe('ran read_doc');
    expect(calls).toEqual([{ name: 'read_doc', args: { doc_id: 'd1' } }]);
    const no = await rpc('files:read', 'tools/call', { name: 'write_range', arguments: { range: 'A1', values: [['x']] } });
    expect(no.result?.isError ?? true).toBe(true);
    expect(calls).toHaveLength(1);
  }, 60_000);

  it('answers server/discover (2026-07-28) as FreeFlow, and 404 for a version that is not one', async () => {
    const d = await rpc('files:read', 'server/discover', { _meta: {} });
    expect(JSON.stringify(d)).toMatch(/"name":"freeflow"/);
    const req = new Request('https://app.test/mcp/v9', { method: 'POST', body: '{}' });
    expect((await handleSuiteMcp(req, { userId: 'u1', email: 'u1@test', orgId: 'o1', scope: 'files:read', endpoint: '/mcp/v9', origin: 'https://app.test' }, {})).status).toBe(404);
  }, 60_000);

  it('lists Chat’s tools by chat:read and chat:write where it has an agent, and passes a picture on as one', async () => {
    const seen: { tool: string; input: Record<string, unknown> }[] = [];
    const chat = { chat: async (tool: string, input: Record<string, unknown>) => { seen.push({ tool, input }); return tool === 'read_chat_file' ? { name: 'a.png', type: 'image/png', size: 3, base64: 'AAAA' } : { channels: [] }; } };
    const CHAT = ['list_channels', 'list_members', 'read_messages', 'search_messages', 'read_chat_file', 'send_message', 'react', 'create_channel', 'invite_to_channel'];
    expect((await names('chat:read', { chat })).sort()).toEqual(['list_channels', 'list_members', 'read_chat_file', 'read_messages', 'search_messages']);
    expect((await names('chat:read chat:write', { chat })).sort()).toEqual([...CHAT].sort());
    expect(await names('chat:read chat:write', {})).toEqual([]);
    const init = await rpc('chat:read', 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } }, { chat });
    expect(init.result?.instructions).toMatch(/\nChat:/);
    const pic = await rpc('chat:read', 'tools/call', { name: 'read_chat_file', arguments: { fileId: 'f1' } }, { chat });
    expect(pic.result?.content?.[0]).toMatchObject({ type: 'image', mimeType: 'image/png' });
    expect(seen).toEqual([{ tool: 'read_chat_file', input: { fileId: 'f1' } }]);
  }, 60_000);

  it('lists Meet’s tools by meet:read and meet:write', async () => {
    const meet = { meet: async () => ({}) };
    expect(await names('meet:read', { meet })).toEqual(['list_live_meetings']);
    expect((await names('meet:read meet:write', { meet })).sort()).toEqual(['create_meeting', 'list_live_meetings', 'save_meeting_notes']);
    expect(await names('meet:read meet:write', {})).toEqual([]);
  }, 60_000);

  it('lists the admin tools only with an admin context, and runs them through it (agents.md §1.4)', async () => {
    const seen: string[] = [];
    const admin = { organizationId: 'o1', call: async (method: string, path: string) => { seen.push(`${method} ${path}`); return { members: [] }; } };
    expect(await names('admin:tools', {})).toEqual([]);
    const listed = await names('admin:tools', { admin });
    expect(listed).toContain('admin_list_members');
    expect(listed).toContain('admin_remove_member');
    const init = await rpc('admin:tools', 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } }, { admin });
    expect(init.result?.instructions).toMatch(/\nAdmin:/);
    const r = await rpc('admin:tools', 'tools/call', { name: 'admin_list_members', arguments: {} }, { admin });
    expect(r.result?.isError).toBeFalsy();
    expect(seen).toEqual(['GET /v1/workspaces/o1/members?all=1']);
    // A removal waits for the person's yes.
    const no = await rpc('admin:tools', 'tools/call', { name: 'admin_remove_member', arguments: { user_id: 'u2' } }, { admin });
    expect(no.result?.isError).toBe(true);
    expect(seen).toHaveLength(1);
  }, 60_000);

  it('makes the admin context only for a personal agent granted admin:tools whose person is an owner or admin', async () => {
    const base = { userId: 'u1', email: 'u1@test', orgId: 'o1', scope: 'admin:tools', endpoint: '/mcp', origin: 'https://app.test', agentMode: 'personal' as const, via: 'agent-1' };
    const as = (role: string) => async () => ({ user: null, token: null, authKind: null, ip: '', organizationId: 'o1', account: { role } }) as never;
    const fetch = () => async () => new Response('{}');
    expect(await adminOf(base, as('owner'), fetch)).toMatchObject({ organizationId: 'o1' });
    expect(await adminOf(base, as('admin'), fetch)).toBeDefined();
    expect(await adminOf(base, as('member'), fetch)).toBeUndefined();
    expect(await adminOf({ ...base, scope: 'files:read' }, as('owner'), fetch)).toBeUndefined();
    expect(await adminOf({ ...base, agentMode: 'shared', via: null }, as('owner'), fetch)).toBeUndefined();
  });

  it('makes the admin context for a static MCP key granted admin:tools, acting as the person with no agent, while they are an owner or admin', async () => {
    const key = { userId: 'u1', email: 'u1@test', orgId: 'o1', scope: 'files:read admin:tools', endpoint: '/mcp', origin: 'https://app.test', agentMode: null, via: null, mcpKey: true };
    const as = (role: string) => async () => ({ user: null, token: null, authKind: null, ip: '', organizationId: 'o1', account: { role } }) as never;
    const acted: unknown[] = [];
    const fetch = () => async (_req: Request, actAs: unknown) => { acted.push(actAs); return new Response('{}'); };
    const ctx = await adminOf(key, as('admin'), fetch);
    expect(ctx).toBeDefined();
    await ctx!.call('GET', '/members').catch(() => undefined);
    expect(acted).toEqual([{ userId: 'u1', via: null }]);
    expect(await adminOf(key, as('member'), fetch)).toBeUndefined();
    expect(await adminOf({ ...key, scope: 'files:read' }, as('owner'), fetch)).toBeUndefined();
    expect(await adminOf({ ...key, mcpKey: false }, as('owner'), fetch)).toBeUndefined();
  });
});
