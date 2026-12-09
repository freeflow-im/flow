import { describe, expect, it } from 'vitest';
import { docsAddressOf, referencesIn } from './references';

describe('docsAddressOf (a file dropped from the Docs tab)', () => {
  it('gives each kind of file its page in Docs', () => {
    expect(docsAddressOf({ kind: 'doc', id: 'abc' }, 'org1')).toBe('/docs/doc/abc');
    expect(docsAddressOf({ kind: 'deck', id: 'abc' }, 'org1')).toBe('/docs/d/abc');
    expect(docsAddressOf({ kind: 'sheet', id: 'abc' }, 'org1')).toBe('/docs/s/abc');
    expect(docsAddressOf({ kind: 'file', id: 'abc' }, 'org1')).toBe('/docs/f/abc');
  });

  it('is an address the message list reads back as the same file', () => {
    const url = `https://app.example${docsAddressOf({ kind: 'deck', id: 'xyz' }, 'org1')}`;
    expect(referencesIn(`see ${url}`, 'https://app.example', 'org1').map((f) => f.ref)).toEqual(['org1/docs/sheet/xyz']);
  });
});
