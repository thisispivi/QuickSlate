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
