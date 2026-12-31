import { beforeEach, expect, it, vi } from 'vitest';
import * as Sentry from '@sentry/node';
import { errorDetails, initObservability, reportError } from '../../src/server/observability';

vi.mock('@sentry/node', () => ({ init: vi.fn(), captureException: vi.fn(), flush: vi.fn() }));

beforeEach(() => vi.clearAllMocks());

it('stays off without a DSN and outside production', () => {
  initObservability('', 'production', '1.2.3');
  initObservability('https://public@example.com/1', 'development', '1.2.3');
  initObservability('https://public@example.com/1', 'test', '1.2.3');
  expect(Sentry.init).not.toHaveBeenCalled();
});

it('reports a useful location without an exception message or request data', () => {
  initObservability('https://public@example.com/1', 'production', '1.2.3');
  const options = vi.mocked(Sentry.init).mock.calls[0]?.[0];
  expect(options).toMatchObject({
    defaultIntegrations: false,
    environment: 'production',
    release: 'v1.2.3',
  });

  const error = new Error('private note body\n    at forged-secret');
  error.stack = `Error: ${error.message}\n    at save (/app/src/server/note-service.ts:42:3)\n    at /app/src/server/app.ts:7:1`;
  reportError('request_failed', error, { requestId: 'request-123' });

  const [reported, context] = vi.mocked(Sentry.captureException).mock.calls[0] ?? [];
  expect(reported).toBeInstanceOf(Error);
  expect((reported as Error).stack).toBe(
    'Error: request_failed\n    at save (/app/src/server/note-service.ts:42:3)\n    at /app/src/server/app.ts:7:1',
  );
  expect(context).toEqual({ tags: { event: 'request_failed', requestId: 'request-123' } });

  const event = {
    type: undefined,
    request: { data: 'private note body' },
    user: { id: 'secret' },
    breadcrumbs: [{ message: 'secret' }],
    contexts: { privateData: { value: 'secret' } },
    extra: { body: 'secret' },
    server_name: 'my-laptop',
  };
  options?.beforeSend?.(event, { originalException: error });
  expect(event).toEqual({ type: undefined });
});

it('retains the database code without logging the rejected value', () => {
  const error = Object.assign(new Error('private note body\n    at fake (/private:1:1)'), {
    code: '22001',
  });
  error.stack = 'Error: ' + error.message + '\n    at insert (/server/notes.ts:8:4)';
  expect(errorDetails(error)).toEqual({
    code: '22001',
    frames: ['    at insert (/server/notes.ts:8:4)'],
  });
});
