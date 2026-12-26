import http from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BlockedTargetError, isPublicAddress, parseRobots, safeFetcher } from "../src/index.js";

describe("SSRF guard", () => {
  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "255.255.255.255",
    "::1",
    "::",
    "fe80::1",
    "fd00::1",
    "::ffff:127.0.0.1",
    "::ffff:8.8.8.8",
    "64:ff9b::7f00:1",
    "2002:7f00:1::",
    "2001:db8::1",
  ])("%s is not public", (ip) => expect(isPublicAddress(ip)).toBe(false));
  it.each(["8.8.8.8", "1.1.1.1", "2606:4700:4700::1111"])("%s is public", (ip) =>
    expect(isPublicAddress(ip)).toBe(true),
  );
  it.each([
    "http://127.0.0.1/",
    "http://2130706433/",
    "http://0x7f.1/",
    "http://[::1]/",
    "http://[::ffff:169.254.169.254]/",
    "file:///etc/passwd",
    "ftp://a.example/",
    "http://u:p@a.example/",
    "http://a.example:22/",
  ])("%s is refused", async (u) => {
    const f = safeFetcher({ resolve: async () => [{ address: "93.184.216.34", family: 4 }] });
    await expect(f.get(u)).rejects.toBeInstanceOf(BlockedTargetError);
  });
  it("a name that resolves to a private address, even partly, is refused", async () => {
    for (const list of [
      [{ address: "10.0.0.1", family: 4 }],
      [
        { address: "8.8.8.8", family: 4 },
        { address: "127.0.0.1", family: 4 },
      ],
    ])
      await expect(
        safeFetcher({ resolve: async () => list }).get("http://evil.example/"),
      ).rejects.toBeInstanceOf(BlockedTargetError);
  });
});

describe("over a socket", () => {
  let server: http.Server;
  let base = "";
  const seen: http.IncomingHttpHeaders[] = [];
  beforeAll(async () => {
    server = http.createServer((q, s) => {
      seen.push(q.headers);
      if (q.url === "/big") return void s.end("x".repeat(5000));
      if (q.url === "/bomb")
        return void s
          .writeHead(200, { "content-encoding": "gzip" })
          .end(gzipSync(Buffer.alloc(5_000_000)));
      if (q.url === "/slow") return;
      if (q.url === "/r")
        return void s.writeHead(302, { location: "http://169.254.169.254/latest" }).end();
      s.writeHead(200, { "set-cookie": "sid=1" }).end("ok");
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => (server.closeAllConnections(), server.close()));
  it("returns redirects instead of following them, so each hop is checked", async () => {
    const r = await safeFetcher({ allowPrivate: true }).get(`${base}/r`);
    expect([r.status, r.headers.location]).toEqual([302, "http://169.254.169.254/latest"]);
    await expect(safeFetcher().get(r.headers.location!)).rejects.toBeInstanceOf(BlockedTargetError);
  });
  it("cuts long bodies, refuses decompression bombs, times out, drops cookies", async () => {
    const f = safeFetcher({ allowPrivate: true, timeoutMs: 300 });
    const big = await f.get(`${base}/big`, { maxBytes: 1000 });
    expect([big.truncated, big.body.length]).toEqual([true, 1000]);
    await expect(f.get(`${base}/bomb`, { maxBytes: 10_000 })).rejects.toThrow(/decompress/);
    await expect(f.get(`${base}/slow`)).rejects.toThrow();
    expect((await f.get(`${base}/`)).headers["set-cookie"]).toBeUndefined();
  });
  it("sends a credential to its own origin only", async () => {
    const f = safeFetcher({
      allowPrivate: true,
      originHeaders: { origin: base, headers: { authorization: "Basic eA==" } },
    });
    await f.get(`${base}/`);
    expect(seen.at(-1)!.authorization).toBe("Basic eA==");
    await f.get(`${base.replace("127.0.0.1", "localhost")}/`).catch(() => null);
    expect(
      seen.at(-1)!.host!.startsWith("localhost") ? seen.at(-1)!.authorization : undefined,
    ).toBeUndefined();
  });
});

it("robots.txt: own group, longest rule, wildcards, end anchor", () => {
  const r = parseRobots(
    "User-agent: *\nDisallow: /\n\nUser-agent: webos-extractor\nDisallow: /a\nAllow: /a/public\nDisallow: /*.pdf$\nDisallow: /q*z\nSitemap: https://x/s.xml",
  );
  expect(
    ["/", "/a/x", "/a/public/1", "/f.pdf", "/f.pdf?x=1", "/q1z", "/q1"].map(r.allowed),
  ).toEqual([true, false, true, false, true, false, true]);
  expect(r.sitemaps).toEqual(["https://x/s.xml"]);
});
