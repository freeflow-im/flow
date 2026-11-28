import { describe, expect, it } from 'vitest';
import { finishedTitle } from './ImportProgress.tsx';

describe('the progress card title', () => {
  it('says what was uploaded, and what was there already, apart from failures', () => {
    expect(finishedTitle(3, 3, 0)).toBe('3 files uploaded');
    expect(finishedTitle(1, 1, 0)).toBe('1 file uploaded');
    expect(finishedTitle(3, 2, 0)).toBe('2 of 3 uploaded');
    expect(finishedTitle(3, 2, 1)).toBe('2 uploaded, 1 already there');
    expect(finishedTitle(4, 2, 1)).toBe('2 of 4 uploaded, 1 already there');
    expect(finishedTitle(1, 0, 1)).toBe('Already there');
    expect(finishedTitle(2, 0, 2)).toBe('2 already there');
  });
});
