import * as Sentry from '@sentry/node';

const frame = /^\s+at .+:\d+:\d+\)?$/;

/** Turns on error reports for one project. Only production reports, even when a DSN is set. */
export function initObservability(dsn: string, environment: string, release: string) {
  if (!dsn || environment !== 'production') return;
  Sentry.init({
    dsn,
    environment,
    release: `v${release}`,
    defaultIntegrations: false,
    sendClientReports: false,
    tracesSampleRate: 0,
    beforeSend(event) {
      delete event.request;
      delete event.user;
      delete event.breadcrumbs;
      delete event.contexts;
      delete event.extra;
      delete event.server_name;
      return event;
    },
  });
}

export function errorDetails(error: unknown) {
  const code =
    error instanceof Error &&
    'code' in error &&
    typeof error.code === 'string' &&
    /^[A-Z0-9_]{2,32}$/.test(error.code)
      ? error.code
      : undefined;
  const frames =
    error instanceof Error
      ? (error.stack ?? '')
          .replace(error.message, '')
          .split('\n')
          .filter((line) => frame.test(line))
      : [];
  return { code, frames };
}

/**
 * Reports an error as its type, stack and the given event name. The message is left out
 * because it can quote a note or a credential, also from the copy that starts the stack.
 */
export function reportError(event: string, error: unknown, tags: Record<string, string> = {}) {
  const safe = new Error(event);
  safe.name = error instanceof Error ? error.constructor.name : 'UnknownError';
  const { frames } = errorDetails(error);
  safe.stack = [`${safe.name}: ${event}`, ...frames].join('\n');
  Sentry.captureException(safe, { tags: { event, ...tags } });
}

export async function flushErrors() {
  await Sentry.flush(2000);
}
