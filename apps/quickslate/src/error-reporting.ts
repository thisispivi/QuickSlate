import { globalHandlersIntegration, init } from '@sentry/browser';
import type { ErrorEvent } from '@sentry/browser';
import { ApiError } from './features/sync/api';

declare const __APP_VERSION__: string;

/**
 * Reduces a browser error to its type and stack. Messages, page addresses and values
 * can hold note text, so everything else is dropped. Without a message, the innermost
 * frame keeps different errors of one type apart.
 */
export function onlyTypeAndStack(event: ErrorEvent): ErrorEvent {
  const values = (event.exception?.values ?? []).map(({ type, stacktrace, mechanism }) => ({
    ...(type && { type }),
    ...(mechanism && { mechanism: { type: mechanism.type, handled: mechanism.handled ?? false } }),
    ...(stacktrace && { stacktrace }),
    value: 'message removed',
  }));
  const top = values.at(-1)?.stacktrace?.frames?.at(-1);
  return {
    type: undefined,
    ...(event.event_id && { event_id: event.event_id }),
    ...(event.timestamp && { timestamp: event.timestamp }),
    ...(event.release && { release: event.release }),
    ...(event.environment && { environment: event.environment }),
    ...(event.debug_meta && { debug_meta: event.debug_meta }),
    ...(event.sdk && { sdk: event.sdk }),
    level: 'error',
    platform: 'javascript',
    exception: { values },
    fingerprint: [
      '{{ default }}',
      [top?.filename, top?.lineno, top?.colno].filter(Boolean).join(':'),
    ],
  };
}

/** Whether a request never reached the server: the visitor is offline, which the app cannot fix. */
export function isConnectionLoss(error: unknown) {
  return error instanceof ApiError && error.status === 0;
}

/** Reports uncaught errors from the production build. The demo and development never report. */
export function startErrorReporting() {
  const dsn: unknown = import.meta.env.VITE_BUGSINK_DSN;
  if (import.meta.env.MODE !== 'production' || typeof dsn !== 'string' || !dsn) return;
  init({
    dsn,
    environment: 'production',
    release: `v${__APP_VERSION__}`,
    defaultIntegrations: false,
    integrations: [globalHandlersIntegration()],
    sendClientReports: false,
    dataCollection: { userInfo: false },
    beforeSend: (event, { originalException }) =>
      isConnectionLoss(originalException) ? null : onlyTypeAndStack(event),
  });
}
