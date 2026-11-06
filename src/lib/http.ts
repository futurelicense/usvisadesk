import dns from "node:dns";
import net from "node:net";

export const USER_AGENT = "USVisaDesk/1.1 (visa and green card news aggregator)";

const FETCH_TIMEOUT_MS = 30_000;
const RETRY_DELAY_MS = 2_000;

// Node's connection racing gives each address only 250ms. Agency CDNs can take several
// seconds to connect, so on networks without IPv6 every attempt fails with an empty
// ETIMEDOUT. Try IPv4 first and let the request timeout below decide instead.
dns.setDefaultResultOrder("ipv4first");
net.setDefaultAutoSelectFamily(false);

async function fetchOnce(url: string, accept: string): Promise<Response> {
  const res = await fetch(url, {
    headers: { Accept: accept, "User-Agent": USER_AGENT },
    cache: "no-store",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res;
}

export async function fetchWithRetry(url: string, accept: string): Promise<Response> {
  try {
    return await fetchOnce(url, accept);
  } catch {
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    return fetchOnce(url, accept);
  }
}
