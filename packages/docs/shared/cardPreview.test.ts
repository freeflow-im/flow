import { describe, expect, it } from 'vitest';
import { THEMES, type Slide } from './deck.ts';
import { cardPreview } from './preview.ts';

const text = (role: 'title' | 'body', ...paragraphs: string[]) => ({ id: role, type: 'text' as const, role, x: 0, y: 0, w: 1, h: 1, paragraphs: paragraphs.map((t) => ({ text: t })) });

describe('cardPreview (Chat’s card)', () => {
  it('shortens a document’s text', () => {
    const card = cardPreview({ kind: 'text', text: 'x'.repeat(900) });
    expect(card).toEqual({ kind: 'text', text: 'x'.repeat(280) });
  });

  it('keeps a sheet’s top-left cells, shortened', () => {
    const rows = Array.from({ length: 12 }, (_, r) => Array.from({ length: 6 }, (_, c) => `${r}:${c}${'y'.repeat(40)}`));
    const card = cardPreview({ kind: 'grid', rows });
    expect(card.kind).toBe('grid');
    if (card.kind !== 'grid') return;
    expect(card.rows).toHaveLength(5);
    expect(card.rows[0]).toHaveLength(4);
    expect(card.rows[0]![0]).toHaveLength(24);
  });

  it('makes a slide its colors, title and lines', () => {
    const slide = { id: 's', elements: [text('body', 'First point', '', 'Second point'), text('title', 'Q4 plan')] } as unknown as Slide;
    expect(cardPreview({ kind: 'slide', slide, theme: 'dark' })).toEqual({
      kind: 'slide', bg: THEMES.dark.bg, color: THEMES.dark.heading, title: 'Q4 plan', lines: ['First point', 'Second point'],
    });
    expect(cardPreview({ kind: 'slide', slide: { ...slide, bg: '#123456' }, theme: 'light' })).toMatchObject({ bg: '#123456' });
    expect(cardPreview({ kind: 'slide', slide: { ...slide, bg: 'linear-gradient(red, blue)' }, theme: 'light' })).toMatchObject({ bg: THEMES.light.bg });
  });

  it('has nothing to show for an empty file', () => {
    expect(cardPreview({ kind: 'empty' })).toEqual({ kind: 'none' });
  });
});
