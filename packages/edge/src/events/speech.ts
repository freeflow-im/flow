// An agent's speech (shared/speech.ts, docs/specs/speech.md), as one account in one organization: what the `speak` tool
// and the HTTP routes (routes/events.ts) do. The text is split into parts and kept in the organization's Events object
// for the one person who hears it (the same rule as an alert: Org.alertRecipientOf). `speech.created` and
// `speech.stopped` go into the log for that person and are pushed to their suite-bar sockets. Each part's audio is made
// by OpenAI when the player asks for it (partAudio), with the server's own key; none is stored.
import {
  SPEECH_CREATED, SPEECH_DEFAULT_VOICE, SPEECH_MAX_CHARS, SPEECH_STOPPED, SPEECH_VOICES, activeSpeeches, speechSeconds, splitSpeech,
  type SpeechDTO, type SpeechStopReason, type SpeechStoppedDTO, type SpeechVoice,
} from '@flow/shared';
import type { Events } from './object';
import type { Org } from '../org/object';
import { ApiError, badRequest } from '../errors';

export interface SpeakInput {
  text: string;
  /** A few words for the chip; the text's start when absent. */
  title?: string;
  voice?: string;
  /** How to read it ("calm and warm", "fast, like a news reader"): the voice model's instructions. */
  style?: string;
}

export interface StartedSpeech { speechId: string; to: 'the person you are working for' | 'your owner'; parts: number; seconds: number }

