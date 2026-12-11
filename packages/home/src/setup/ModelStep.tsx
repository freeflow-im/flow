// The Model step (docs/specs/onboarding.md §1), for owners and admins: the model every agent in the workspace runs on,
// on the workspace's own API key from Anthropic, OpenAI or OpenRouter. The key is checked with the provider before it is
// saved; the model it names becomes the workspace's default, as in Admin › Agents, where it can be changed later.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { WorkspaceDTO } from '@flow/shared';
import {
  ANTHROPIC_MODELS,
  DEFAULT_ANTHROPIC_MODEL,
  DEFAULT_OPENAI_MODEL,
  DEFAULT_OPENROUTER_MODEL,
  OPENAI_MODELS,
  OPENROUTER_MODELS,
  type KeyProvider,
} from '@flow/shared/assistant';
import { adminAddress } from '@flow/shared/addresses';
import { modelReady, setupApi } from './api';
import { ErrorText, input, lead, PrimaryButton, SecondaryButton, SideCard, StepHeading, TextButton } from './ui';

/** The providers a key can come from, as the step offers them. */
export const KEY_PROVIDERS: { id: KeyProvider; name: string; hint: string; placeholder: string; keysUrl: string }[] = [
  { id: 'anthropic', name: 'Anthropic', hint: 'Claude models', placeholder: 'sk-ant-…', keysUrl: 'https://console.anthropic.com/settings/keys' },
  { id: 'openai', name: 'OpenAI', hint: 'GPT models', placeholder: 'sk-…', keysUrl: 'https://platform.openai.com/api-keys' },
  { id: 'openrouter', name: 'OpenRouter', hint: 'Models from many labs', placeholder: 'sk-or-…', keysUrl: 'https://openrouter.ai/settings/keys' },
];

const DEFAULT_MODEL: Record<KeyProvider, string> = { anthropic: DEFAULT_ANTHROPIC_MODEL, openai: DEFAULT_OPENAI_MODEL, openrouter: DEFAULT_OPENROUTER_MODEL };

