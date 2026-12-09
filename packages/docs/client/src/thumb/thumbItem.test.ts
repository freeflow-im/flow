import { describe, expect, it } from 'vitest';
import { thumbItem } from './thumbItem.ts';

describe('thumbItem', () => {
  it('reads the file from the thumbnail page address', () => {
    expect(thumbItem('/docs/thumb/abc123', '?kind=deck&title=Launch+deck&t=2026-12-08')).toEqual({ id: 'abc123', kind: 'deck', title: 'Launch deck', updatedAt: '2026-12-08' });
    expect(thumbItem('/docs/thumb/f1', '?kind=nonsense&title=a.pdf')?.kind).toBe('file');
    expect(thumbItem('/docs/thumb/', '')).toBeNull();
  });
});
