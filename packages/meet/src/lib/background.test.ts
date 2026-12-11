import { beforeEach, describe, expect, it } from 'vitest';
import { backgroundsSupported, NO_BACKGROUND, OWN_IMAGE, parseBackground, rememberBackground, rememberedBackground, rememberOwnImage, sameBackground } from './background';

const CHROME_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const SAFARI = (v: string) => `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/${v} Safari/605.1.15`;
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const FIREFOX = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0';

describe('backgroundsSupported', () => {
  it('needs WebGL', () => {
    expect(backgroundsSupported(CHROME_MAC, true)).toBe(true);
    expect(backgroundsSupported(CHROME_MAC, false)).toBe(false);
  });

  it('works in Firefox and Safari 17 and later', () => {
    expect(backgroundsSupported(FIREFOX, true)).toBe(true);
    expect(backgroundsSupported(SAFARI('17.4'), true)).toBe(true);
    expect(backgroundsSupported(SAFARI('18.1'), true)).toBe(true);
  });

  it('is off on Safari before 17 and on iPhone and iPad', () => {
    expect(backgroundsSupported(SAFARI('16.6'), true)).toBe(false);
    expect(backgroundsSupported(IPHONE, true)).toBe(false);
    // iPadOS says "Macintosh"; its touch screen gives it away.
    expect(backgroundsSupported(SAFARI('18.1'), true, true)).toBe(false);
  });
});

describe('parseBackground', () => {
  it('reads blur and built-in pictures', () => {
    expect(parseBackground({ kind: 'blur', strength: 'light' }, false)).toEqual({ kind: 'blur', strength: 'light' });
    expect(parseBackground({ kind: 'image', id: 'ocean' }, false)).toEqual({ kind: 'image', id: 'ocean' });
  });

  it('reads your own picture only while it is still saved', () => {
    expect(parseBackground({ kind: 'image', id: OWN_IMAGE }, true)).toEqual({ kind: 'image', id: OWN_IMAGE });
    expect(parseBackground({ kind: 'image', id: OWN_IMAGE }, false)).toEqual(NO_BACKGROUND);
  });

  it('turns anything unknown into no background', () => {
    expect(parseBackground(null, false)).toEqual(NO_BACKGROUND);
    expect(parseBackground({ kind: 'blur', strength: 'max' }, false)).toEqual(NO_BACKGROUND);
    expect(parseBackground({ kind: 'image', id: 'gone' }, false)).toEqual(NO_BACKGROUND);
    expect(parseBackground({ kind: 'video' }, false)).toEqual(NO_BACKGROUND);
  });
});

describe('sameBackground', () => {
  it('compares kind and detail', () => {
    expect(sameBackground({ kind: 'blur', strength: 'light' }, { kind: 'blur', strength: 'light' })).toBe(true);
    expect(sameBackground({ kind: 'blur', strength: 'light' }, { kind: 'blur', strength: 'strong' })).toBe(false);
    expect(sameBackground({ kind: 'image', id: 'dusk' }, { kind: 'image', id: 'sand' })).toBe(false);
    expect(sameBackground(NO_BACKGROUND, { kind: 'none' })).toBe(true);
  });
});

describe('remembered background', () => {
  beforeEach(() => localStorage.clear());

  it('starts with none and keeps the choice', () => {
    expect(rememberedBackground()).toEqual(NO_BACKGROUND);
    rememberBackground({ kind: 'blur', strength: 'strong' });
    expect(rememberedBackground()).toEqual({ kind: 'blur', strength: 'strong' });
  });

  it('keeps your own picture with the choice', () => {
    rememberBackground({ kind: 'image', id: OWN_IMAGE });
    expect(rememberedBackground()).toEqual(NO_BACKGROUND);
    expect(rememberOwnImage('data:image/jpeg;base64,AAAA')).toBe(true);
    expect(rememberedBackground()).toEqual({ kind: 'image', id: OWN_IMAGE });
  });

  it('ignores stored text that is not JSON', () => {
    localStorage.setItem('flow.meet.background', 'nope');
    expect(rememberedBackground()).toEqual(NO_BACKGROUND);
  });
});
