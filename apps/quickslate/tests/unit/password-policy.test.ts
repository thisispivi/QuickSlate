import { expect, it } from 'vitest';
import { checkNewPassword } from '../../src/server/password-policy';

it('rejects listed passwords only when setting a password', () => {
  expect(() => checkNewPassword('Password1234')).toThrow('commonPassword');
  expect(() => checkNewPassword('violet pencil beside the sink')).not.toThrow();
});
