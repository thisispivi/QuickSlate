import { z } from 'zod';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    public tag?: string,
  ) {
    super(code);
  }
}

/**
 * Whether the server refused a request for good, so sending it again unchanged cannot succeed:
 * a 4xx other than 401 (sign in), 408 and 429 (try later) and 409 (conflict, handled by the caller).
 */
export function isPermanent(error: unknown) {
  return (
    error instanceof ApiError &&
    error.status >= 400 &&
    error.status < 500 &&
    ![401, 408, 409, 429].includes(error.status)
  );
}

/**
 * Calls the API. JSON requests allow at least 15 seconds and scale with body size; uploads (a `FormData` body) have no
 * fixed timeout. A timeout rejects with `ApiError(0, 'timeout')`, a network failure with
 * `ApiError(0, 'network')`.
 */
export async function api<T>(
  path: string,
  schema: z.ZodType<T>,
  options: RequestInit = {},
): Promise<T> {
  const upload = options.body instanceof FormData;
  const bytes = typeof options.body === 'string' ? new Blob([options.body]).size : 0;
  const timeout = Math.max(15_000, Math.ceil(bytes / 32768) * 1000);
  const response = await fetch(`/api${path}`, {
    ...(upload ? {} : { signal: AbortSignal.timeout(timeout) }),
    ...options,
    credentials: 'same-origin',
    headers: {
      'X-QuickSlate': '1',
      ...(upload ? {} : { 'Content-Type': 'application/json' }),
      ...options.headers,
    },
  }).catch((error: unknown) => {
    throw new ApiError(
      0,
      error instanceof DOMException && ['TimeoutError', 'AbortError'].includes(error.name)
        ? 'timeout'
        : 'network',
    );
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = z.object({ error: z.string(), tag: z.string().optional() }).safeParse(body);
    throw new ApiError(
      response.status,
      error.success ? error.data.error : 'server',
      error.data?.tag,
    );
  }
  return schema.parse(body);
}

export const okSchema = z.object({ ok: z.boolean() });
