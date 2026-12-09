import { describe, expect, it } from 'vitest';
import { thumbAddress } from './DocCardPreview';
import { embedAddress } from './DocsViewer';

describe('Docs cards in Chat', () => {
  it('frames Docs\' own thumbnail of a file', () => {
    expect(thumbAddress('org1/docs/sheet/d1', 'deck', 'Launch deck')).toBe('/docs/thumb/d1?kind=deck&title=Launch+deck');
    expect(thumbAddress('org1/docs/file/f1', 'file', 'a.pdf')).toBe('/docs/thumb/f1?kind=file&title=a.pdf');
    expect(thumbAddress('org1/chat/channel/c1', undefined, 'x')).toBeNull();
  });

  it('opens the file\'s own page, embedded, in the viewer', () => {
    expect(embedAddress('/docs/doc/d1', 'https://app.freeflow.im')).toBe('https://app.freeflow.im/docs/doc/d1?embed=1');
    expect(embedAddress('https://app.freeflow.im/docs/s/s1?tab=2', 'https://app.freeflow.im')).toBe('https://app.freeflow.im/docs/s/s1?tab=2&embed=1');
  });
});
