// "Finish setup later": the per-organization choice Home reads before sending a person back to setup.
import { beforeEach, describe, expect, it } from 'vitest';
import { clearPutOff, putOffSetup, setupPutOff } from './later';

describe('finish setup later', () => {
  beforeEach(() => localStorage.clear());

  it('is remembered per organization and cleared when setup is finished', () => {
    expect(setupPutOff('org-a')).toBe(false);
    putOffSetup('org-a');
    putOffSetup('org-a');
    expect(setupPutOff('org-a')).toBe(true);
    expect(setupPutOff('org-b')).toBe(false);
    putOffSetup('org-b');
    clearPutOff('org-a');
    expect(setupPutOff('org-a')).toBe(false);
    expect(setupPutOff('org-b')).toBe(true);
    clearPutOff('org-b');
    expect(localStorage.getItem('flow.home.setupLater')).toBeNull();
  });

  it('reads a damaged value as nothing put off', () => {
    localStorage.setItem('flow.home.setupLater', '{not json');
    expect(setupPutOff('org-a')).toBe(false);
    localStorage.setItem('flow.home.setupLater', '{"org-a":true}');
    expect(setupPutOff('org-a')).toBe(false);
  });
});
