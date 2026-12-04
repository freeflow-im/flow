// An agent's speech (docs/specs/speech.md): the `speak` tool's text read aloud to the person the agent works for, in the
// suite bar's player. The server keeps the text split into parts and makes each part's audio (OpenAI) only when the
// player asks for it. Like an alert, a speech is for one person: `speech.created` when it starts, `speech.stopped` when
// that person stops it or the player reaches the end, both pushed to the person's suite-bar sockets.

export const SPEECH_CREATED = 'speech.created';
export const SPEECH_STOPPED = 'speech.stopped';

/** The most text one speech reads (about an hour of audio). */
export const SPEECH_MAX_CHARS = 60_000;
/** The first part is short, so sound starts fast; the rest are about this long, and never longer than the cap. */
export const SPEECH_FIRST_PART_CHARS = 200;
export const SPEECH_PART_CHARS = 1_200;
export const SPEECH_PART_MAX_CHARS = 2_000;
/** About how fast the voices read, for the progress the chip shows. */
export const SPEECH_CHARS_PER_SECOND = 15;

/** The voices of OpenAI's `gpt-4o-mini-tts`; `coral` when none is named. */
export const SPEECH_VOICES = ['alloy', 'ash', 'ballad', 'coral', 'echo', 'fable', 'nova', 'onyx', 'sage', 'shimmer', 'verse'] as const;
export type SpeechVoice = (typeof SPEECH_VOICES)[number];
export const SPEECH_DEFAULT_VOICE: SpeechVoice = 'coral';

/** `speech.created`'s data: what the player and the chip need. The text is not in it (it stays on the server). */
export interface SpeechDTO {
  speechId: string;
  /** A few words for the chip: "Q4 planning email". */
  title: string;
  /** The agent's name, for the chip. */
  from?: string;
  voice: SpeechVoice;
  /** How many parts the player fetches, 0 to parts − 1. */
  parts: number;
  /** Each part's length in characters, for progress. */
  partChars: number[];
  chars: number;
  /** About how long it reads, in seconds. */
  seconds: number;
  /** After this (ISO) it no longer counts as playing, even if nobody stopped it. */
  endsAt: string;
}

export type SpeechStopReason = 'stopped' | 'finished';

/** `speech.stopped`'s data. */
export interface SpeechStoppedDTO { speechId: string; reason: SpeechStopReason }

/** The server's frame on a suite-bar socket: one speech event, as the log has it. */
export interface SpeechFrame { op: 'speech'; type: typeof SPEECH_CREATED | typeof SPEECH_STOPPED; seq: number; data: SpeechDTO | SpeechStoppedDTO }

/** About how long `chars` characters take to read, in whole seconds (at least 1). */
export function speechSeconds(chars: number): number {
  return Math.max(1, Math.round(chars / SPEECH_CHARS_PER_SECOND));
}

/** Cuts one piece longer than `max` at spaces (or anywhere, for a run with none). */
function hardSplit(piece: string, max: number): string[] {
  const out: string[] = [];
  let rest = piece;
  while (rest.length > max) {
    const space = rest.lastIndexOf(' ', max);
    const at = space > max / 2 ? space : max;
    out.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest) out.push(rest);
  return out;
}

/**
 * The text in parts for the voice: at paragraph and sentence breaks, the first part about SPEECH_FIRST_PART_CHARS so
 * the sound starts fast, the others about SPEECH_PART_CHARS, none over SPEECH_PART_MAX_CHARS. Empty text has no parts.
 */
export function splitSpeech(text: string): string[] {
  const paragraphs = text.replace(/\r\n?/g, '\n').split(/\n\s*\n/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const parts: string[] = [];
  let cur = '';
  const target = () => (parts.length ? SPEECH_PART_CHARS : SPEECH_FIRST_PART_CHARS);
  const close = () => { if (cur) { parts.push(cur); cur = ''; } };
  for (const para of paragraphs) {
    const sentences = para.split(/(?<=[.!?…:;])\s+(?=\S)/).flatMap((s) => hardSplit(s, SPEECH_PART_MAX_CHARS));
    sentences.forEach((s, i) => {
      const joiner = i === 0 ? '\n\n' : ' ';
      if (cur && cur.length + joiner.length + s.length > target()) close();
      cur = cur ? cur + joiner + s : s;
      if (cur.length >= target()) close();
    });
    // A paragraph's end is a good place to cut once a part is most of the way there.
    if (cur.length >= target() * 0.6) close();
  }
  close();
  return parts;
}

/**
 * The speeches still playing, from `speech.*` events oldest first: created, not stopped, not past their end. A later
 * `speech.created` with the same id replaces the earlier one.
 */
export function activeSpeeches(events: readonly { type: string; data: unknown }[], now: number): SpeechDTO[] {
  const open = new Map<string, SpeechDTO>();
  for (const e of events) {
    const d = e.data as Partial<SpeechDTO> | null;
    if (!d || typeof d.speechId !== 'string') continue;
    if (e.type === SPEECH_CREATED) open.set(d.speechId, d as SpeechDTO);
    else if (e.type === SPEECH_STOPPED) open.delete(d.speechId);
  }
  return [...open.values()].filter((s) => Date.parse(s.endsAt) > now);
}
