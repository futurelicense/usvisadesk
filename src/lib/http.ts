import "../server/network";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import { resolvePublicUrl, UnsafeUrlError } from "../server/net";

export const USER_AGENT = "Syntra/1.2 (industry news and official updates aggregator)";
const FETCH_TIMEOUT_MS = 30_000;
const RETRY_DELAY_MS = 2_000;
const MAX_RESPONSE_BYTES = 10_000_000;
const REDIRECTS = [301, 302, 303, 307, 308];

export type FetchOptions = {
  /** For text: stop reading at the size limit and keep what arrived, instead of failing. */
  truncate?: boolean;
};

/** Pin the connection to a checked address; a second DNS lookup could be rebound to a private IP. */
async function fetchHop(url: string, accept: string, signal: AbortSignal, options: FetchOptions): Promise<Response> {
  const { parsed, addresses } = await resolvePublicUrl(url);
  return new Promise((resolve, reject) => {
    const request = (parsed.protocol === "https:" ? https : http).request(parsed, {
      headers: { Accept: accept, "User-Agent": USER_AGENT, "Accept-Encoding": "identity" },
      signal,
      agent: false,
      lookup: (_host, _options, callback) => callback(null, addresses[0], net.isIP(addresses[0])),
    }, async (incoming) => {
      try {
        const status = incoming.statusCode ?? 502;
        const headers = new Headers();
        for (const [name, value] of Object.entries(incoming.headers)) {
          if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(", ") : value);
        }
        if (REDIRECTS.includes(status)) {
          incoming.destroy();
          resolve(new Response(null, { status, headers }));
          return;
        }
        const encoding = headers.get("content-encoding");
        const decoder = encoding === "gzip" ? createGunzip() : encoding === "deflate" ? createInflate() : encoding === "br" ? createBrotliDecompress() : null;
        if (decoder) incoming.on("error", (error) => decoder.destroy(error));
        const stream = decoder ? incoming.pipe(decoder) : incoming;
        const chunks: Buffer[] = [];
        let length = 0;
        for await (const chunk of stream) {
          const bytes = Buffer.from(chunk);
          if (length + bytes.length > MAX_RESPONSE_BYTES) {
            if (!options.truncate) throw new UnsafeUrlError("The source response is too large.");
            chunks.push(bytes.subarray(0, MAX_RESPONSE_BYTES - length));
            incoming.destroy();
            break;
          }
          length += bytes.length;
          chunks.push(bytes);
        }
        headers.delete("content-encoding");
        headers.delete("content-length");
        const body = [204, 205, 304].includes(status) ? null : new Uint8Array(Buffer.concat(chunks));
        const response = new Response(body, { status, headers });
        Object.defineProperty(response, "url", { value: parsed.href });
        resolve(response);
      } catch (error) {
        incoming.destroy();
        reject(error);
      }
    });
    request.on("error", reject);
    request.end();
  });
}

async function fetchOnce(url: string, accept: string, options: FetchOptions): Promise<Response> {
  let current = url;
  const signal = AbortSignal.timeout(FETCH_TIMEOUT_MS);
  for (let hop = 0; hop <= 5; hop++) {
    const res = await fetchHop(current, accept, signal, options);
    if (REDIRECTS.includes(res.status)) {
      const location = res.headers.get("location");
      if (!location || hop === 5) throw new UnsafeUrlError("Invalid or excessive source redirects.");
      current = new URL(location, current).href;
      continue;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res;
  }
  throw new UnsafeUrlError("Too many source redirects.");
}

export async function fetchWithRetry(url: string, accept: string, options: FetchOptions = {}): Promise<Response> {
  try {
    return await fetchOnce(url, accept, options);
  } catch (error) {
    if (error instanceof UnsafeUrlError) throw error;
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    return fetchOnce(url, accept, options);
  }
}
