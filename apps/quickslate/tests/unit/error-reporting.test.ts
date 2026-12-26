import { expect, it } from 'vitest';
import { isConnectionLoss, onlyTypeAndStack } from '../../src/error-reporting';
import { ApiError } from '../../src/features/sync/api';

it('ignores a lost connection but not a server failure', () => {
  expect(isConnectionLoss(new ApiError(0, 'network'))).toBe(true);
  expect(isConnectionLoss(new ApiError(500, 'server'))).toBe(false);
  expect(isConnectionLoss(new TypeError('boom'))).toBe(false);
});

it('keeps only the type, stack, release and environment of a browser error', () => {
  const stacktrace = {
    frames: [{ filename: 'https://notes.example/assets/index.js', lineno: 1, colno: 90 }],
  };
  const reported = onlyTypeAndStack({
    type: undefined,
    event_id: 'abc',
    release: 'v1.2.3',
    environment: 'production',
    message: 'private note body',
    transaction: '/notes/private',
    request: { url: 'https://notes.example/?q=private' },
    user: { ip_address: '192.0.2.1' },
    tags: { private: 'yes' },
    extra: { __serialized__: { body: 'private' } },
    breadcrumbs: [{ message: 'private' }],
    contexts: { private: { value: 'private' } },
    exception: {
      values: [
        {
          type: 'TypeError',
          value: 'private note body',
          mechanism: { type: 'auto.browser.global_handlers.onerror', data: { body: 'private' } },
          stacktrace,
        },
      ],
    },
  });

  expect(JSON.stringify(reported)).not.toContain('private');
  expect(reported).toMatchObject({
    event_id: 'abc',
    release: 'v1.2.3',
    environment: 'production',
    exception: { values: [{ type: 'TypeError', value: 'message removed', stacktrace }] },
    fingerprint: ['{{ default }}', 'https://notes.example/assets/index.js:1:90'],
  });
});
