// The vCard reader (vcard.ts): the fields a contact has, and PHOTO in each of its forms, over fixtures shaped like what
// Apple Contacts (3.0, folded base64), a 4.0 writer (data: URI, URL) and an old phone (2.1, quoted-printable) export.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fetchablePhotoUrl, fromBase64, imageType, parseLine, parseVCards, unfold } from './vcard';

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

describe('parseVCards', () => {
  it('reads an Apple Contacts card: name, addresses, preferred phone, organization, escaped notes and the inline JPEG', () => {
    const [c, ...rest] = parseVCards(fixture('apple-photo.vcf'));
    expect(rest).toEqual([]);
    expect(c).toMatchObject({
      name: 'Avery Example', emails: ['avery@example.com', 'avery.work@example.org'], phone: '+1 (555) 010-0199', orgName: 'Example Studio',
      notes: 'Met at the conference, 2026.\nLikes typography.',
    });
    expect(c!.photo?.kind).toBe('inline');
    if (c!.photo?.kind !== 'inline') throw new Error('no photo');
    expect(c!.photo.type).toBe('image/jpeg');
    // The folded base64 joined whole: the JPEG ends with its end-of-image marker.
    expect([...c!.photo.bytes.slice(-2)]).toEqual([0xff, 0xd9]);
  });

  it('reads a data: URI photo, keeps a URL photo to fetch, and decodes a 2.1 card (quoted-printable N, bare BASE64)', () => {
    const [data, url, old] = parseVCards(fixture('mixed-photos.vcf'));
    expect(data).toMatchObject({ name: 'Data Uri', photo: { kind: 'inline', type: 'image/png' } });
    expect(url).toMatchObject({ name: 'Url Photo', photo: { kind: 'url', url: 'https://photos.example.com/u.jpg' } });
    expect(old).toMatchObject({ name: 'Jürgen Müller', phone: '+49 30 1234', emails: [], photo: { kind: 'inline', type: 'image/jpeg' } });
  });

  it('trusts the bytes, not the card: a PHOTO that is not a PNG, JPEG, GIF or WebP is left out', () => {
    const svg = btoa('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const [c] = parseVCards(`BEGIN:VCARD\nVERSION:3.0\nFN:Sly\nPHOTO;ENCODING=b;TYPE=PNG:${svg}\nEND:VCARD\n`);
    expect(c).toEqual({ name: 'Sly', emails: [] });
  });

  it('names a card from N, then the organization, then an address; leaves out a card with none', () => {
    const cards = parseVCards([
      'BEGIN:VCARD', 'VERSION:3.0', 'N:Lovelace;Ada;King;Countess;', 'END:VCARD',
      'BEGIN:VCARD', 'VERSION:3.0', 'ORG:Acme;Rockets', 'END:VCARD',
      'BEGIN:VCARD', 'VERSION:3.0', 'EMAIL:mailto:Who@Example.com', 'EMAIL:not-an-address', 'END:VCARD',
      'BEGIN:VCARD', 'VERSION:3.0', 'TEL:123', 'END:VCARD',
    ].join('\r\n'));
    expect(cards.map((c) => c.name)).toEqual(['Countess Ada King Lovelace', 'Acme, Rockets', 'who@example.com']);
    expect(cards[2]!.emails).toEqual(['who@example.com']);
  });
});

describe('the pieces', () => {
  it('unfolds continuation lines and quoted-printable soft breaks', () => {
    expect(unfold('NOTE:a\r\n  b\r\n\tc\nFN:x')).toEqual(['NOTE:a bc', 'FN:x']);
    expect(unfold('NOTE;ENCODING=QUOTED-PRINTABLE:one=\ntwo\nFN:x')).toEqual(['NOTE;ENCODING=QUOTED-PRINTABLE:onetwo', 'FN:x']);
  });

  it('splits a line into group, name, parameters and value, a colon in a quoted parameter not ending the name', () => {
    expect(parseLine('item1.EMAIL;type=INTERNET,pref:a@b.c')).toEqual({ group: 'item1', name: 'EMAIL', params: { TYPE: ['INTERNET', 'pref'] }, value: 'a@b.c' });
    expect(parseLine('PHOTO;JPEG;BASE64:AAAA')).toEqual({ name: 'PHOTO', params: { TYPE: ['JPEG'], ENCODING: ['BASE64'] }, value: 'AAAA' });
    expect(parseLine('X-A;LABEL="a:b";X=1:v:w')).toMatchObject({ name: 'X-A', params: { LABEL: ['a:b'], X: ['1'] }, value: 'v:w' });
  });

  it('reads base64 with whitespace and the URL-safe alphabet, and knows images by their first bytes', () => {
    expect([...fromBase64('/9j/\n 4A==')]).toEqual([0xff, 0xd8, 0xff, 0xe0]);
    expect([...fromBase64('_9j_4A')]).toEqual([0xff, 0xd8, 0xff, 0xe0]);
    expect(imageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(imageType(new TextEncoder().encode('GIF89a'))).toBe('image/gif');
    expect(imageType(new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 '))).toBe('image/webp');
    expect(imageType(new TextEncoder().encode('<svg'))).toBeNull();
  });

  it('fetches photo URLs only over http(s) from a public name', () => {
    expect(fetchablePhotoUrl('https://photos.example.com/a.jpg')?.hostname).toBe('photos.example.com');
    for (const bad of ['ftp://example.com/a', 'http://localhost/a', 'http://10.0.0.1/a', 'http://[::1]/a', 'https://u:p@example.com/a', 'http://metadata.internal/a', 'http://intranet/a', 'nope'])
      expect(fetchablePhotoUrl(bad), bad).toBeNull();
  });
});
