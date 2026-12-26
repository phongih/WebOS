/*
 * The only way an adapter reaches the network (§22.8). Every connection resolves the host itself,
 * refuses anything that is not a public address, and connects to the address it checked — so a DNS
 * answer cannot change between the check and the connection. Redirects are returned, not followed:
 * the caller sees each hop and each hop is checked again. GET only.
 */
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { brotliDecompressSync, gunzipSync, inflateSync } from "node:zlib";

export interface FetchResult {
  url: string;
  status: number;
  headers: Record<string, string>;
  body: Buffer;
  /** true when the body was longer than the limit and was cut */
  truncated: boolean;
}
export interface Fetcher {
  get(
    url: string,
    opts?: { accept?: string; maxBytes?: number; signal?: AbortSignal },
  ): Promise<FetchResult>;
}
export class BlockedTargetError extends Error {}

const v4 = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const)
  v4.addSubnet(net, bits, "ipv4");
// IPv6: only global unicast (2000::/3) is public, minus the ranges that embed or tunnel IPv4.
const v6ok = new BlockList();
v6ok.addSubnet("2000::", 3, "ipv6");
const v6no = new BlockList();
v6no.addSubnet("2001::", 23, "ipv6");
v6no.addSubnet("2001:db8::", 32, "ipv6");
v6no.addSubnet("2002::", 16, "ipv6");

export function isPublicAddress(ip: string): boolean {
  const kind = isIP(ip);
  if (kind === 4) return !v4.check(ip, "ipv4");
  if (kind === 6) return v6ok.check(ip, "ipv6") && !v6no.check(ip, "ipv6");
  return false;
}

export interface SafeFetcherOptions {
  /** Development and tests only: allow loopback and private addresses. */
  allowPrivate?: boolean;
  timeoutMs?: number;
  /** Pause between two requests, so an extraction never becomes a load test. */
  delayMs?: number;
  /** Extra headers for ONE origin (an authorized API credential). Never sent anywhere else. */
  originHeaders?: { origin: string; headers: Record<string, string> };
  resolve?: (host: string) => Promise<LookupAddress[]>;
}
export const USER_AGENT = "WebOS-Extractor/0.1 (+website migration inventory; read-only)";
const DEFAULT_MAX = 5 * 1024 * 1024;

const resolveAll = (host: string) =>
  new Promise<LookupAddress[]>((ok, no) =>
    dnsLookup(host, { all: true }, (e, a) => (e ? no(e) : ok(a))),
  );

