// vCard import for FreeFlow Contacts (RFC 6350 4.0, RFC 2426 3.0 and the older 2.1 that some phones still write): the
// cards in a .vcf file, read into the fields a contact has: a name (FN, else N), addresses, a phone, an organization,
// notes and a photo. PHOTO comes three ways: inline base64 (3.0 `ENCODING=b`, 2.1 `ENCODING=BASE64` or a bare `BASE64`),
// a `data:` URI (4.0), or a URL to fetch (`VALUE=uri`, or any http(s) value). The image's type is read from its bytes,
// never trusted from the card.

export type ImageType = 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp';

export type VCardPhoto = { kind: 'inline'; bytes: Uint8Array; type: ImageType } | { kind: 'url'; url: string };

export interface VCardContact {
  name: string;
  emails: string[];
  phone?: string;
  orgName?: string;
  notes?: string;
  photo?: VCardPhoto;
}

export interface VCardLine { group?: string; name: string; params: Record<string, string[]>; value: string }

/** An image's type from its first bytes: JPEG, PNG, GIF or WebP; null for anything else (SVG included: it can carry script). */
export function imageType(b: Uint8Array): ImageType | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'image/png';
  if (b.length >= 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return 'image/gif';
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  return null;
}

/** Base64 to bytes, ignoring whitespace and anything else outside the alphabet (folded 2.1 lines leave some); URL-safe too. */
export function fromBase64(s: string): Uint8Array {
  let t = s.replace(/[^A-Za-z0-9+/\-_]/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (t.length % 4 === 1) t = t.slice(0, -1);
  t += '='.repeat((4 - (t.length % 4)) % 4);
  const bin = atob(t);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Quoted-printable (2.1) to text, as UTF-8 unless the card names another charset (then Latin-1 is the best guess). */
function fromQuotedPrintable(s: string, charset = 'utf-8'): string {
  const bytes: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (ch === '=' && /^[0-9A-Fa-f]{2}$/.test(s.slice(i + 1, i + 3))) { bytes.push(parseInt(s.slice(i + 1, i + 3), 16)); i += 2; }
    else bytes.push(...new TextEncoder().encode(ch));
  }
  try { return new TextDecoder(charset.toLowerCase(), { fatal: false }).decode(new Uint8Array(bytes)); } catch { return new TextDecoder('latin1').decode(new Uint8Array(bytes)); }
}

/**
 * The content lines of a file, unfolded: a line that starts with a space or a tab continues the one before (RFC 6350
 * §3.2), and a quoted-printable line that ends with `=` continues on the next (2.1's soft break).
 */
export function unfold(text: string): string[] {
  const raw = text.replace(/^﻿/, '').split(/\r\n|\r|\n/);
  const lines: string[] = [];
  for (const l of raw) {
    const last = lines.length - 1;
    if ((l.startsWith(' ') || l.startsWith('\t')) && last >= 0) lines[last] += l.slice(1);
    else if (last >= 0 && /QUOTED-PRINTABLE/i.test(lines[last]!.split(':')[0] ?? '') && lines[last]!.endsWith('=')) lines[last] = lines[last]!.slice(0, -1) + l;
    else lines.push(l);
  }
  return lines.filter((l) => l.trim() !== '');
}

/** One content line: `[group.]NAME[;param[=value[,value]]]*:value`, a colon inside a quoted parameter value not ending the name. */
export function parseLine(line: string): VCardLine | null {
  let i = 0, quoted = false;
  for (; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') quoted = !quoted;
    else if (ch === ':' && !quoted) break;
  }
  if (i >= line.length) return null;
  const head = line.slice(0, i), value = line.slice(i + 1);
  const parts: string[] = [];
  let cur = '';
  quoted = false;
  for (const ch of head) {
    if (ch === '"') { quoted = !quoted; continue; }
    if (ch === ';' && !quoted) { parts.push(cur); cur = ''; continue; }
    cur += ch;
  }
  parts.push(cur);
  const [full = '', ...rest] = parts;
  const dot = full.lastIndexOf('.');
  const name = (dot >= 0 ? full.slice(dot + 1) : full).toUpperCase();
  if (!name) return null;
  const params: Record<string, string[]> = {};
  for (const p of rest) {
    const eq = p.indexOf('=');
    // 2.1 writes bare parameters (`TEL;CELL;PREF:`, `PHOTO;JPEG;BASE64:`): a type, unless it names an encoding.
    const key = eq >= 0 ? p.slice(0, eq).trim().toUpperCase() : /^(BASE64|B|QUOTED-PRINTABLE|8BIT|7BIT)$/i.test(p.trim()) ? 'ENCODING' : 'TYPE';
    const vals = (eq >= 0 ? p.slice(eq + 1) : p).split(',').map((v) => v.trim()).filter(Boolean);
    (params[key] ??= []).push(...vals);
  }
  return { ...(dot >= 0 ? { group: full.slice(0, dot) } : {}), name, params, value };
}

const has = (l: VCardLine, key: string, v: string) => (l.params[key] ?? []).some((x) => x.toLowerCase() === v.toLowerCase());

/** A text value as written: 2.1's quoted-printable decoded, then the escapes `\n`, `\,`, `\;` and `\\`. */
function text(l: VCardLine): string {
  const v = has(l, 'ENCODING', 'QUOTED-PRINTABLE') ? fromQuotedPrintable(l.value, l.params.CHARSET?.[0]) : l.value;
  return v.replace(/\\([nN,;:\\])/g, (_, c: string) => (c === 'n' || c === 'N' ? '\n' : c));
}

/** A structured value's components (N, ORG), split on the semicolons not escaped. */
function components(l: VCardLine): string[] {
  const v = has(l, 'ENCODING', 'QUOTED-PRINTABLE') ? fromQuotedPrintable(l.value, l.params.CHARSET?.[0]) : l.value;
  return v.split(/(?<!\\);/).map((p) => p.replace(/\\([nN,;:\\])/g, (_, c: string) => (c === 'n' || c === 'N' ? '\n' : c)).trim());
}

/** A data: URI's bytes (base64 or percent-encoded), or null when it is not one or not an image. */
function dataUri(v: string): Uint8Array | null {
  const m = /^data:([^,]*?),(.*)$/is.exec(v.trim());
  if (!m) return null;
  const meta = m[1]!, body = m[2]!;
  if (/;base64$/i.test(meta)) return fromBase64(body);
  try { return new TextEncoder().encode(decodeURIComponent(body)); } catch { return null; }
}

/** A card's PHOTO read: the image, or the URL to fetch it from; null for none, or one that is not a usable image. */
export function readPhoto(l: VCardLine): VCardPhoto | null {
  const v = l.value.trim();
  if (!v) return null;
  let bytes: Uint8Array | null = null;
  if (/^data:/i.test(v)) bytes = dataUri(v);
  else if (has(l, 'ENCODING', 'b') || has(l, 'ENCODING', 'BASE64')) bytes = fromBase64(v);
  else if (/^https?:\/\//i.test(v)) return { kind: 'url', url: v };
  else if (!has(l, 'VALUE', 'uri') && !has(l, 'VALUE', 'url') && /^[A-Za-z0-9+/=\s]{64,}$/.test(v)) bytes = fromBase64(v); // a card that forgot ENCODING
  if (!bytes) return null;
  const type = imageType(bytes);
  return type ? { kind: 'inline', bytes, type } : null;
}

/** The first value of a kind, preferring one marked preferred (`TYPE=pref` in 3.0, `PREF=1` in 4.0). */
function preferred(lines: VCardLine[]): VCardLine | undefined {
  return lines.find((l) => has(l, 'TYPE', 'pref') || l.params.PREF?.[0] === '1') ?? lines[0];
}

/** The cards in a file, each read into a contact's fields. A card with no name, address or organization is left out. */
export function parseVCards(textIn: string): VCardContact[] {
  const out: VCardContact[] = [];
  let card: VCardLine[] | null = null;
  for (const raw of unfold(textIn)) {
    const l = parseLine(raw);
    if (!l) continue;
    if (l.name === 'BEGIN' && l.value.trim().toUpperCase() === 'VCARD') { card = []; continue; }
    if (l.name === 'END' && l.value.trim().toUpperCase() === 'VCARD') {
      if (card) { const c = toContact(card); if (c) out.push(c); }
      card = null;
      continue;
    }
    card?.push(l);
  }
  return out;
}

function toContact(lines: VCardLine[]): VCardContact | null {
  const of = (name: string) => lines.filter((l) => l.name === name);
  const emails = [...new Set(of('EMAIL').map((l) => text(l).trim().replace(/^mailto:/i, '').toLowerCase()).filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)))];
  const org = of('ORG')[0];
  const orgName = org ? components(org).filter(Boolean).join(', ') : '';
  const fn = of('FN')[0];
  let name = fn ? text(fn).trim() : '';
  if (!name) {
    const n = of('N')[0];
    // N is Family;Given;Additional;Prefix;Suffix: written as "Prefix Given Additional Family Suffix".
    if (n) { const [family = '', given = '', extra = '', prefix = '', suffix = ''] = components(n); name = [prefix, given, extra, family, suffix].filter(Boolean).join(' '); }
  }
  name ||= orgName || emails[0] || '';
  if (!name) return null;
  const tel = preferred(of('TEL'));
  const phone = tel ? text(tel).trim().replace(/^tel:/i, '') : '';
  const notes = of('NOTE').map((l) => text(l).trim()).filter(Boolean).join('\n\n');
  let photo: VCardPhoto | null = null;
  for (const l of of('PHOTO')) if ((photo = readPhoto(l))) break;
  return {
    name: name.slice(0, 200), emails: emails.slice(0, 20),
    ...(phone ? { phone: phone.slice(0, 60) } : {}), ...(orgName ? { orgName: orgName.slice(0, 200) } : {}), ...(notes ? { notes: notes.slice(0, 4000) } : {}),
    ...(photo ? { photo } : {}),
  };
}

/**
 * Whether a photo URL may be fetched: http(s) on a public name, not a bare IP address, localhost or an internal name.
 * (The Worker's fetch cannot reach a private network anyway; this keeps a card from aiming it at anything odd.)
 */
export function fetchablePhotoUrl(raw: string): URL | null {
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (u.username || u.password) return null;
  const host = u.hostname.toLowerCase();
  if (!host.includes('.') || host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.localhost')) return null;
  if (/^\d+(\.\d+){3}$/.test(host) || host.startsWith('[')) return null;
  return u;
}
