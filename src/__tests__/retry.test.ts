/**
 * Behaviour spec for issue #20 — optional retry with exponential backoff + jitter.
 *
 * Contract pinned here:
 * - `createRentmanClient({ retry: { attempts, baseDelayMs } })`; both fields optional
 *   (defaults: attempts = 3, baseDelayMs = 500). `attempts` = max number of RETRIES,
 *   so the total number of fetch calls is `attempts + 1`.
 * - Without `retry` the behaviour is unchanged: no retries at all.
 * - Read requests (GET, incl. cursor pagination via `next_page_url`) are retried on
 *   429, 503, 504 and network errors (fetch rejects).
 * - Write requests (POST / PUT / PATCH / DELETE) are retried ONLY on 429: after a
 *   503 / 504 / network error the write may already have been executed, so a retry
 *   could duplicate it (issue comment 2026-11-25).
 * - Other 4xx (and 500) are never retried.
 * - Backoff: `delay = baseDelayMs * 2^retryIndex + Math.random() * baseDelayMs`
 *   (retryIndex = 0 for the first retry).
 * - `Retry-After` on a 429 is respected (delta-seconds and HTTP-date forms).
 * - When the retries are exhausted the last error is thrown as normal
 *   (`RentmanApiError` for HTTP errors, the original error for network failures).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRentmanClient, RentmanApiError } from '../client.js';
import type { RentmanClientOptions, RetryOptions } from '../client.js';

type FetchMock = ReturnType<typeof vi.fn>;

const okList = { data: [{ id: 1 }], itemCount: 1, limit: 300, offset: 0 };
const okItem = { data: { id: 7, name: 'x' } };

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    statusText: String(status),
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

/** Builds a fetch mock that answers with the given sequence; the last entry repeats. */
function sequenceFetch(...steps: Array<Response | Error | (() => Response | Error)>): FetchMock {
  let i = 0;
  return vi.fn().mockImplementation(() => {
    const step = steps[Math.min(i, steps.length - 1)];
    i += 1;
    const value = typeof step === 'function' ? step() : step;
    // Responses can only be read once, so clone when the same instance repeats.
    if (value instanceof Response) return Promise.resolve(value.clone());
    return Promise.reject(value);
  });
}

function client(fetchMock: FetchMock, retry?: RetryOptions) {
  const opts: RentmanClientOptions = {
    token: 't',
    baseUrl: 'https://api.test',
    fetch: fetchMock as unknown as typeof fetch,
    ...(retry !== undefined ? { retry } : {}),
  };
  return createRentmanClient(opts);
}

/** Settle a promise without triggering unhandled-rejection noise while timers are faked. */
function settle<T>(p: Promise<T>): Promise<{ ok: true; value: T } | { ok: false; error: unknown }> {
  return p.then(
    (value) => ({ ok: true as const, value }),
    (error: unknown) => ({ ok: false as const, error }),
  );
}

async function runToEnd<T>(p: Promise<T>) {
  const settled = settle(p);
  await vi.runAllTimersAsync();
  return settled;
}

const netError = () => new TypeError('fetch failed');

