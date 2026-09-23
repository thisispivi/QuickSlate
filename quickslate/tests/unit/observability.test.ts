import { expect, it, vi } from 'vitest';
import * as Sentry from '@sentry/node';
import { initObservability, reportError } from '../../src/server/observability';

vi.mock('@sentry/node', () => ({ init: vi.fn(), captureException: vi.fn(), flush: vi.fn() }));

it('reports a useful location without an exception message or request data', () => {
  initObservability('https://public@example.com/1');
  const options = vi.mocked(Sentry.init).mock.calls[0]?.[0];
  expect(options?.defaultIntegrations).toBe(false);
  expect(options?.sendDefaultPii).toBe(false);

  const error = new Error('private note body\n    at forged-secret');
  error.stack = 'Error: private note body\n    at src/server/note-service.ts:42:3';
  reportError('request_failed', error, 'request-123');

  const [reported, context] = vi.mocked(Sentry.captureException).mock.calls[0] ?? [];
  expect(reported).toBeInstanceOf(Error);
  expect((reported as Error).stack).toContain('note-service:42:3');
  expect((reported as Error).stack).not.toContain('private note body');
  expect(context).toEqual({ tags: { event: 'request_failed', requestId: 'request-123' } });

  const event = {
    type: undefined,
    request: { data: 'private note body' },
    user: { id: 'secret' },
    breadcrumbs: [{ message: 'secret' }],
    contexts: { privateData: { value: 'secret' } },
    extra: { body: 'secret' },
  };
  options?.beforeSend?.(event, { originalException: error });
  expect(event).toEqual({ type: undefined });
});
