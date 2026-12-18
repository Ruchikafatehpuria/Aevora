import "server-only";
import http from "node:http";
import https from "node:https";
import dns from "node:dns";
import { BlockList, isIP, type LookupFunction } from "node:net";

/**
 * Outgoing calls for automations. The server must never be used to reach itself or a private network, so the
 * address is checked at connect time, on the very address the socket uses (this also defeats DNS rebinding).
 */
const blocked = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 3],
] as const) blocked.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [
  ["::", 96], // unspecified, loopback and IPv4-compatible
  ["::ffff:0:0", 96], // IPv4-mapped
  ["64:ff9b::", 96], ["64:ff9b:1::", 48], // NAT64
  ["100::", 64], ["2001:db8::", 32], ["fc00::", 7], ["fe80::", 10], ["fec0::", 10], ["ff00::", 8],
] as const) blocked.addSubnet(net, bits, "ipv6");

export function isPrivateAddress(address: string) {
  const kind = isIP(address);
  if (kind === 4) return blocked.check(address, "ipv4");
  if (kind === 6) return blocked.check(address, "ipv6");
  return true;
}

const PRIVATE = "Calls to private or local network addresses aren't allowed";

const guardedLookup: LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, "", 4);
    const list = addresses as dns.LookupAddress[];
    if (!list.length || list.some((a) => isPrivateAddress(a.address))) return callback(new Error(PRIVATE), "", 4);
    if (options.all) return (callback as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, list);
    callback(null, list[0]!.address, list[0]!.family);
  });
};

function ownHost() {
  try {
    return new URL(process.env.APP_URL || (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000")).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** Parses and checks a URL before any connection is made (friendly errors for obvious cases). */
export function checkUrl(raw: string) {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new Error("That URL isn't valid");
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("Only http and https URLs are allowed");
  if (u.username || u.password) throw new Error("Put credentials in the body or a token in the URL path, not user:password@");
  const host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) throw new Error(PRIVATE);
  if (isIP(host) && isPrivateAddress(host)) throw new Error(PRIVATE);
  if (host === ownHost()) throw new Error("An automation can't call Syncly's own address (that could loop forever)");
  return u;
}

export async function safeFetch(raw: string, init: { method: "GET" | "POST"; body?: string; contentType?: string; timeoutMs?: number; maxBytes?: number }) {
  const url = checkUrl(raw);
  const mod = url.protocol === "https:" ? https : http;
  const maxBytes = init.maxBytes ?? 50_000;
  return new Promise<{ status: number; ok: boolean; text: string; host: string }>((resolve, reject) => {
    const req = mod.request(
      url,
      {
        method: init.method,
        lookup: guardedLookup,
        timeout: init.timeoutMs ?? 15_000,
        headers: {
          "user-agent": "Syncly-Automation/1.0",
          ...(init.body !== undefined ? { "content-type": init.contentType ?? "text/plain", "content-length": Buffer.byteLength(init.body) } : {}),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (c: Buffer) => {
          if (size < maxBytes) chunks.push(c);
          size += c.length;
          if (size > maxBytes * 20) res.destroy(); // Don't download huge responses.
        });
        res.on("close", () => {
          const status = res.statusCode ?? 0;
          const text = Buffer.concat(chunks).toString("utf8").slice(0, maxBytes);
          resolve({ status, ok: status >= 200 && status < 300, text, host: url.hostname });
        });
        res.on("error", reject);
      },
    );
    req.on("timeout", () => req.destroy(new Error("The call timed out after 15 seconds")));
    req.on("error", (e) => reject(e.message.includes(PRIVATE) ? new Error(PRIVATE) : e));
    if (init.body !== undefined) req.write(init.body);
    req.end();
  });
}
