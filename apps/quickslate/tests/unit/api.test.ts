import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { api, ApiError, isPermanent } from '../../src/features/sync/api';

const okBody = () => new Response(JSON.stringify({ ok: true }), { status: 200 });

describe('api', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('times out JSON requests but not uploads', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(() => Promise.resolve(okBody()));
    vi.stubGlobal('fetch', fetch);
    await api('/x', z.object({ ok: z.boolean() }));
    await api('/x', z.object({ ok: z.boolean() }), { method: 'POST', body: new FormData() });
    expect(fetch.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
    expect(fetch.mock.calls[1]?.[1]?.signal).toBeUndefined();
  });

  it('allows more time for larger saves', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(okBody()));
    using timeout = vi.spyOn(AbortSignal, 'timeout');
    for (const body of ['{}', 'x'.repeat(2_000_000)])
      await api('/notes/1', z.unknown(), { method: 'PUT', body });
    expect(timeout.mock.calls[0]?.[0]).toBe(15000);
    expect(timeout.mock.calls[1]?.[0]).toBeGreaterThan(15000);
  });

  it('names timeouts and network failures', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new DOMException('late', 'TimeoutError')));
    await expect(api('/x', z.unknown())).rejects.toMatchObject({ status: 0, code: 'timeout' });
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
    await expect(api('/x', z.unknown())).rejects.toMatchObject({ status: 0, code: 'network' });
  });

  it('reports a non-JSON error response with its status', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.resolve(new Response('Payload Too Large', { status: 413 })),
    );
    await expect(api('/x', z.unknown())).rejects.toMatchObject({ status: 413, code: 'server' });
  });

  it('treats only refusals that cannot change on retry as permanent', () => {
    expect(isPermanent(new ApiError(400, 'folderMissing'))).toBe(true);
    expect(isPermanent(new ApiError(413, 'server'))).toBe(true);
    for (const status of [0, 401, 408, 409, 429, 500, 503])
      expect(isPermanent(new ApiError(status, 'x'))).toBe(false);
    expect(isPermanent(new Error('x'))).toBe(false);
  });
});
