import { describe, it, expect } from 'vitest';
import { preferencesSchema } from '../../src/shared/contracts';
import { readConfig } from '../../src/server/config';

describe('configuration', () => {
  it('validates production origins and configuration', () => {
    expect(() =>
      readConfig({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgres://user:pass@localhost/db',
        APP_URL: 'http://example.com',
        SETUP_TOKEN: 'x'.repeat(30),
      }),
    ).toThrow('HTTPS');
    expect(() => readConfig({})).toThrow('Invalid configuration');
    expect(preferencesSchema.parse({}).theme).toBe('system');
  });
  it('rejects backup intervals that overflow the timer', () => {
    const config = (hours: string) =>
      readConfig({
        DATABASE_URL: 'postgres://localhost/db',
        APP_URL: 'http://localhost',
        SETUP_TOKEN: 'x'.repeat(30),
        BACKUP_INTERVAL_HOURS: hours,
      });
    expect(config('596').BACKUP_INTERVAL_HOURS).toBe(596);
    expect(() => config('597')).toThrow('BACKUP_INTERVAL_HOURS');
  });
  it('accepts only an age recipient for backup encryption', () => {
    const base = {
      DATABASE_URL: 'postgres://user:pass@localhost/db',
      APP_URL: 'http://localhost:15555',
      SETUP_TOKEN: 'x'.repeat(30),
    };
    const recipient = 'age1ql3z7hjy54pw3hyww5ayyfg7zqgvc7w3j2elw8zmrj2kg5sfn9aqmcac8p';
    const hybrid = `age1pq1${'q'.repeat(1950)}`;
    expect(readConfig(base).BACKUP_AGE_RECIPIENT).toBe('');
    expect(readConfig({ ...base, BACKUP_AGE_RECIPIENT: hybrid }).BACKUP_AGE_RECIPIENT).toBe(hybrid);
    expect(readConfig({ ...base, BACKUP_AGE_RECIPIENT: recipient }).BACKUP_AGE_RECIPIENT).toBe(
      recipient,
    );
    for (const value of ['ssh-ed25519 AAAA', 'age1short', `${recipient} `, recipient.toUpperCase()])
      expect(() => readConfig({ ...base, BACKUP_AGE_RECIPIENT: value })).toThrow(
        'BACKUP_AGE_RECIPIENT',
      );
  });
  it('requires TRUST_PROXY behind an HTTPS proxy in production', () => {
    const production = {
      NODE_ENV: 'production',
      DATABASE_URL: 'postgres://user:pass@localhost/db',
      APP_URL: 'https://notes.example.com',
      SETUP_TOKEN: 'x'.repeat(30),
    };
    expect(() => readConfig(production)).toThrow('TRUST_PROXY');
    expect(() => readConfig({ ...production, TRUST_PROXY: '  ' })).toThrow('TRUST_PROXY');
    expect(readConfig({ ...production, TRUST_PROXY: '172.18.0.1' }).TRUST_PROXY).toBe('172.18.0.1');
    expect(readConfig({ ...production, APP_URL: 'http://localhost:15555' }).APP_URL).toBe(
      'http://localhost:15555',
    );
    expect(readConfig({ ...production, NODE_ENV: 'development' }).APP_URL).toBe(
      'https://notes.example.com',
    );
  });
});