describe('retry option (issue #20)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  // -------------------------------------------------------------------------
  // Type surface
  // -------------------------------------------------------------------------

  it('accepts a `retry` option on RentmanClientOptions with optional fields', () => {
    const full: RentmanClientOptions = { token: 't', retry: { attempts: 3, baseDelayMs: 500 } };
    const empty: RentmanClientOptions = { token: 't', retry: {} };
    expect(full.retry?.attempts).toBe(3);
    expect(empty.retry).toEqual({});
  });

  // -------------------------------------------------------------------------
  // Default: unchanged behaviour
  // -------------------------------------------------------------------------

  describe('without `retry` (default)', () => {
    it.each([429, 503, 504])('does not retry a GET that returns %i', async (status) => {
      const fetchMock = sequenceFetch(jsonResponse(status, { error: 'x' }), jsonResponse(200, okList));
      const res = await runToEnd(client(fetchMock).equipment.list());
      expect(res.ok).toBe(false);
      expect((res as { error: unknown }).error).toBeInstanceOf(RentmanApiError);
      expect(((res as { error: RentmanApiError }).error).status).toBe(status);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('does not retry a network error', async () => {
      const fetchMock = sequenceFetch(netError(), jsonResponse(200, okList));
      const res = await runToEnd(client(fetchMock).equipment.list());
      expect(res.ok).toBe(false);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  });

  // -------------------------------------------------------------------------
  // Read requests (GET)
  // -------------------------------------------------------------------------

  describe('GET requests', () => {
    it.each([429, 503, 504])('retries after %i and resolves with the successful response', async (status) => {
      const fetchMock = sequenceFetch(jsonResponse(status, { error: 'x' }), jsonResponse(200, okList));
      const res = await runToEnd(client(fetchMock, { attempts: 3, baseDelayMs: 10 }).equipment.list());
      expect(res).toEqual({ ok: true, value: okList });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('retries after a network error (fetch rejects) and resolves', async () => {
      const fetchMock = sequenceFetch(netError(), netError(), jsonResponse(200, okList));
      const res = await runToEnd(client(fetchMock, { attempts: 3, baseDelayMs: 10 }).equipment.list());
      expect(res).toEqual({ ok: true, value: okList });
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it('retries on the single-item getById endpoint too', async () => {
      const fetchMock = sequenceFetch(jsonResponse(429, {}), jsonResponse(200, okItem));
      const res = await runToEnd(client(fetchMock, { attempts: 1, baseDelayMs: 10 }).equipment.getById(7));
      expect(res).toEqual({ ok: true, value: okItem });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('re-sends the same URL and Authorization header on each attempt', async () => {
      const fetchMock = sequenceFetch(jsonResponse(503, {}), jsonResponse(200, okList));
      await runToEnd(client(fetchMock, { attempts: 1, baseDelayMs: 10 }).equipment.list());
      expect(fetchMock).toHaveBeenCalledTimes(2);
      const [url1, init1] = fetchMock.mock.calls[0] as [string, RequestInit];
      const [url2, init2] = fetchMock.mock.calls[1] as [string, RequestInit];
      expect(url2).toBe(url1);
      expect((init2.headers as Record<string, string>)['Authorization']).toBe(
        (init1.headers as Record<string, string>)['Authorization'],
      );
    });

    it('retries a cursor-pagination page fetched via next_page_url', async () => {
      const page1 = { data: [{ id: 1 }], itemCount: 1, limit: 1, offset: 0, next_page_url: 'https://api.rentman.net/equipment?cursor=abc' };
      const page2 = { data: [{ id: 2 }], itemCount: 1, limit: 1, offset: 0, next_page_url: null };
      const fetchMock = sequenceFetch(
        jsonResponse(200, page1),
        jsonResponse(429, {}),
        jsonResponse(200, page2),
      );
      const res = await runToEnd(client(fetchMock, { attempts: 2, baseDelayMs: 10 }).equipment.listAll());
      expect(res.ok).toBe(true);
      expect((res as { value: Array<{ id: number }> }).value.map((x) => x.id)).toEqual([1, 2]);
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it('throws RentmanApiError with the last status once retries are exhausted', async () => {
      const fetchMock = sequenceFetch(jsonResponse(429, { error: 'rate limited' }));
      const res = await runToEnd(client(fetchMock, { attempts: 2, baseDelayMs: 10 }).equipment.list());
      expect(res.ok).toBe(false);
      const err = (res as { error: unknown }).error;
      expect(err).toBeInstanceOf(RentmanApiError);
      expect((err as RentmanApiError).status).toBe(429);
      expect((err as RentmanApiError).body).toEqual({ error: 'rate limited' });
      // 1 initial attempt + 2 retries
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it('rethrows the original network error once retries are exhausted', async () => {
      const fetchMock = sequenceFetch(netError);
      const res = await runToEnd(client(fetchMock, { attempts: 2, baseDelayMs: 10 }).equipment.list());
      expect(res.ok).toBe(false);
      const err = (res as { error: unknown }).error;
      expect(err).toBeInstanceOf(TypeError);
      expect((err as Error).message).toBe('fetch failed');
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it.each([400, 401, 403, 404, 409, 422, 500])('does not retry non-retryable status %i', async (status) => {
      const fetchMock = sequenceFetch(jsonResponse(status, { error: 'x' }), jsonResponse(200, okList));
      const res = await runToEnd(client(fetchMock, { attempts: 3, baseDelayMs: 10 }).equipment.list());
      expect(res.ok).toBe(false);
      expect(((res as { error: RentmanApiError }).error).status).toBe(status);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('attempts: 0 disables retries', async () => {
      const fetchMock = sequenceFetch(jsonResponse(429, {}), jsonResponse(200, okList));
      const res = await runToEnd(client(fetchMock, { attempts: 0, baseDelayMs: 10 }).equipment.list());
      expect(res.ok).toBe(false);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('uses defaults attempts = 3 and baseDelayMs = 500 when `retry: {}`', async () => {
      const fetchMock = sequenceFetch(jsonResponse(503, {}));
      const p = settle(client(fetchMock, {}).equipment.list());
      await vi.advanceTimersByTimeAsync(0);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(499);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      await vi.runAllTimersAsync();
      const res = await p;
      expect(res.ok).toBe(false);
      expect(fetchMock).toHaveBeenCalledTimes(4);
    });
  });

  // -------------------------------------------------------------------------
  // Backoff timing
  // -------------------------------------------------------------------------

  describe('exponential backoff with jitter', () => {
    it('doubles the delay on each retry (Math.random = 0 → 100, 200, 400 ms)', async () => {
      const fetchMock = sequenceFetch(jsonResponse(503, {}));
      const p = settle(client(fetchMock, { attempts: 3, baseDelayMs: 100 }).equipment.list());

      await vi.advanceTimersByTimeAsync(0);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(99);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1); // t = 100
      expect(fetchMock).toHaveBeenCalledTimes(2);

      await vi.advanceTimersByTimeAsync(199);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1); // t = 300
      expect(fetchMock).toHaveBeenCalledTimes(3);

      await vi.advanceTimersByTimeAsync(399);
      expect(fetchMock).toHaveBeenCalledTimes(3);
      await vi.advanceTimersByTimeAsync(1); // t = 700
      expect(fetchMock).toHaveBeenCalledTimes(4);

      const res = await p;
      expect(res.ok).toBe(false);
      expect(((res as { error: RentmanApiError }).error).status).toBe(503);
    });

    it('adds Math.random() * baseDelayMs jitter to each delay', async () => {
      vi.mocked(Math.random).mockReturnValue(0.5);
      const fetchMock = sequenceFetch(jsonResponse(504, {}), jsonResponse(200, okList));
      const p = settle(client(fetchMock, { attempts: 1, baseDelayMs: 100 }).equipment.list());

      await vi.advanceTimersByTimeAsync(0);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(149);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1); // 100 * 2^0 + 0.5 * 100 = 150
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(await p).toEqual({ ok: true, value: okList });
    });
  });

  // -------------------------------------------------------------------------
  // Retry-After
  // -------------------------------------------------------------------------

  describe('Retry-After on 429', () => {
    it('waits the number of seconds given in Retry-After instead of the short backoff', async () => {
      const fetchMock = sequenceFetch(jsonResponse(429, {}, { 'Retry-After': '2' }), jsonResponse(200, okList));
      const p = settle(client(fetchMock, { attempts: 3, baseDelayMs: 10 }).equipment.list());

      await vi.advanceTimersByTimeAsync(0);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1999);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(await p).toEqual({ ok: true, value: okList });
    });

    it('supports the HTTP-date form of Retry-After', async () => {
      vi.setSystemTime(new Date('2026-12-05T10:00:00Z'));
      const retryAt = new Date('2026-12-05T10:00:03Z').toUTCString();
      const fetchMock = sequenceFetch(jsonResponse(429, {}, { 'Retry-After': retryAt }), jsonResponse(200, okList));
      const p = settle(client(fetchMock, { attempts: 3, baseDelayMs: 10 }).equipment.list());

      await vi.advanceTimersByTimeAsync(0);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(2999);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(await p).toEqual({ ok: true, value: okList });
    });

    it('falls back to the exponential backoff when Retry-After is missing or invalid', async () => {
      const fetchMock = sequenceFetch(jsonResponse(429, {}, { 'Retry-After': 'not-a-date' }), jsonResponse(200, okList));
      const p = settle(client(fetchMock, { attempts: 1, baseDelayMs: 100 }).equipment.list());

      await vi.advanceTimersByTimeAsync(0);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(100);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(await p).toEqual({ ok: true, value: okList });
    });
  });

  // -------------------------------------------------------------------------
  // Write requests: only 429 is retryable
  // -------------------------------------------------------------------------

  describe('write requests (POST / PUT / DELETE)', () => {
    const writes: ReadonlyArray<{ name: string; method: 'POST' | 'PUT' | 'DELETE'; call: (c: ReturnType<typeof client>) => Promise<unknown> }> = [
      { name: 'POST (create)', method: 'POST', call: (c: ReturnType<typeof client>) => c.contacts.create({ displayname: 'A' }) },
      { name: 'PUT (update)', method: 'PUT', call: (c: ReturnType<typeof client>) => c.contacts.update(7, { displayname: 'B' }) },
      { name: 'DELETE', method: 'DELETE', call: (c: ReturnType<typeof client>) => c.contacts.delete(7) },
    ];

    describe.each(writes)('$name', ({ method, call }) => {
      it('is retried after 429', async () => {
        const success = method === 'DELETE' ? jsonResponse(204, null) : jsonResponse(200, okItem);
        const fetchMock = sequenceFetch(jsonResponse(429, {}), success);
        const res = await runToEnd(call(client(fetchMock, { attempts: 3, baseDelayMs: 10 })));
        expect(res.ok).toBe(true);
        expect(fetchMock).toHaveBeenCalledTimes(2);
        for (const [, init] of fetchMock.mock.calls as Array<[string, RequestInit]>) {
          expect(init.method).toBe(method);
        }
      });

      it.each([503, 504])('is NOT retried after %i (the write may already have been applied)', async (status) => {
        const fetchMock = sequenceFetch(jsonResponse(status, {}), jsonResponse(200, okItem));
        const res = await runToEnd(call(client(fetchMock, { attempts: 3, baseDelayMs: 10 })));
        expect(res.ok).toBe(false);
        expect(((res as { error: RentmanApiError }).error).status).toBe(status);
        expect(fetchMock).toHaveBeenCalledTimes(1);
      });

      it('is NOT retried after a network error', async () => {
        const fetchMock = sequenceFetch(netError(), jsonResponse(200, okItem));
        const res = await runToEnd(call(client(fetchMock, { attempts: 3, baseDelayMs: 10 })));
        expect(res.ok).toBe(false);
        expect((res as { error: unknown }).error).toBeInstanceOf(TypeError);
        expect(fetchMock).toHaveBeenCalledTimes(1);
      });
    });

    it('re-sends the same body on a retried POST', async () => {
      const fetchMock = sequenceFetch(jsonResponse(429, {}), jsonResponse(200, okItem));
      await runToEnd(client(fetchMock, { attempts: 1, baseDelayMs: 10 }).contacts.create({ displayname: 'A' }));
      expect(fetchMock).toHaveBeenCalledTimes(2);
      const bodies = (fetchMock.mock.calls as Array<[string, RequestInit]>).map(([, init]) => init.body);
      expect(bodies[1]).toBe(bodies[0]);
    });
  });
});

describe('retry option validation (issue #20)', () => {
  it.each([
    { attempts: -1 },
    { attempts: 1.5 },
    { attempts: Number.NaN },
    { baseDelayMs: -1 },
    { baseDelayMs: Number.POSITIVE_INFINITY },
  ])('rejects invalid retry options %o with a RangeError', (retry) => {
    expect(() => createRentmanClient({ token: 't', retry })).toThrow(RangeError);
  });

  it('accepts attempts: 0 and baseDelayMs: 0', () => {
    expect(() => createRentmanClient({ token: 't', retry: { attempts: 0, baseDelayMs: 0 } })).not.toThrow();
  });
});
