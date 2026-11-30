// When another person joining the Meet room makes a sound (Taskboard task 64; the sound is lib/chime.ts). Scott's rules:
// only joins (never a leave); only the meeting's first four people, so a big meeting does not keep knocking; each person
// once, so a reconnect (a new connection of the same person, lib/rejoin.ts) or someone who leaves and comes back is
// quiet; and nothing for the people already there when this page joins, whom its own "you're in" chime covers.
//
// A person is their RealtimeKit custom id (a member's user id, a guest's id from their browser's key), or the connection
// when there is none. So a person's second device is the same person too, and makes no sound.

/** The most people (counting this page's own person) whose arrival makes a sound. */
export const JOIN_SOUND_LIMIT = 4;

export interface Joiner {
  id: string;
  customParticipantId?: string;
}

const personOf = (p: Joiner) => p.customParticipantId || p.id;

/** Everyone this page has seen in the room: itself and whoever was there when it joined. */
export function seenAtJoin(self: Joiner, present: readonly Joiner[]): ReadonlySet<string> {
  return new Set([self, ...present].map(personOf));
}

/** Whether a connection that just joined makes a sound, and who has now been seen. */
export function joinSound(seen: ReadonlySet<string>, joiner: Joiner): { play: boolean; seen: ReadonlySet<string> } {
  const person = personOf(joiner);
  if (seen.has(person)) return { play: false, seen };
  const next = new Set(seen).add(person);
  return { play: next.size <= JOIN_SOUND_LIMIT, seen: next };
}
