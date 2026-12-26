/* Development sign-in only: a signed token naming a seeded person. Real sign-in is IIOS / OIDC (ADR-010). */
import { createHmac, timingSafeEqual } from "node:crypto";

export interface Session {
  orgId: string;
  principalId: string;
}
const HOURS = 12;
const sign = (payload: string, secret: string) =>
  createHmac("sha256", secret).update(payload).digest();

export function issue(s: Session, secret: string, now = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({ ...s, exp: now + HOURS * 3_600_000 })).toString(
    "base64url",
  );
  return `${payload}.${sign(payload, secret).toString("base64url")}`;
}
export function verify(token: string, secret: string, now = Date.now()): Session | null {
  const [payload, mac, extra] = token.split(".");
  if (!payload || !mac || extra !== undefined) return null;
  const given = Buffer.from(mac, "base64url");
  const want = sign(payload, secret);
  if (given.length !== want.length || !timingSafeEqual(given, want)) return null;
  const s = JSON.parse(Buffer.from(payload, "base64url").toString()) as Session & { exp: number };
  return s.exp > now ? { orgId: s.orgId, principalId: s.principalId } : null;
}