export function ModelStep({ org, stepOf, onDone, onBack }: { org: WorkspaceDTO; stepOf: string; onDone: () => void; onBack: (() => void) | null }) {
  const qc = useQueryClient();
  const models = useQuery({ queryKey: ['setup', 'models', org.id], queryFn: () => setupApi.models(org.id) });
  const [provider, setProvider] = useState<KeyProvider>('anthropic');
  const [model, setModel] = useState<string>(DEFAULT_MODEL.anthropic);
  const [key, setKey] = useState('');
  const [changing, setChanging] = useState(false);
  const [skipping, setSkipping] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const ready = modelReady(models.data ?? null);
  const current = models.data?.entries.find((e) => e.id === models.data?.defaultId) ?? null;
  const savedKey = models.data?.keys[provider] ?? null;
  const chosen = KEY_PROVIDERS.find((p) => p.id === provider)!;
  const showForm = changing || !current?.ready;

  const pick = (p: KeyProvider) => {
    setProvider(p);
    setModel(DEFAULT_MODEL[p]);
    setKey('');
    setError(null);
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const next = await setupApi.addModel(org.id, { provider, model: model.trim(), ...(key.trim() ? { key: key.trim() } : {}), makeDefault: true });
      qc.setQueryData(['setup', 'models', org.id], next);
      await qc.invalidateQueries({ queryKey: ['setup', 'model', org.id] });
      onDone();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  return (
    <>
      <section className="flex min-w-0 flex-[999_1_520px] flex-col gap-6">
        <StepHeading stepOf={stepOf} title="Choose the model your agents run on">
          <p className={lead}>Your Chief of Staff, Omni and every other agent in this workspace think with an AI model. Add an API key from Anthropic, OpenAI or OpenRouter. The provider bills you for what your agents use.</p>
        </StepHeading>

        {models.isLoading && <p className="m-0 text-sm text-muted">Loading…</p>}

        {current?.ready && !changing && (
          <div className="flex max-w-[600px] flex-col gap-4 rounded-xl border border-hairline bg-white p-4" data-testid="setup-model-current">
            <p className="m-0 text-[15px]">Your agents run on <b>{current.label}</b>.</p>
            <div className="flex flex-wrap items-center gap-5">
              <PrimaryButton onClick={onDone} testid="setup-model-continue">Continue</PrimaryButton>
              <TextButton onClick={() => setChanging(true)} testid="setup-model-change">Use a different key</TextButton>
              {onBack && <TextButton onClick={onBack}>Back</TextButton>}
            </div>
          </div>
        )}

        {models.data && showForm && (
          <form
            className="flex max-w-[600px] flex-col gap-5"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <fieldset className="m-0 grid grid-cols-1 gap-3 border-0 p-0 sm:grid-cols-3">
              <legend className="mb-2 text-sm font-semibold">Provider</legend>
              {KEY_PROVIDERS.map((p) => (
                <label
                  key={p.id}
                  className={`flex cursor-pointer flex-col gap-1 rounded-xl border bg-white p-4 ${provider === p.id ? 'border-primary ring-2 ring-primary/20' : 'border-hairline hover:border-border'}`}
                  data-testid={`setup-model-provider-${p.id}`}
                >
                  <input type="radio" name="provider" value={p.id} aria-label={p.name} checked={provider === p.id} onChange={() => pick(p.id)} className="sr-only" />
                  <span className="font-semibold">{p.name}</span>
                  <span className="text-sm text-muted">{p.hint}</span>
                </label>
              ))}
            </fieldset>

            <div className="flex flex-col gap-2">
              <label htmlFor="setup-model-model" className="text-sm font-semibold">Model</label>
              {provider === 'openrouter' ? (
                <>
                  <input id="setup-model-model" className={input} value={model} onChange={(e) => setModel(e.target.value)} list="setup-openrouter-models" spellCheck={false} autoComplete="off" data-testid="setup-model-model" />
                  <datalist id="setup-openrouter-models">
                    {OPENROUTER_MODELS.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </datalist>
                  <span className="text-xs text-muted">Any OpenRouter model that can use tools, as author/model.</span>
                </>
              ) : (
                <select id="setup-model-model" className={input} value={model} onChange={(e) => setModel(e.target.value)} data-testid="setup-model-model">
                  {(provider === 'anthropic' ? ANTHROPIC_MODELS : OPENAI_MODELS).map((m) => (
                    <option key={m.id} value={m.id}>{m.name} — {m.hint}</option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex flex-col gap-2">
              <label htmlFor="setup-model-key" className="text-sm font-semibold">{chosen.name} API key</label>
              <input
                id="setup-model-key"
                type="password"
                className={input}
                value={key}
                onChange={(e) => setKey(e.target.value)}
                placeholder={savedKey ? `Saved key ${savedKey}` : chosen.placeholder}
                spellCheck={false}
                autoComplete="off"
                data-testid="setup-model-key"
              />
              <span className="text-xs text-muted">
                {savedKey ? 'Leave it empty to keep the saved key. ' : ''}
                <a href={chosen.keysUrl} target="_blank" rel="noreferrer" className="font-medium text-primary-deep underline">Get a key from {chosen.name}</a>
              </span>
            </div>

            <ErrorText error={error} />
            <div className="flex flex-wrap items-center gap-5">
              <PrimaryButton type="submit" disabled={busy || !model.trim() || (!key.trim() && !savedKey)} testid="setup-model-save">
                {busy ? 'Checking the key…' : 'Save and continue'}
              </PrimaryButton>
              {changing ? (
                <TextButton onClick={() => setChanging(false)}>Cancel</TextButton>
              ) : (
                !skipping && <TextButton onClick={() => setSkipping(true)} testid="setup-model-skip">Skip</TextButton>
              )}
              {onBack && !changing && !skipping && <TextButton onClick={onBack}>Back</TextButton>}
            </div>
            {skipping && !changing && <SkipAlert ready={ready} onSkip={onDone} onCancel={() => setSkipping(false)} />}
          </form>
        )}

        {models.isError && <ErrorText error={models.error} />}
      </section>

      <SideCard label="About API keys">
        <h2 className="m-0 text-[15px] font-semibold">About API keys</h2>
        <ul className="m-0 flex flex-col gap-3 pl-[18px] text-sm leading-relaxed text-ink-soft">
          <li>FreeFlow checks the key with the provider before saving it.</li>
          <li>The key is stored sealed. After saving, only its last four characters are shown.</li>
          <li>The whole workspace shares this model. Admins can add more models, or give one agent its own, in Admin › Agents.</li>
        </ul>
      </SideCard>
    </>
  );
}

/** What skipping the step means, said before the person goes on without a model. */
function SkipAlert({ ready, onSkip, onCancel }: { ready: boolean | null; onSkip: () => void; onCancel: () => void }) {
  return (
    <div role="alert" className="flex flex-col gap-3 rounded-xl border border-warn-border bg-warn-bg p-4 text-sm leading-relaxed text-ink" data-testid="setup-model-skip-alert">
      <p className="m-0">
        <b>You can use FreeFlow without a model.</b> Chat, Mail, Calendar, Docs and Meet all work.{' '}
        {ready
          ? 'Your agents will use FreeFlow’s built-in model until you add your own key.'
          : 'Your agents, like the Chief of Staff and Omni, won’t answer until the workspace has a model.'}
      </p>
      <p className="m-0">
        You can add a key later in <a href={adminAddress('agents')} className="font-medium text-primary-deep underline">Admin › Agents</a>.
      </p>
      <div className="flex flex-wrap items-center gap-5">
        <SecondaryButton onClick={onSkip} testid="setup-model-skip-confirm">Skip anyway</SecondaryButton>
        <TextButton onClick={onCancel} testid="setup-model-skip-cancel">Cancel</TextButton>
      </div>
    </div>
  );
}
