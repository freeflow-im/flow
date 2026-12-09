import { describe, expect, it } from 'vitest';
import { needsBar, whoCannot } from './DocShareBar';

describe('DocShareBar', () => {
  it('names up to three people, then counts the rest', () => {
    expect(whoCannot({ missing: 1, names: ['Ann'] })).toBe('Ann');
    expect(whoCannot({ missing: 2, names: ['Ann', 'Bob'] })).toBe('Ann and Bob');
    expect(whoCannot({ missing: 3, names: ['Ann', 'Bob', 'Cat'] })).toBe('Ann, Bob and Cat');
    expect(whoCannot({ missing: 4, names: ['Ann', 'Bob', 'Cat'] })).toBe('Ann, Bob, Cat and 1 other');
    expect(whoCannot({ missing: 9, names: ['Ann', 'Bob', 'Cat'] })).toBe('Ann, Bob, Cat and 6 others');
  });

  it('counts when it has no names (agents only, say)', () => {
    expect(whoCannot({ missing: 1, names: [] })).toBe('1 person');
    expect(whoCannot({ missing: 5, names: [] })).toBe('5 people');
  });

  it('shows the first file some cannot open that was not dismissed', () => {
    const refs = [
      { ref: 'o/docs/sheet/a', role: 'owner', missing: 0, guests: 0, names: [] },
      { ref: 'o/docs/sheet/b', role: 'owner', missing: 2, guests: 0, names: ['Ann', 'Bob'] },
      { ref: 'o/docs/sheet/c', role: 'viewer', missing: 1, guests: 1, names: ['Cat'] },
    ];
    expect(needsBar(refs, new Set())?.ref).toBe('o/docs/sheet/b');
    expect(needsBar(refs, new Set(['o/docs/sheet/b']))?.ref).toBe('o/docs/sheet/c');
    expect(needsBar(refs, new Set(['o/docs/sheet/b', 'o/docs/sheet/c']))).toBeUndefined();
  });
});
