// An agent's speech (shared/speech.ts, docs/specs/speech.md), the server's half: speak keeps the text in parts for the one
// person the Org object picks and pushes `speech.created` to them; only that person reads its parts; stopping is pushed
// too; the speak tool's checks; and a part's audio is OpenAI's stream, with the server's key.
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { splitSpeech, SPEECH_FIRST_PART_CHARS, SPEECH_PART_MAX_CHARS, type SpeechFrame } from '@flow/shared';
import { Events } from './object';
import { alertsAs } from './alerts';
import { OPENAI_SPEECH_URL, partAudio, speechAs } from './speech';
import { ALERT_TOOLS, EventToolError } from './eventTools';

function sqlite() {
  const db = new DatabaseSync(':memory:');
  return {
    exec(query: string, ...args: unknown[]) {
      const stmt = db.prepare(query);
      const rows = stmt.columns().length ? stmt.all(...(args as never[])) : (stmt.run(...(args as never[])), []);
      return { toArray: () => rows as Record<string, unknown>[] };
    },
  };
}

const ORG = 'org-1';
const ANN = 'acct-ann';
const CAL = 'acct-cal';
const BOT = 'acct-bot';

function harness() {
  const pushed: { accountId: string; frame: SpeechFrame }[] = [];
  const pending: Promise<unknown>[] = [];
  const org = {
    alertRecipientOf: async (accountId: string, invokedBy: string | null) =>
      accountId === BOT ? { accountId: invokedBy ?? ANN, agentName: 'Helper' } : accountId === 'acct-orphan' ? null : { accountId },
    pushAlert: async (accountId: string, frame: SpeechFrame) => { pushed.push({ accountId, frame }); return 1; },
    pokeSubscription: async () => 0,
  };
  const env = { ORG: { idFromName: (n: string) => n, get: () => org } };
  const storage = { sql: sqlite(), transactionSync: <T>(fn: () => T) => fn(), getAlarm: async () => 1, setAlarm: async () => undefined };
  const events = new Events({ storage, waitUntil: (p: Promise<unknown>) => { pending.push(p); } } as never, env as never);
  let now = Date.parse('2026-12-03T18:00:00Z');
  const opts = (accountId: string, invokedBy?: string) => ({ accountId, organizationId: ORG, ...(invokedBy ? { invokedBy } : {}), now: () => now });
  return {
    events, pushed,
    speech: (accountId: string, invokedBy?: string) => speechAs(events as never, org as never, opts(accountId, invokedBy)),
    alerts: (accountId: string, invokedBy?: string) => alertsAs(events as never, org as never, opts(accountId, invokedBy)),
    settle: () => Promise.all(pending),
    later: (ms: number) => { now += ms; },
  };
}

const EMAIL = ['Hi Scott,', 'Here are the numbers for the quarter. Revenue is up. Costs are down. '.repeat(40), 'Thanks, Dana'].join('\n\n');

describe('splitting text for the voice', () => {
  it('starts with a short part, keeps every part under the cap, and loses no words', () => {
    const parts = splitSpeech(EMAIL);
    expect(parts.length).toBeGreaterThan(2);
    expect(parts[0]!.length).toBeLessThanOrEqual(SPEECH_FIRST_PART_CHARS);
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(SPEECH_PART_MAX_CHARS);
    const words = (s: string) => s.split(/\s+/).filter(Boolean);
    expect(words(parts.join(' '))).toEqual(words(EMAIL));
  });

  it('cuts one very long sentence at spaces', () => {
    const long = 'word '.repeat(1000).trim();
    const parts = splitSpeech(long);
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(SPEECH_PART_MAX_CHARS);
    expect(parts.join(' ').split(' ')).toHaveLength(1000);
  });

  it('has no parts for blank text', () => {
    expect(splitSpeech('  \n\n ')).toEqual([]);
  });
});

