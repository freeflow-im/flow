import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_SELF_VIEW, nearestCorner, rememberedSelfView, rememberSelfView, selfFloats } from './selfView';

describe('remembered self view', () => {
  beforeEach(() => localStorage.clear());

  it('starts in the grid, bottom right', () => {
    expect(rememberedSelfView()).toEqual(DEFAULT_SELF_VIEW);
  });

  it('remembers the mode and corner', () => {
    rememberSelfView({ mode: 'hidden', corner: 'top-left' });
    expect(rememberedSelfView()).toEqual({ mode: 'hidden', corner: 'top-left' });
  });

  it('ignores anything it does not recognise', () => {
    localStorage.setItem('flow.meet.selfView', JSON.stringify({ mode: 'tiny', corner: 'middle' }));
    expect(rememberedSelfView()).toEqual(DEFAULT_SELF_VIEW);
    localStorage.setItem('flow.meet.selfView', 'not json');
    expect(rememberedSelfView()).toEqual(DEFAULT_SELF_VIEW);
    localStorage.setItem('flow.meet.selfView', 'null');
    expect(rememberedSelfView()).toEqual(DEFAULT_SELF_VIEW);
  });
});

describe('nearestCorner', () => {
  it('picks the quarter the point is in', () => {
    expect(nearestCorner(10, 10, 800, 600)).toBe('top-left');
    expect(nearestCorner(790, 10, 800, 600)).toBe('top-right');
    expect(nearestCorner(10, 590, 800, 600)).toBe('bottom-left');
    expect(nearestCorner(790, 590, 800, 600)).toBe('bottom-right');
  });
});

describe('selfFloats', () => {
  it('floats only when chosen and there is someone or something else to see', () => {
    expect(selfFloats('full', ['me', 'a'], 'me', null)).toBe(false);
    expect(selfFloats('small', ['me', 'a'], 'me', null)).toBe(true);
    expect(selfFloats('hidden', ['me', 'a'], 'me', null)).toBe(true);
    expect(selfFloats('small', ['me'], 'me', null)).toBe(false);
    expect(selfFloats('hidden', ['me'], 'me', 'me')).toBe(true);
  });
});
