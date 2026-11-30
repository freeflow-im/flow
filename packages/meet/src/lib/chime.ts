// The "you're in" chime (Meet room, Room.tsx): a soft, low chord (A4 and E5, with a quiet A5 on top), played once the
// join to RealtimeKit has finished, so a person knows they are in the meeting. Scott picked it from seven candidates
// (2026-11-23). It is made with Web Audio rather than shipped as a file, as Chat's ringtone is (packages/web
// IncomingHuddle.tsx). A browser may refuse to play before the page was clicked (a huddle opened straight from Chat);
// then there is no chime, and nothing else changes.
//
// The "someone joined" sound (Taskboard task 64; when it plays is lib/joinSound.ts) is softer and shorter: two quiet,
// quick rising notes, so it reads as a knock rather than the arrival of the meeting itself.

/** The chord's notes: frequency (Hz), start after the chord starts (s), length (s), volume. */
export const CHIME_NOTES = [
  { freq: 440, at: 0, length: 0.9, volume: 0.12 },
  { freq: 659.25, at: 0, length: 0.9, volume: 0.08 },
  { freq: 880, at: 0.02, length: 0.5, volume: 0.03 },
] as const;

/** The "someone joined" notes: quieter and shorter than the chord, one after the other (E5, then A5). */
export const PEER_JOIN_NOTES = [
  { freq: 659.25, at: 0, length: 0.22, volume: 0.05 },
  { freq: 880, at: 0.09, length: 0.3, volume: 0.04 },
] as const;

type Note = { freq: number; at: number; length: number; volume: number };

type Ctx = Pick<AudioContext, 'currentTime' | 'destination' | 'createOscillator' | 'createGain' | 'resume' | 'close'>;

const browserAudio = (): Ctx => new AudioContext();

/** Plays the chime once this page has joined. `make` is for tests; it defaults to the browser's AudioContext. Never throws. */
export function playJoinChime(make: () => Ctx = browserAudio): Promise<void> {
  return playNotes(CHIME_NOTES, make);
}

/** Plays the sound for another person joining. Never throws. */
export function playPeerJoinSound(make: () => Ctx = browserAudio): Promise<void> {
  return playNotes(PEER_JOIN_NOTES, make);
}

async function playNotes(notes: readonly Note[], make: () => Ctx): Promise<void> {
  let ctx: Ctx;
  try {
    ctx = make();
  } catch {
    return;
  }
  try {
    await ctx.resume();
    const start = ctx.currentTime;
    for (const note of notes) {
      const at = start + note.at;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.freq, at);
      // A quick rise and a soft fade, so the notes do not click.
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(note.volume, at + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + note.length);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + note.length + 0.05);
    }
    const done = (Math.max(...notes.map((n) => n.at + n.length)) + 0.2) * 1000;
    setTimeout(() => void ctx.close().catch(() => {}), done);
  } catch {
    void ctx.close().catch(() => {});
  }
}
