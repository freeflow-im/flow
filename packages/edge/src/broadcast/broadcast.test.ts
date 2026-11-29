import { describe, expect, it } from 'vitest';
import { renderEmailHtml, renderEmailText, renderMarkdown } from './render';
import { TEST_SUBJECT_PREFIX, sendEach, sendTest, withinWindow } from './send';
import type { OutgoingMail } from '../mail';

describe('broadcast renderer', () => {
  it('renders Markdown with inline styles', () => {
    const html = renderMarkdown('# Hi\n\nSome **news** and a [link](https://example.com).\n\n- one\n- two');
    expect(html).toContain('<h1 style="margin:0 0 12px');
    expect(html).toContain('<strong>news</strong>');
    expect(html).toContain('<a href="https://example.com" style="color:#4f46e5;text-decoration:underline" target="_blank" rel="noopener noreferrer">link</a>');
    expect(html).toContain('list-style:disc');
  });

  it('shows raw HTML as text and drops scripts', () => {
    const html = renderMarkdown('<script>alert(1)</script>\n\nhello <b onclick="x()">there</b>');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('<b onclick');
    expect(html).toContain('&lt;script&gt;');
  });

  it('drops images a mail client cannot fetch and unsafe links', () => {
    const html = renderMarkdown('![a](/logo.png) ![b](https://cdn.test/b.png) [x](javascript:alert(1))');
    expect(html).not.toContain('/logo.png');
    expect(html).toContain('src="https://cdn.test/b.png"');
    expect(html).not.toContain('javascript:');
  });

  it('adds the footer, escaped, to the HTML and the text', () => {
    const c = { markdown: 'Body', footer: 'Sent by <Ann> & co.' };
    expect(renderEmailHtml(c)).toContain('Sent by &lt;Ann&gt; &amp; co.');
    expect(renderEmailText(c)).toBe('Body\n\n--\nSent by <Ann> & co.\n');
  });
});

describe('sendEach', () => {
  const b = { subject: 'News', markdown: 'Hello', footer: 'Footer', fromName: 'Ann via FreeFlow', replyTo: 'ann@acme.test' };

  it('sends once per address and counts failures without stopping', async () => {
    const sent: OutgoingMail[] = [];
    const r = await sendEach(b, [{ address: 'a@x.test' }, { address: 'A@x.test' }, { address: 'bad@x.test' }, { address: 'c@x.test' }], async (m) => {
      if (m.to === 'bad@x.test') throw new Error('rejected');
      sent.push(m);
    });
    expect(r).toEqual({ sent: 2, failed: 1, failedAddresses: ['bad@x.test'] });
    expect(sent.map((m) => m.to)).toEqual(['a@x.test', 'c@x.test']);
    expect(sent[0]).toMatchObject({ subject: 'News', fromName: 'Ann via FreeFlow', replyTo: 'ann@acme.test' });
    expect(sent[0]!.html).toContain('Footer');
  });

  it('marks a test send in the subject', async () => {
    const sent: OutgoingMail[] = [];
    await sendTest(b, { address: 'ann@acme.test' }, async (m) => { sent.push(m); });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.subject).toBe(`${TEST_SUBJECT_PREFIX}News`);
  });
});

describe('withinWindow', () => {
  it('keeps only the times inside the window and checks the limit', () => {
    const now = 1_000_000;
    expect(withinWindow([now - 5000, now - 100], 1, 2, 1000, now)).toEqual({ kept: [now - 100], ok: true });
    expect(withinWindow([now - 100, now - 50], 1, 2, 1000, now).ok).toBe(false);
  });
});