describe('a speech', () => {
  it('is pushed to the one person, without its text, and only they read its parts', async () => {
    const h = harness();
    const started = await h.speech(BOT, CAL).speak({ text: EMAIL, title: 'Email from Dana', voice: 'nova' });
    expect(started).toMatchObject({ to: 'the person you are working for' });
    expect(started.parts).toBe(splitSpeech(EMAIL).length);
    await h.settle();
    expect(h.pushed).toHaveLength(1);
    expect(h.pushed[0]!.accountId).toBe(CAL);
    expect(h.pushed[0]!.frame).toMatchObject({ op: 'speech', type: 'speech.created', data: { speechId: started.speechId, title: 'Email from Dana', from: 'Helper', voice: 'nova' } });
    expect(JSON.stringify(h.pushed[0]!.frame)).not.toContain('Revenue');
    expect(await h.speech(CAL).part(started.speechId, 0)).toMatchObject({ text: splitSpeech(EMAIL)[0], voice: 'nova' });
    expect(await h.speech(ANN).part(started.speechId, 0)).toBeNull();
    expect(await h.speech(CAL).part(started.speechId, started.parts)).toBeNull();
  });

  it("names the assistant the turn runs as when the speaker is the person's own assistant", async () => {
    const h = harness();
    const own = speechAs(h.events as never, { alertRecipientOf: async (id: string) => ({ accountId: id }) } as never, { accountId: CAL, organizationId: ORG, speaker: 'Cal’s assistant' });
    await own.speak({ text: 'Hello.' });
    expect((await h.speech(CAL).open())[0]!.from).toBe('Cal’s assistant');
  });

  it('plays until it is stopped, and stopping is pushed and happens once', async () => {
    const h = harness();
    const a = await h.speech(BOT, CAL).speak({ text: 'One.' });
    const b = await h.speech(BOT, CAL).speak({ text: 'Two.' });
    expect((await h.speech(CAL).open()).map((s) => s.speechId)).toEqual([a.speechId, b.speechId]);
    expect(await h.speech(ANN).stop(a.speechId)).toBe(false);
    expect(await h.speech(CAL).stop(a.speechId, 'finished')).toBe(true);
    expect(await h.speech(CAL).stop(a.speechId)).toBe(false);
    expect((await h.speech(CAL).open()).map((s) => s.speechId)).toEqual([b.speechId]);
    await h.settle();
    expect(h.pushed.at(-1)!.frame).toMatchObject({ op: 'speech', type: 'speech.stopped', data: { speechId: a.speechId, reason: 'finished' } });
    // Kept seven days, then the retention pass removes the text.
    h.later(8 * 86_400_000);
    (h.events as unknown as { core: { retain(now: number): unknown } }).core.retain(Date.parse('2026-12-11T19:00:00Z'));
    expect(await h.speech(CAL).part(b.speechId, 0)).toBeNull();
  });

  it('says at once when the server has no key to make the voice', async () => {
    const h = harness();
    const off = speechAs(h.events as never, { alertRecipientOf: async (id: string) => ({ accountId: id }) } as never, { accountId: CAL, organizationId: ORG, canSpeak: false });
    await expect(off.speak({ text: 'Hello.' })).rejects.toMatchObject({ statusCode: 503, code: 'speech_unavailable' });
    expect(await h.speech(CAL).open()).toEqual([]);
  });

  it('refuses no text, too much text, an unknown voice, and an agent with no one to speak to', async () => {
    const h = harness();
    await expect(h.speech(BOT).speak({ text: '   ' })).rejects.toMatchObject({ code: 'bad_speech' });
    await expect(h.speech(BOT).speak({ text: 'x'.repeat(60_001) })).rejects.toMatchObject({ code: 'bad_speech' });
    await expect(h.speech(BOT).speak({ text: 'Hi', voice: 'robot' })).rejects.toMatchObject({ code: 'bad_speech' });
    await expect(h.speech('acct-orphan').speak({ text: 'Hi' })).rejects.toMatchObject({ code: 'no_recipient' });
  });
});

describe('the speak tool', () => {
  const tool = ALERT_TOOLS.find((t) => t.name === 'speak')!;

  it('starts a speech and returns at once', async () => {
    const h = harness();
    const out = await tool.run({ alerts: h.alerts(BOT, CAL) }, { text: EMAIL, title: 'Email' }) as { speech: { speechId: string }; note: string };
    expect(out.speech.speechId).toBeTruthy();
    expect(out.note).toMatch(/^Speaking to the person you are working for now/);
  });

  it("gives the agent a refusal it can act on", async () => {
    const h = harness();
    await expect(tool.run({ alerts: h.alerts(BOT, CAL) }, { text: 'Hi', voice: 'robot' })).rejects.toBeInstanceOf(EventToolError);
  });
});

describe("a part's audio", () => {
  it("is OpenAI's MP3 stream, made with the server's key", async () => {
    let sent: { url: string; init: RequestInit } | null = null;
    const fake = (async (url: string, init: RequestInit) => {
      sent = { url, init };
      return new Response('MP3BYTES', { status: 200, headers: { 'content-type': 'audio/mpeg' } });
    }) as unknown as typeof fetch;
    const res = await partAudio('sk-test', { text: 'Hello there.', voice: 'nova', style: 'calm' }, fake);
    expect(res.headers.get('content-type')).toBe('audio/mpeg');
    expect(await res.text()).toBe('MP3BYTES');
    expect(sent!.url).toBe(OPENAI_SPEECH_URL);
    expect((sent!.init.headers as Record<string, string>).authorization).toBe('Bearer sk-test');
    expect(JSON.parse(String(sent!.init.body))).toEqual({ model: 'gpt-4o-mini-tts', voice: 'nova', input: 'Hello there.', response_format: 'mp3', instructions: 'calm' });
  });

  it('says speech is not set up without a key, and fails cleanly when OpenAI refuses', async () => {
    await expect(partAudio(undefined, { text: 'Hi', voice: 'coral', style: null })).rejects.toMatchObject({ statusCode: 503, code: 'speech_unavailable' });
    const refusing = (async () => new Response('nope', { status: 429 })) as unknown as typeof fetch;
    await expect(partAudio('sk-test', { text: 'Hi', voice: 'coral', style: null }, refusing)).rejects.toMatchObject({ statusCode: 502, code: 'speech_failed' });
  });
});
