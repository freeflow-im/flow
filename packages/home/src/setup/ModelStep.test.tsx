import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WorkspaceDTO } from '@flow/shared';
import type { OrgModelsDTO } from '@flow/shared/assistant';
import { ModelStep } from './ModelStep';

const org = { id: 'o1', name: 'Acme', role: 'owner' } as WorkspaceDTO;
const none: OrgModelsDTO = { entries: [], defaultId: null, builtIn: false, keys: { anthropic: null, openai: null, openrouter: null, brave: null } };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function mount(models: OrgModelsDTO, post: (body: Record<string, unknown>) => Response) {
  const calls: Record<string, unknown>[] = [];
  vi.stubGlobal('fetch', vi.fn(async (path: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      calls.push(body);
      return post(body);
    }
    if (path === '/v1/workspaces/o1/assistant/models') return json(models);
    return json({}, 404);
  }));
  const onDone = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ModelStep org={org} stepOf="Step 3 of 7" onDone={onDone} onBack={null} />
    </QueryClientProvider>,
  );
  return { calls, onDone };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the Model step', () => {
  it('saves the chosen provider, model and key as the default, then goes on', async () => {
    const { calls, onDone } = mount(none, () => json({ ok: true, id: 'm1', models: none }));
    fireEvent.click(await screen.findByTestId('setup-model-provider-openai'));
    fireEvent.change(screen.getByTestId('setup-model-model'), { target: { value: 'gpt-6-luna' } });
    fireEvent.change(screen.getByTestId('setup-model-key'), { target: { value: ' sk-test-123 ' } });
    fireEvent.click(screen.getByTestId('setup-model-save'));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(calls).toEqual([{ provider: 'openai', model: 'gpt-6-luna', key: 'sk-test-123', makeDefault: true }]);
  });

  it('shows the provider’s answer when the key is refused, and stays', async () => {
    const { onDone } = mount(none, () => json({ error: { code: 'invalid', message: 'Anthropic refused that key.' } }, 400));
    fireEvent.change(await screen.findByTestId('setup-model-key'), { target: { value: 'sk-ant-bad' } });
    fireEvent.click(screen.getByTestId('setup-model-save'));
    expect((await screen.findByRole('alert')).textContent).toBe('Anthropic refused that key.');
    expect(onDone).not.toHaveBeenCalled();
  });

  it('needs a key unless one is saved, and can be skipped after an alert', async () => {
    const { onDone } = mount(none, () => json({}));
    expect((await screen.findByTestId('setup-model-save')).hasAttribute('disabled')).toBe(true);
    expect(screen.queryByTestId('setup-model-skip-alert')).toBeNull();
    fireEvent.click(screen.getByTestId('setup-model-skip'));
    expect(screen.getByTestId('setup-model-skip-alert').textContent).toContain('won’t answer');
    expect(onDone).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('setup-model-skip-cancel'));
    expect(screen.queryByTestId('setup-model-skip-alert')).toBeNull();
    fireEvent.click(screen.getByTestId('setup-model-skip'));
    fireEvent.click(screen.getByTestId('setup-model-skip-confirm'));
    expect(onDone).toHaveBeenCalled();
  });

  it('names the model the workspace already runs on', async () => {
    const ready: OrgModelsDTO = { ...none, entries: [{ id: 'a', provider: 'anthropic', model: 'claude-sonnet-5-5', label: 'Anthropic · Claude Sonnet 5.5', ready: true }], defaultId: 'a', keys: { ...none.keys, anthropic: '••••abcd' } };
    mount(ready, () => json({}));
    expect((await screen.findByTestId('setup-model-current')).textContent).toContain('Anthropic · Claude Sonnet 5.5');
    fireEvent.click(screen.getByTestId('setup-model-change'));
    expect(screen.getByTestId('setup-model-save').hasAttribute('disabled')).toBe(false);
  });
});
