import { HttpError } from './http-error.js';

const commonPasswords = new Set([
  '123456789012',
  '123456789012345',
  '1234567890123456',
  '123456789123',
  'password1234',
  'password123!',
  'qwerty123456',
  'qwertyuiop12',
  'qwertyuiopas',
  'iloveyou1234',
  'quickslate123',
]);

export function checkNewPassword(password: string) {
  if (commonPasswords.has(password.trim().toLowerCase()))
    throw new HttpError(400, 'commonPassword');
}
