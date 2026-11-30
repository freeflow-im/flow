import { describe, expect, it } from 'vitest';
import { addedLine, mappingProblem, readLocation, sourceLabel, targetOptions, writeLocation } from './lib';
import type { Person } from './api';

describe('People helpers', () => {
  it('reads and writes the view in the address, keeping the organization', () => {
    expect(readLocation('?workspace=o1')).toEqual({ view: 'contacts', person: null, list: null });
    expect(readLocation('?view=people')).toEqual({ view: 'people', person: null, list: null });
    expect(readLocation('?person=p_1')).toEqual({ view: 'people', person: 'p_1', list: null });
    expect(writeLocation('?workspace=o1&contact=c1', { view: 'people', person: 'p_1', list: 'l_1' })).toBe('?workspace=o1&view=people&people_list=l_1&person=p_1');
    expect(writeLocation('?workspace=o1&view=people&person=p_1', { view: 'contacts', person: null, list: null })).toBe('?workspace=o1');
  });

  it('offers the built-in fields, the extra fields, new and skip', () => {
    const values = targetOptions([{ key: 'plan', label: 'Plan', type: 'text' }]).map((o) => o.value);
    expect(values).toEqual(['email', 'name', 'first_name', 'last_name', 'company', 'title', 'phone', 'website', 'timezone', 'avatarUrl', 'source', 'createdAt', 'optedOut', 'notes', 'field:plan', 'new', 'skip']);
  });

  it('needs one email column and no field twice', () => {
    expect(mappingProblem(['name', 'skip'])).toMatch(/email/);
    expect(mappingProblem(['email', 'name', 'name'])).toMatch(/same field/);
    expect(mappingProblem(['email', 'new', 'new', 'skip', 'skip'])).toBeNull();
  });

  it('says when a person was added and by whom, and when they last changed', () => {
    const p = { createdAt: '2026-11-03T10:00:00Z', updatedAt: '2026-11-29T10:00:00Z', createdBy: 'acct-ann', source: 'import' } as Person;
    expect(addedLine(p, () => 'Ann')).toMatch(/^Added .*2026 by Ann · changed .*2026$/);
    expect(addedLine({ ...p, createdBy: null }, () => undefined)).toMatch(/^Added .*2026 · changed .*2026$/);
  });

  it('reads the automatic sources in words and keeps any other as written', () => {
    expect(['manual', 'import', 'agent', 'app:crm', 'website'].map(sourceLabel)).toEqual(['Added by hand', 'Import', 'An agent', 'The crm app', 'website']);
  });
});
