// Shared helpers for server-side calls to upstream services. Only route handlers import
// this file. Browser code never calls these hosts directly.

export const UPSTREAM_TIMEOUT_MS = 8000;
export const USER_AGENT = 'Quitari/1.0';

export class UpstreamError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UpstreamError';
  }
}

/** GET a JSON document from an upstream host with a timeout. Throws UpstreamError on any failure. */
export async function fetchUpstreamJson(url: string, init: { headers?: Record<string, string> } = {}): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', ...init.headers },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      cache: 'no-store',
    });
  } catch {
    throw new UpstreamError('network error');
  }
  if (!res.ok) throw new UpstreamError(`upstream status ${res.status}`);
  try {
    return await res.json();
  } catch {
    throw new UpstreamError('upstream returned invalid JSON');
  }
}

/** Accepts an array only. Anything else is treated as an upstream failure. */
export function requireArray(json: unknown): unknown[] {
  if (!Array.isArray(json)) throw new UpstreamError('upstream did not return an array');
  return json;
}

export function jsonError(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}
