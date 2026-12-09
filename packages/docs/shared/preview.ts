// A small picture of a file for the thumbnail view of the file list: enough of its content to recognise
// it, built by the server (GET /api/library/preview/:id) and drawn by the client.
import type { CardPreview } from '@flow/shared/addresses';
import { THEMES, type Deck, type Slide, type TextElement, type ThemeId } from './deck.ts';
import type { Doc } from './doc.ts';
import type { MarkdownDoc } from './markdown.ts';
import { whiteboardText, type Whiteboard } from './whiteboard.ts';
import type { Workbook } from './types.ts';

export type FilePreview =
  /** The start of a document's text. */
  | { kind: 'text'; text: string }
  /** The top-left cells of a spreadsheet's first tab, as typed. */
  | { kind: 'grid'; rows: string[][] }
  /** A presentation's first slide. */
  | { kind: 'slide'; slide: Slide; theme: ThemeId }
  | { kind: 'empty' };

const TEXT_CHARS = 900;
export const GRID_ROWS = 12;
export const GRID_COLS = 6;

/** A whiteboard's text, one item per line. */
export function whiteboardPreview(board: Whiteboard): FilePreview {
  const text = whiteboardText(board).slice(0, TEXT_CHARS);
  return text ? { kind: 'text', text } : { kind: 'empty' };
}

export function markdownPreview(doc: MarkdownDoc): FilePreview {
  const text = doc.text.trim().slice(0, TEXT_CHARS);
  return text ? { kind: 'text', text } : { kind: 'empty' };
}

/** The document's text, one block per line. */
export function docPreview(doc: Doc): FilePreview {
  const lines: string[] = [];
  let length = 0;
  const walk = (node: unknown): string => {
    if (!node || typeof node !== 'object') return '';
    const n = node as { text?: unknown; content?: unknown };
    if (typeof n.text === 'string') return n.text;
    return Array.isArray(n.content) ? n.content.map(walk).join('') : '';
  };
  const blocks = (node: unknown) => {
    const content = (node as { content?: unknown } | null)?.content;
    if (!Array.isArray(content)) return;
    for (const child of content) {
      if (length > TEXT_CHARS) return;
      const type = (child as { type?: unknown }).type;
      // Lists and tables hold blocks of their own.
      if (typeof type === 'string' && /list|table|row|cell|item|quote/i.test(type)) blocks(child);
      else {
        const text = walk(child).trim();
        if (text) {
          lines.push(text);
          length += text.length;
        }
      }
    }
  };
  blocks(doc.content);
  const text = lines.join('\n').slice(0, TEXT_CHARS);
  return text ? { kind: 'text', text } : { kind: 'empty' };
}

export function sheetPreview(workbook: Workbook): FilePreview {
  const tab = workbook.tabs[0];
  if (!tab) return { kind: 'empty' };
  const rows: string[][] = [];
  let any = false;
  for (let r = 1; r <= GRID_ROWS; r++) {
    const row: string[] = [];
    for (let c = 0; c < GRID_COLS; c++) {
      const v = tab.cells[`${String.fromCharCode(65 + c)}${r}`]?.v ?? '';
      if (v) any = true;
      row.push(v.slice(0, 40));
    }
    rows.push(row);
  }
  return any ? { kind: 'grid', rows } : { kind: 'empty' };
}

export function deckPreview(deck: Deck): FilePreview {
  const slide = deck.slides[0];
  return slide ? { kind: 'slide', slide, theme: deck.theme } : { kind: 'empty' };
}

// ---- Chat's card (@flow/shared/addresses' CardPreview) ------------------------------------------------------------

const CARD_TEXT = 280;
const CARD_ROWS = 5;
const CARD_COLS = 4;
const CARD_LINES = 4;

/** Markdown as the words it shows, for a card: no heading or list marks, emphasis, code fences, pictures or link
 * addresses; blank lines kept as one. */
export function plainMarkdown(text: string): string {
  return text
    .split('\n')
    .filter((l) => !/^\s*(```|~~~|---+\s*$|\*\*\*+\s*$|\|?\s*:?-{3,})/.test(l))
    .map((l) => l
      .replace(/^\s{0,3}#{1,6}\s+/, '')
      .replace(/^\s*>\s?/, '')
      .replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, '')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/(\*\*|__|\*|_|~~|`)(?=\S)([^]*?\S)\1/g, '$2')
      .replace(/<[^>]+>/g, '')
      .replace(/\s*\|\s*/g, (m, i) => (i === 0 ? '' : '  '))
      .trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** A file's preview made plain for Chat's card on every client: shorter, and a slide as its colors and lines. */
export function cardPreview(p: FilePreview): CardPreview {
  if (p.kind === 'text') return { kind: 'text', text: p.text.slice(0, CARD_TEXT) };
  if (p.kind === 'grid') return { kind: 'grid', rows: p.rows.slice(0, CARD_ROWS).map((r) => r.slice(0, CARD_COLS).map((c) => c.slice(0, 24))) };
  if (p.kind === 'slide') {
    const theme = THEMES[p.theme] ?? THEMES.light;
    const texts = p.slide.elements.filter((e): e is TextElement => e.type === 'text');
    const titled = texts.find((e) => e.role === 'title') ?? texts[0];
    const title = titled ? titled.paragraphs.map((x) => x.text).join(' ').trim().slice(0, 80) : '';
    const lines = texts.filter((e) => e !== titled).flatMap((e) => e.paragraphs.map((x) => x.text.trim())).filter(Boolean).slice(0, CARD_LINES).map((l) => l.slice(0, 80));
    const bg = p.slide.bg && !p.slide.bg.includes('gradient') ? p.slide.bg : theme.bg;
    return { kind: 'slide', bg, color: theme.heading, title, lines };
  }
  return { kind: 'none' };
}
