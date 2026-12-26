/*
 * IIOS client (ADR-010). IIOS signs people in and decides, on every request, whether a grant is still
 * valid. WebOS holds a client secret of its own, never a signing key, and looks inside no token.
 * Fail-closed: a timeout, an error or an answer that does not fit the contract is `unavailable`.
 */
import { z } from "zod";

const Context = z.object({
  clientId: z.string(),
  purpose: z.string(),
  orgId: z.string().uuid(),
  principalId: z.string().min(1).max(128),
  role: z.string(),
  orgAdmin: z.boolean().optional(),
});
const Resolution = z.object({
  state: z.enum(["valid", "missing", "expired", "cross_tenant", "revoked"]),
  context: Context.optional(),
});
const Granted = z.object({
  grant: z.string().min(20).max(4096),
  expiresAt: z.string(),
  orgId: z.string().uuid(),
  principalId: z.string().min(1).max(128),
  displayName: z.string().optional(),
});
const Choose = z.object({
  choose: z.array(z.string().uuid()).min(1),
  ticket: z.string().max(4096).optional(),
});

export interface Caller {
  orgId: string;
  principalId: string;
  /** IIOS says this person administers the organization. */
  orgAdmin: boolean;
}
export type Resolved =
  | { kind: "valid"; caller: Caller }
  | { kind: "denied" }
  | { kind: "not_staff" }
  | { kind: "unavailable" };
export type SignIn =
  | ({ kind: "ok" } & z.infer<typeof Granted>)
  | { kind: "choose"; orgIds: string[]; ticket?: string }
  | { kind: "refused"; reason: string }
  | { kind: "unavailable" };

export interface Iios {
  resolve(grant: string, orgId: string): Promise<Resolved>;
  google(idToken: string, orgId?: string): Promise<SignIn>;
  emailStart(email: string): Promise<"sent" | "bad" | "unavailable">;
  emailVerify(
    b: { email: string; code: string } | { ticket: string; orgId: string },
  ): Promise<SignIn>;
  revoke(grant: string): Promise<boolean>;
}
export const CLIENT_ID = "webos";
export const PURPOSE = "webos.platform";
const REFUSED = new Set([
  "not_signed_in",
  "not_invited",
  "not_a_member",
  "consent_required",
  "code_invalid",
]);

export function httpIios(o: { baseUrl: string; clientSecret: string; timeoutMs?: number }): Iios {
  const post = async (
    path: string,
    body: object,
    timeoutMs = o.timeoutMs ?? 2000,
  ): Promise<{ status: number; body: unknown } | null> => {
    try {
      const r = await fetch(new URL(path, o.baseUrl), {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${o.clientSecret}` },
        body: JSON.stringify(body),
        redirect: "error", // the secret goes to IIOS and nowhere else
        signal: AbortSignal.timeout(timeoutMs),
      });
      return { status: r.status, body: await r.json().catch(() => null) };
    } catch {
      return null;
    }
  };
  const signIn = async (path: string, body: object): Promise<SignIn> => {
    const r = await post(path, body, 12_000); // IIOS may have to fetch Google's keys
    if (r?.status === 200) {
      const c = Choose.safeParse(r.body);
      if (c.success)
        return {
          kind: "choose",
          orgIds: c.data.choose,
          ...(c.data.ticket ? { ticket: c.data.ticket } : {}),
        };
      const g = Granted.safeParse(r.body);
      return g.success ? { kind: "ok", ...g.data } : { kind: "unavailable" };
    }
    const reason = (r?.body as { error?: unknown } | null)?.error;
    return r &&
      (r.status === 401 || r.status === 403) &&
      typeof reason === "string" &&
      REFUSED.has(reason)
      ? { kind: "refused", reason }
      : { kind: "unavailable" };
  };
  return {
    async resolve(grant, orgId) {
      const r = await post("/v1/grants/resolve", { grant, intendedOrgId: orgId });
      const p = r?.status === 200 ? Resolution.safeParse(r.body) : null;
      if (!p?.success) return { kind: "unavailable" };
      if (p.data.state !== "valid") return { kind: "denied" };
      const c = p.data.context;
      // "valid" must be about this organization and issued to WebOS, whatever IIOS was asked.
      if (!c || c.orgId !== orgId || c.clientId !== CLIENT_ID || c.purpose !== PURPOSE)
        return { kind: "unavailable" };
      // Teachers, learners and guardians of a school have no business here, even with an invitation.
      if (c.role !== "staff") return { kind: "not_staff" };
      return {
        kind: "valid",
        caller: { orgId, principalId: c.principalId, orgAdmin: c.orgAdmin === true },
      };
    },
    google: (idToken, orgId) =>
      signIn("/v1/signin/google", orgId ? { idToken, orgId } : { idToken }),
    async emailStart(email) {
      const r = await post("/v1/signin/email/start", { email }, 12_000);
      return r?.status === 200 ? "sent" : r?.status === 400 ? "bad" : "unavailable";
    },
    emailVerify: (b) => signIn("/v1/signin/email/verify", b),
    async revoke(grant) {
      return (await post("/v1/grants/revoke", { grant }))?.status === 200;
    },
  };
}
