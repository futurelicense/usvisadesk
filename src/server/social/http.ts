/** Small helpers for calling the platforms' APIs. */

export class SocialApiError extends Error {
  constructor(
    message: string,
    /** True when trying again later might work (rate limits, outages). */
    readonly retry = false,
    /** True when the account must be connected again. */
    readonly reauth = false,
  ) {
    super(message);
  }
}

export async function readJson<T>(res: Response): Promise<T> {
  const text = await res.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new SocialApiError(`Unexpected reply (HTTP ${res.status}).`, res.status >= 500 || res.status === 429);
  }
}

export function fail(res: Response, detail: string): never {
  const retry = res.status === 429 || res.status >= 500;
  const reauth = res.status === 401;
  throw new SocialApiError(detail.slice(0, 300) || `HTTP ${res.status}`, retry, reauth);
}

/** Only these hosts get our files or tokens, whatever an API reply says. */
export function assertHost(url: string, allowed: RegExp): string {
  const u = new URL(url);
  if (u.protocol !== "https:" || !allowed.test(u.hostname)) throw new SocialApiError(`Refused to send to ${u.hostname}.`);
  return url;
}

export const TIMEOUT = (ms = 30_000) => AbortSignal.timeout(ms);
