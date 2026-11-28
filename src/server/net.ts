import dns from "node:dns";
import net from "node:net";

/**
 * Admins can enter any source URL, so fetches are kept to the public internet. Without this,
 * a source URL could point at the server's own network (cloud metadata, internal services).
 * Tests and local demos can set ALLOW_PRIVATE_SOURCE_HOSTS=1 to use a local feed.
 */
function isPrivateAddress(address: string): boolean {
  if (net.isIPv4(address)) {
    const [a, b] = address.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    );
  }
  const v6 = address.toLowerCase();
  if (v6.startsWith("::ffff:")) return isPrivateAddress(v6.slice(7));
  return v6 === "::" || v6 === "::1" || /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6);
}

export class UnsafeUrlError extends Error {}

export async function assertPublicUrl(url: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new UnsafeUrlError("That isn't a valid URL.");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new UnsafeUrlError("Only http and https URLs are supported.");
  }
  if (process.env.ALLOW_PRIVATE_SOURCE_HOSTS === "1") return parsed;

  const host = parsed.hostname.replace(/^\[|\]$/g, "");
  const addresses = net.isIP(host) ? [host] : (await dns.promises.lookup(host, { all: true })).map((a) => a.address);
  if (!addresses.length || addresses.some(isPrivateAddress)) {
    throw new UnsafeUrlError("That address isn't on the public internet.");
  }
  return parsed;
}
