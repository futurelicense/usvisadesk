import dns from "node:dns";
import net from "node:net";

/**
 * Admins can enter any source URL, so fetches are kept to the public internet. Without this,
 * a source URL could point at the server's own network (cloud metadata, internal services).
 * Tests and local demos can set ALLOW_PRIVATE_SOURCE_HOSTS=1 to use a local feed.
 */
const blocked = new net.BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["127.0.0.0", 8], ["100.64.0.0", 10],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.168.0.0", 16], ["224.0.0.0", 3],
] as const) blocked.addSubnet(address, prefix, "ipv4");
blocked.addAddress("::", "ipv6");
blocked.addAddress("::1", "ipv6");
blocked.addSubnet("fc00::", 7, "ipv6");
blocked.addSubnet("fe80::", 10, "ipv6");
blocked.addSubnet("ff00::", 8, "ipv6");

export function isPrivateAddress(address: string): boolean {
  return blocked.check(address, net.isIPv4(address) ? "ipv4" : "ipv6");
}

export class UnsafeUrlError extends Error {}

export async function resolvePublicUrl(url: string): Promise<{ parsed: URL; addresses: string[] }> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new UnsafeUrlError("That isn't a valid URL.");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new UnsafeUrlError("Only http and https URLs are supported.");
  }

  const host = parsed.hostname.replace(/^\[|\]$/g, "");
  const addresses = net.isIP(host) ? [host] : (await dns.promises.lookup(host, { all: true })).map((a) => a.address);
  if (!addresses.length || (process.env.ALLOW_PRIVATE_SOURCE_HOSTS !== "1" && addresses.some(isPrivateAddress))) {
    throw new UnsafeUrlError("That address isn't on the public internet.");
  }
  return { parsed, addresses };
}

export async function assertPublicUrl(url: string): Promise<URL> {
  return (await resolvePublicUrl(url)).parsed;
}
