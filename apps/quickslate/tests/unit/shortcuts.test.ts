import { describe, expect, it } from 'vitest';
import {
  comboOf,
  conflictOf,
  resolveBindings,
  shortcutProblem,
} from '../../src/features/workspace/shortcuts';

const press = (key: string, code: string, modifiers: Partial<KeyboardEvent> = {}) => ({
  key,
  code,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...modifiers,
});

describe('keyboard shortcuts', () => {
  it('reads key presses the way bindings are stored', () => {
    expect(comboOf(press('k', 'KeyK', { ctrlKey: true }))).toBe('Ctrl K');
    expect(comboOf(press('k', 'KeyK', { metaKey: true }))).toBe('Ctrl K');
    expect(comboOf(press('∂', 'KeyD', { altKey: true }))).toBe('Alt D');
    expect(comboOf(press('K', 'KeyK', { ctrlKey: true, shiftKey: true }))).toBe('Ctrl Shift K');
    expect(comboOf(press('?', 'Slash', { shiftKey: true }))).toBe('?');
    expect(comboOf(press('PageDown', 'PageDown', { altKey: true }))).toBe('Alt PageDown');
    expect(comboOf(press('!', 'Digit1', { altKey: true, shiftKey: true }))).toBe('Alt Shift 1');
    expect(comboOf(press('Shift', 'ShiftLeft', { shiftKey: true }))).toBeNull();
  });

  it('rejects keys that would break typing or belong to the browser', () => {
    expect(shortcutProblem('Ctrl J')).toBeNull();
    expect(shortcutProblem('/')).toBeNull();
    expect(shortcutProblem('F2')).toBeNull();
    expect(shortcutProblem('Enter')).toBe('invalid');
    expect(shortcutProblem('Shift Tab')).toBe('invalid');
    expect(shortcutProblem('Ctrl T')).toBe('reserved');
  });

  it('applies valid overrides and finds conflicts', () => {
    const bindings = resolveBindings({
      newNote: 'Ctrl J',
      jumpTab: 'Ctrl 1',
      closeTab: 'Ctrl T',
      unknown: 'Alt X',
    });
    expect(bindings.newNote).toBe('Ctrl J');
    expect(bindings.jumpTab).toBe('Alt 1…9');
    expect(bindings.closeTab).toBe('Alt W');
    expect(conflictOf('commands', 'Ctrl J', bindings)).toBe('newNote');
    expect(conflictOf('newNote', 'Ctrl J', bindings)).toBeNull();
    expect(conflictOf('newNote', 'Alt 3', bindings)).toBe('jumpTab');
    expect(conflictOf('newNote', 'Alt N', bindings)).toBeNull();
  });
});