export function safeFetcher(o: SafeFetcherOptions = {}): Fetcher {
  let last: Promise<unknown> = Promise.resolve();
  const agents = {
    http: new http.Agent({ keepAlive: false }),
    https: new https.Agent({ keepAlive: false }),
  };
  return {
    async get(input, { accept = "*/*", maxBytes = DEFAULT_MAX, signal } = {}) {
      const url = new URL(input);
      if (url.protocol !== "http:" && url.protocol !== "https:")
        throw new BlockedTargetError(`Only http and https are allowed, not ${url.protocol}`);
      if (url.username || url.password)
        throw new BlockedTargetError("Credentials in a URL are not allowed");
      if (!o.allowPrivate && url.port && url.port !== "80" && url.port !== "443")
        throw new BlockedTargetError(`Port ${url.port} is not allowed`);
      url.hash = "";
      const host = url.hostname.replace(/^\[|\]$/g, "");
      const addrs = isIP(host)
        ? [{ address: host, family: isIP(host) }]
        : await (o.resolve ?? resolveAll)(host);
      // One private answer is enough to refuse: a mixed answer is how DNS rebinding looks.
      if (!addrs.length || (!o.allowPrivate && addrs.some((a) => !isPublicAddress(a.address))))
        throw new BlockedTargetError(`${host} is not a public address`);
      const pinned = addrs[0]!;
      const lookup = ((_h, opt, cb) =>
        (opt as { all?: boolean }).all
          ? (cb as unknown as (e: null, a: LookupAddress[]) => void)(null, [pinned])
          : cb(null, pinned.address, pinned.family)) as LookupFunction;
      const mine = last.then(() => new Promise((r) => setTimeout(r, o.delayMs ?? 0)));
      last = mine;
      await mine;
      signal?.throwIfAborted();
      return new Promise<FetchResult>((ok, no) => {
        const secure = url.protocol === "https:";
        const req = (secure ? https : http).request(
          url,
          {
            method: "GET",
            agent: secure ? agents.https : agents.http,
            lookup,
            signal: AbortSignal.any([
              AbortSignal.timeout(o.timeoutMs ?? 15_000),
              ...(signal ? [signal] : []),
            ]),
            headers: {
              "user-agent": USER_AGENT,
              accept,
              "accept-encoding": "gzip, deflate, br",
              ...(o.originHeaders?.origin === url.origin ? o.originHeaders.headers : {}),
            },
          },
          (res) => {
            const chunks: Buffer[] = [];
            let size = 0;
            let truncated = false;
            const done = () => {
              let body = Buffer.concat(chunks);
              try {
                const max = {
                  maxOutputLength: maxBytes * 4,
                  ...(truncated ? { finishFlush: 2 } : {}),
                };
                const enc = res.headers["content-encoding"];
                if (enc === "gzip") body = gunzipSync(body, max);
                else if (enc === "br")
                  body = brotliDecompressSync(body, { maxOutputLength: maxBytes * 4 });
                else if (enc === "deflate") body = inflateSync(body, max);
              } catch (e) {
                return no(new Error(`Cannot decompress ${url.href}: ${(e as Error).message}`));
              }
              if (body.length > maxBytes) {
                body = body.subarray(0, maxBytes);
                truncated = true;
              }
              const headers: Record<string, string> = {};
              for (const [k, v] of Object.entries(res.headers))
                if (k !== "set-cookie" && v !== undefined)
                  headers[k] = Array.isArray(v) ? v.join(", ") : v;
              ok({ url: url.href, status: res.statusCode ?? 0, headers, body, truncated });
            };
            res.on("data", (c: Buffer) => {
              if (truncated) return;
              size += c.length;
              chunks.push(c);
              if (size > maxBytes) {
                truncated = true;
                done();
                res.destroy();
              }
            });
            res.on("end", () => !truncated && done());
            res.on("error", (e) => !truncated && no(e));
          },
        );
        req.on("error", no);
        req.end();
      });
    },
  };
}

export interface Recording {
  [url: string]: {
    status: number;
    headers: Record<string, string>;
    body: string;
    encoding: "utf8" | "base64";
  };
}
/** Keeps what a live run saw, so the same run can be replayed in CI without the website. */
export function recordingFetcher(inner: Fetcher): Fetcher & { recording: Recording } {
  const recording: Recording = {};
  return {
    recording,
    async get(url, opts) {
      const r = await inner.get(url, opts);
      const text = /text|json|xml|javascript/.test(r.headers["content-type"] ?? "");
      const keep = [
        "content-type",
        "location",
        "link",
        "x-wp-total",
        "x-wp-totalpages",
        "content-length",
        "x-robots-tag",
      ];
      recording[r.url] = {
        status: r.status,
        headers: Object.fromEntries(Object.entries(r.headers).filter(([k]) => keep.includes(k))),
        body: r.body.toString(text ? "utf8" : "base64"),
        encoding: text ? "utf8" : "base64",
      };
      return r;
    },
  };
}
export function replayFetcher(recording: Recording): Fetcher {
  return {
    async get(input) {
      const u = new URL(input);
      u.hash = "";
      const r = recording[u.href];
      if (!r) throw new Error(`Not in the recording: ${u.href}`);
      return {
        url: u.href,
        status: r.status,
        headers: r.headers,
        body: Buffer.from(r.body, r.encoding),
        truncated: false,
      };
    },
  };
}
