import * as Sentry from '@sentry/node';

export function initObservability(dsn: string) {
  if (!dsn) return;
  Sentry.init({
    dsn,
    defaultIntegrations: false,
    sendDefaultPii: false,
    tracesSampleRate: 0,
    beforeSend(event) {
      delete event.request;
      delete event.user;
      delete event.breadcrumbs;
      delete event.contexts;
      delete event.extra;
      return event;
    },
  });
}

export function reportError(event: string, error: unknown, requestId?: string) {
  const safe = new Error(event);
  safe.name = error instanceof Error ? error.constructor.name : 'UnknownError';
  const location =
    error instanceof Error
      ? error.stack?.match(
          /(?:src|dist[\\/]server[\\/]src)[\\/]server[\\/]([a-z-]+)\.(?:ts|js):(\d+):(\d+)/,
        )
      : null;
  if (location)
    safe.stack = `${safe.name}: ${event}\n    at ${location[1]}:${location[2]}:${location[3]}`;
  Sentry.captureException(safe, { tags: { event, ...(requestId && { requestId }) } });
}

export async function flushErrors() {
  await Sentry.flush(2000);
}
