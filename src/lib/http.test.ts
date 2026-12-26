import assert from "node:assert/strict";
import http from "node:http";
import dns from "node:dns";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { fetchWithRetry } from "./http";
import { isPrivateAddress, UnsafeUrlError } from "../server/net";

test("private and IPv4-mapped IPv6 addresses are rejected", () => {
  for (const address of ["127.0.0.1", "10.0.0.2", "169.254.169.254", "::1", "::ffff:7f00:1", "::ffff:a00:1", "fe80::1", "fc00::1"]) {
    assert.equal(isPrivateAddress(address), true, address);
  }
  assert.equal(isPrivateAddress("8.8.8.8"), false);
  assert.equal(isPrivateAddress("2606:4700:4700::1111"), false);
});

test("redirect targets are checked before connecting, and checked DNS addresses are pinned", async () => {
  const previous = process.env.ALLOW_PRIVATE_SOURCE_HOSTS;
  const lookup = dns.promises.lookup;
  let blockedRequests = 0;
  const target = http.createServer((_req, res) => { blockedRequests++; res.end("private"); });
  const source = http.createServer((req, res) => {
    if (req.url === "/redirect") {
      delete process.env.ALLOW_PRIVATE_SOURCE_HOSTS;
      res.writeHead(302, { location: `http://127.0.0.1:${(target.address() as AddressInfo).port}` });
      res.end();
    } else {
      assert.equal(req.headers.host?.startsWith("pinned.invalid:"), true);
      res.end("pinned");
    }
  });
  try {
    await new Promise<void>((resolve) => target.listen(0, "127.0.0.1", resolve));
    await new Promise<void>((resolve) => source.listen(0, "127.0.0.1", resolve));
    const port = (source.address() as AddressInfo).port;
    process.env.ALLOW_PRIVATE_SOURCE_HOSTS = "1";
    await assert.rejects(fetchWithRetry(`http://127.0.0.1:${port}/redirect`, "text/plain"), UnsafeUrlError);
    assert.equal(blockedRequests, 0);
    process.env.ALLOW_PRIVATE_SOURCE_HOSTS = "1";
    let lookups = 0;
    dns.promises.lookup = (async () => {
      lookups++;
      return [{ address: "127.0.0.1", family: 4 }];
    }) as unknown as typeof dns.promises.lookup;
    assert.equal(await (await fetchWithRetry(`http://pinned.invalid:${port}/`, "text/plain")).text(), "pinned");
    assert.equal(lookups, 1, "the connection must not resolve the hostname again");
  } finally {
    dns.promises.lookup = lookup;
    if (previous === undefined) delete process.env.ALLOW_PRIVATE_SOURCE_HOSTS;
    else process.env.ALLOW_PRIVATE_SOURCE_HOSTS = previous;
    await Promise.all([new Promise<void>((resolve) => source.close(() => resolve())), new Promise<void>((resolve) => target.close(() => resolve()))]);
  }
});

test("oversized responses fail by default and are cut at the limit for text sources", async () => {
  const previous = process.env.ALLOW_PRIVATE_SOURCE_HOSTS;
  const big = Buffer.alloc(11_000_000, "a");
  const server = http.createServer((_req, res) => res.end(big));
  try {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    process.env.ALLOW_PRIVATE_SOURCE_HOSTS = "1";
    await assert.rejects(fetchWithRetry(url, "text/plain"), UnsafeUrlError);
    const text = await (await fetchWithRetry(url, "text/plain", { truncate: true })).text();
    assert.equal(text.length, 10_000_000);
  } finally {
    if (previous === undefined) delete process.env.ALLOW_PRIVATE_SOURCE_HOSTS;
    else process.env.ALLOW_PRIVATE_SOURCE_HOSTS = previous;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