export interface SpeechOps {
  /** Starts a speech for the person the rule picks; returns at once. A 403 `no_recipient` when there is no one. */
  speak(input: SpeakInput): Promise<StartedSpeech>;
  /** The caller's own speeches that still play, oldest first. */
  open(): Promise<SpeechDTO[]>;
  /** Stops one of the caller's speeches everywhere. False when it is not one of theirs (or it had stopped). */
  stop(speechId: string, reason?: SpeechStopReason): Promise<boolean>;
  /** One part of one of the caller's speeches, for the voice. Null when there is no such part for them. */
  part(speechId: string, n: number): Promise<{ text: string; voice: SpeechVoice; style: string | null } | null>;
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** The voice to use: one OpenAI has, else the default. */
export function speechVoice(v: unknown): SpeechVoice {
  const name = String(v ?? '').trim().toLowerCase();
  return (SPEECH_VOICES as readonly string[]).includes(name) ? (name as SpeechVoice) : SPEECH_DEFAULT_VOICE;
}

/** A speech's checked text and its event data; a 400 `bad_speech` the agent can act on. */
export function speechData(input: SpeakInput, now: number, from?: string): { data: SpeechDTO; parts: string[]; style: string | null } {
  const text = String(input.text ?? '').trim();
  if (!text) throw badRequest('bad_speech', 'speak needs some text to read.');
  if (text.length > SPEECH_MAX_CHARS) throw badRequest('bad_speech', `The text is ${text.length} characters; speak reads at most ${SPEECH_MAX_CHARS}. Split it, or read a summary.`);
  if (input.voice !== undefined && input.voice !== '' && !(SPEECH_VOICES as readonly string[]).includes(String(input.voice).trim().toLowerCase())) {
    throw badRequest('bad_speech', `voice is one of ${SPEECH_VOICES.join(', ')}.`);
  }
  const parts = splitSpeech(text);
  const partChars = parts.map((p) => p.length);
  const chars = partChars.reduce((a, b) => a + b, 0);
  const seconds = speechSeconds(chars);
  const title = clip((String(input.title ?? '').trim() || text.replace(/\s+/g, ' ')), 80);
  const style = String(input.style ?? '').trim().slice(0, 300) || null;
  return {
    parts,
    style,
    data: {
      speechId: crypto.randomUUID(),
      title,
      ...(from ? { from } : {}),
      voice: speechVoice(input.voice),
      parts: parts.length,
      partChars,
      chars,
      seconds,
      // Generous: the person may pause it (a page that may not play yet), and it plays on from where it was.
      endsAt: new Date(now + (seconds * 2 + 30 * 60) * 1000).toISOString(),
    },
  };
}

/**
 * The speech operations as `accountId` (the caller's account; a hosted turn's actor). `invokedBy` is the account whose
 * request started a shared agent's turn; `via` marks a personal agent at work; `speaker` names the assistant the turn runs
 * as, for the chip. Same as alertsAs.
 */
export function speechAs(
  events: DurableObjectStub<Events>, org: DurableObjectStub<Org>,
  opts: { accountId: string; organizationId: string; invokedBy?: string | null; via?: string | null; now?: () => number; speaker?: string; canSpeak?: boolean },
): SpeechOps {
  const now = opts.now ?? Date.now;
  const mine = async () => {
    const out = (await events.read({ before: 0, limit: 500, types: ['speech.*'], self: opts.accountId }, { accountId: opts.accountId, channelIds: [] })) as { events: { type: string; data: unknown }[] };
    return activeSpeeches([...out.events].reverse(), now());
  };
  return {
    speak: async (input) => {
      // No key on the server: said at once, so the agent can tell the person, rather than a chip that cannot play.
      if (opts.canSpeak === false) throw new ApiError(503, 'speech_unavailable', 'Speaking aloud is not set up on this server yet. Reply in text instead.');
      const to = (await org.alertRecipientOf(opts.accountId, opts.invokedBy ?? null)) as { accountId: string; agentName?: string } | null;
      if (!to) throw new ApiError(403, 'no_recipient', 'There is no one to speak to: an agent with no owner cannot speak. Post in a channel instead.');
      // The chip names who speaks: the agent, else the assistant the turn runs as (a person's own assistant runs as them).
      const { data, parts, style } = speechData(input, now(), to.agentName ?? opts.speaker);
      await events.saveSpeech({ id: data.speechId, listener: to.accountId, voice: data.voice, style, parts, createdAt: now() });
      await events.publish({
        type: SPEECH_CREATED, organizationId: opts.organizationId, actor: opts.accountId, audience: `account:${to.accountId}`, ts: new Date(now()).toISOString(), data,
        ...(opts.via ? { via: opts.via } : {}), ...(opts.invokedBy ? { invokedBy: opts.invokedBy } : {}),
      });
      const owner = to.accountId !== opts.accountId && to.accountId !== opts.invokedBy;
      return { speechId: data.speechId, to: owner ? 'your owner' : 'the person you are working for', parts: data.parts, seconds: data.seconds };
    },
    open: mine,
    stop: async (speechId, reason = 'stopped') => {
      if (!(await events.stopSpeech(speechId, opts.accountId))) return false;
      const data: SpeechStoppedDTO = { speechId, reason };
      await events.publish({ type: SPEECH_STOPPED, organizationId: opts.organizationId, actor: opts.accountId, audience: `account:${opts.accountId}`, ts: new Date(now()).toISOString(), data });
      return true;
    },
    part: async (speechId, n) => {
      const sp = await events.speech(speechId, opts.accountId);
      const text = sp?.parts[n];
      if (!sp || typeof text !== 'string') return null;
      return { text, voice: speechVoice(sp.voice), style: sp.style };
    },
  };
}

/** OpenAI's speech endpoint and model (docs/specs/speech.md §2: the server's key). */
export const OPENAI_SPEECH_URL = 'https://api.openai.com/v1/audio/speech';
export const SPEECH_MODEL = 'gpt-4o-mini-tts';

/**
 * One part's audio as MP3, streamed from OpenAI as it is made: the player starts while the rest comes. A 503
 * `speech_unavailable` without a key, a 502 when OpenAI refuses.
 */
export async function partAudio(apiKey: string | undefined, part: { text: string; voice: SpeechVoice; style: string | null }, fetcher: typeof fetch = fetch): Promise<Response> {
  if (!apiKey) throw new ApiError(503, 'speech_unavailable', 'Speech is not set up on this server.');
  const upstream = await fetcher(OPENAI_SPEECH_URL, {
    method: 'POST',
    headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({ model: SPEECH_MODEL, voice: part.voice, input: part.text, response_format: 'mp3', ...(part.style ? { instructions: part.style } : {}) }),
  });
  if (!upstream.ok || !upstream.body) {
    const why = await upstream.text().catch(() => '');
    console.error(`[speech] openai ${upstream.status}: ${why.slice(0, 300)}`);
    throw new ApiError(502, 'speech_failed', 'The voice could not be made just now.');
  }
  return new Response(upstream.body, {
    headers: { 'content-type': 'audio/mpeg', 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff' },
  });
}
