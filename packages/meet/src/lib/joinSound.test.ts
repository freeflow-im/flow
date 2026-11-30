// The join sound's rules (lib/joinSound.ts): the 2nd to 4th person make a sound, the 5th does not, nor a reconnect, a
// return, or the people already in the room.
import { describe, expect, it } from 'vitest';
import { joinSound, seenAtJoin, type Joiner } from './joinSound';

const person = (n: string, conn = `${n}-1`): Joiner => ({ id: conn, customParticipantId: n });

/** Feeds joins in order and returns which ones played. */
function run(seen: ReadonlySet<string>, joins: Joiner[]): boolean[] {
  return joins.map((j) => {
    const r = joinSound(seen, j);
    seen = r.seen;
    return r.play;
  });
}

describe('joinSound', () => {
  it('plays for the 2nd, 3rd and 4th person, and not the 5th or later', () => {
    const seen = seenAtJoin(person('me'), []);
    expect(run(seen, [person('b'), person('c'), person('d'), person('e'), person('f')])).toEqual([true, true, true, false, false]);
  });

  it('is quiet for a reconnect: a new connection of someone already seen', () => {
    const seen = seenAtJoin(person('me'), []);
    expect(run(seen, [person('b'), person('b', 'b-2')])).toEqual([true, false]);
  });

  it('counts someone who leaves and comes back once, so the next new person still counts as the 3rd', () => {
    const seen = seenAtJoin(person('me'), []);
    expect(run(seen, [person('b'), person('b', 'b-2'), person('b', 'b-3'), person('c'), person('d'), person('e')])).toEqual([
      true, false, false, true, true, false,
    ]);
  });

  it('is quiet for the people already there, and counts them toward the four', () => {
    const seen = seenAtJoin(person('me'), [person('a'), person('b')]);
    expect(run(seen, [person('a', 'a-2'), person('c'), person('d')])).toEqual([false, true, false]);
  });

  it('is quiet for my own second connection (the same room in another tab)', () => {
    const seen = seenAtJoin(person('me'), []);
    expect(run(seen, [person('me', 'me-2')])).toEqual([false]);
  });

  it('uses the connection when there is no custom id', () => {
    const seen = seenAtJoin({ id: 'x' }, []);
    expect(run(seen, [{ id: 'y' }, { id: 'y' }, { id: 'z', customParticipantId: '' }])).toEqual([true, false, true]);
  });

  it('does not change the set it was given', () => {
    const seen = seenAtJoin(person('me'), []);
    joinSound(seen, person('b'));
    expect([...seen]).toEqual(['me']);
  });
});
