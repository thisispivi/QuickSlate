import { expect, it } from 'vitest';
import { noteDateFormatter } from '../../src/features/notes/note-date';

it.each(['en', 'it'])('includes the year only outside the current year in %s', (locale) => {
  const format = noteDateFormatter(locale, new Date(2027, 0, 1));
  expect(format(new Date(2025, 0, 2))).toContain('2025');
  expect(format(new Date(2027, 0, 2))).not.toContain('2027');
});
