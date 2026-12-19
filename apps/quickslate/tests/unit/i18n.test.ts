import { describe, it, expect } from 'vitest';
import { translator } from '../../src/i18n/context';

describe('translations', () => {
  it('uses Italian and British translations with interpolation', () => {
    expect(translator('it-IT')('newNote')).toBe('Nuova nota');
    expect(translator('en-GB')('selected', { count: 2 })).toBe('2 selected');
    expect(translator('en-GB')('notes_other', { count: 1 })).toBe('1 note');
    expect(translator('en-GB')('notes_other', { count: 3 })).toBe('3 notes');
    expect(translator('it-IT')('notes_other', { count: 1 })).toBe('1 nota');
  });
});
