import { describe, expect, it } from 'vitest';
import { statusLine } from './SentEmails';
import { pastedImageUrls } from './imagePaste';
import type { Newsletter } from './api';

const n = (over: Partial<Newsletter>): Newsletter => ({
  id: 'n_1', listId: 'l_1', listName: 'Customers', subject: 'S', fromName: 'Acme', status: 'sent', total: 10, sent: 8, failed: 1, skipped: 1, pending: 0,
  createdBy: null, createdAt: '2026-11-29T10:00:00Z', ...over,
});

describe('sent emails', () => {
  it('says what became of a send', () => {
    expect(statusLine(n({}))).toBe('8 sent, 1 failed, 1 skipped');
    expect(statusLine(n({ failed: 0, skipped: 0, sent: 10 }))).toBe('10 sent');
    expect(statusLine(n({ status: 'sending', sent: 3, failed: 0, skipped: 1, pending: 6 }))).toBe('Sending — 4 of 10 done');
    expect(statusLine(n({ status: 'sending', sent: 3, failed: 0, skipped: 1, error: 'Waiting: quota' }))).toBe('Sending — 4 of 10 done · Waiting: quota');
    expect(statusLine(n({ status: 'cancelled', sent: 2, failed: 0, skipped: 8 }))).toBe('Stopped — 2 sent, 8 skipped');
  });

  it('finds the pasted newsletter images in a body, and no other image', () => {
    expect(pastedImageUrls('![a](https://app.test/v1/newsletter-images/o/abc.png) ![b](https://evil.test/x.png)')).toEqual(['https://app.test/v1/newsletter-images/o/abc.png']);
  });
});
