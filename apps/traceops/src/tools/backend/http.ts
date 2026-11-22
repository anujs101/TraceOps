import { LIMITS } from '@traceops/contracts';

/** Injectable so tests replay fixtures instead of touching a network. */
export type FetchFn = typeof fetch;

export type BackendDeps = {
  fetch?: FetchFn;
  /** Per-attempt timeout; default LIMITS.backendTimeoutMs (tools.md §1). */
  timeoutMs?: number;
  signal?: AbortSignal;
  /** Investigation deadline (epoch ms). Caps each attempt's timeout; no attempt starts after it. */
  deadline?: number;
};

/**
 * kind tells the caller what went wrong without exposing URLs or queries:
 *  network  fetch rejected (after one retry), timeout  per-attempt timeout (not retried),
 *  aborted  the caller's signal fired (never retried), http  non-JSON or unexpected HTTP body,
 *  backend  Prometheus/Loki answered with its own error, parse  2xx body did not match the schema.
 */
export type BackendErrorKind = 'network' | 'timeout' | 'aborted' | 'http' | 'backend' | 'parse';
export type BackendResult<T> = { ok: true; data: T } | { ok: false; kind: BackendErrorKind; message: string };

export const fail = <K extends BackendErrorKind>(kind: K, message: string): { ok: false; kind: K; message: string } => ({ ok: false, kind, message });

type Raw = { ok: true; status: number; body: unknown } | { ok: false; kind: 'network' | 'timeout' | 'aborted'; message: string };

/**
 * GET a URL and parse the body as JSON. One retry, only on a network error
 * (fetch rejected); a timeout is not retried. Any HTTP response, including 4xx/5xx, is
 * returned as-is: Prometheus reports query errors as a JSON body on HTTP 400.
 */
export async function getJson(url: URL, headers: Record<string, string>, deps: BackendDeps): Promise<Raw> {
  const doFetch = deps.fetch ?? fetch;
  const timeoutMs = deps.timeoutMs ?? LIMITS.backendTimeoutMs;
  let last: Raw = { ok: false, kind: 'network', message: 'request failed' };

  for (let attempt = 0; attempt < 2; attempt++) {
    if (deps.signal?.aborted) return { ok: false, kind: 'aborted', message: 'aborted' };
    const left = deps.deadline === undefined ? Infinity : deps.deadline - Date.now();
    if (left <= 0) return { ok: false, kind: 'timeout', message: 'investigation deadline reached' };
    const attemptMs = Math.min(timeoutMs, left);
    const timeout = AbortSignal.timeout(attemptMs);
    const signal = deps.signal ? AbortSignal.any([deps.signal, timeout]) : timeout;
    try {
      const res = await doFetch(url, { method: 'GET', headers, signal });
      const text = await res.text();
      try {
        return { ok: true, status: res.status, body: JSON.parse(text) };
      } catch {
        return { ok: true, status: res.status, body: undefined }; // not JSON; caller reports kind 'http'
      }
    } catch (e) {
      if (deps.signal?.aborted) return { ok: false, kind: 'aborted', message: 'aborted' };
      // tools.md §1: the single retry is for network errors only. A timeout already spent its budget.
      if (timeout.aborted) return { ok: false, kind: 'timeout', message: `timed out after ${Math.round(attemptMs)} ms` };
      last = { ok: false, kind: 'network', message: e instanceof Error ? e.message.slice(0, 120) : 'request failed' };
    }
  }
  return last;
}
