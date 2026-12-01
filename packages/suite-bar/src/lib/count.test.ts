import { describe, expect, it } from 'vitest';
import { COUNT_CAP, countLabel } from './count';

describe('countLabel', () => {
  it('shows the number up to the cap', () => {
    expect(countLabel(0)).toBe('0');
    expect(countLabel(42)).toBe('42');
    expect(countLabel(COUNT_CAP)).toBe('500');
  });
  it('stops at 500+ past the cap', () => {
    expect(countLabel(501)).toBe('500+');
    expect(countLabel(123456)).toBe('500+');
  });
});
