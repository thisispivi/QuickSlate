import { z } from 'zod';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
  ) {
    super(code);
  }
}

export async function api<T>(
  path: string,
  schema: z.ZodType<T>,
  options: RequestInit = {},
): Promise<T> {
  const response = await fetch(`/api${path}`, {
    signal: AbortSignal.timeout(15_000),
    ...options,
    credentials: 'same-origin',
    headers: {
      'X-QuickSlate': '1',
      ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...options.headers,
    },
  });
  const body: unknown = await response.json();
  if (!response.ok) {
    const error = z.object({ error: z.string() }).safeParse(body);
    throw new ApiError(response.status, error.success ? error.data.error : 'server');
  }
  return schema.parse(body);
}

export const okSchema = z.object({ ok: z.boolean() });
