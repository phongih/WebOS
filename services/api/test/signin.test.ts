/* Sign-in through IIOS (ADR-010). IIOS is a stub that speaks HTTP, so the real client is under test. */
import type { MemberRow, Me, SignInResult } from "@webos/contracts";
import type { FastifyInstance } from "fastify";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { httpIios } from "../src/iios.js";
import { openOrg } from "../src/org.js";
import { buildApi } from "../src/server.js";
import { testDb, type TestDb } from "./harness.js";

const ORG = "11111111-1111-4111-8111-111111111111";
const CLOSED = "22222222-2222-4222-8222-222222222222"; // in IIOS, not opened in WebOS
const SECRET = "client-secret-client-secret-client-secret";
type Person = {
  principalId: string;
  orgId: string;
  role: string;
  orgAdmin?: boolean;
  displayName?: string;
};
const PEOPLE: Record<string, Person[]> = {
  boss: [{ principalId: "boss", orgId: ORG, role: "staff", orgAdmin: true, displayName: "Sếp" }],
  lan: [{ principalId: "Lan.K", orgId: ORG, role: "staff", displayName: "Lan" }],
  teacher: [{ principalId: "teacher", orgId: ORG, role: "teacher" }],
  closed: [{ principalId: "closed", orgId: CLOSED, role: "staff" }],
  both: [
    { principalId: "both", orgId: ORG, role: "staff" },
    { principalId: "both", orgId: CLOSED, role: "staff" },
  ],
};
const revoked = new Set<string>();
let mode: "up" | "down" | "garbage" | "other-client" = "up";
const calls: { path: string; auth: string | undefined }[] = [];
const grantOf = (p: Person) => `grant-${p.principalId}-${p.orgId}`;
const personOf = (grant: string) =>
  Object.values(PEOPLE)
    .flat()
    .find((p) => grantOf(p) === grant);
const iios = http.createServer((q, s) => {
  let raw = "";
  q.on("data", (c) => (raw += c));
  q.on("end", () => {
    const send = (status: number, body: object) =>
      s.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    calls.push({ path: q.url!, auth: q.headers.authorization });
    if (mode === "down") return send(500, {});
    if (mode === "garbage") return send(200, { state: "valid" });
    if (q.headers.authorization !== `Bearer ${SECRET}`)
      return send(401, { error: "client_unauthorized" });
    const b = JSON.parse(raw) as Record<string, string>;
    const issue = (who: Person[] | undefined, ticket?: string) => {
      if (!who) return send(403, { error: "not_invited" });
      const mine = b.orgId ? who.filter((p) => p.orgId === b.orgId) : who;
      if (mine.length > 1)
        return send(200, { choose: mine.map((p) => p.orgId), ...(ticket ? { ticket } : {}) });
      const p = mine[0]!;
      return send(200, {
        grant: grantOf(p),
        expiresAt: "2030-01-01T00:00:00Z",
        orgId: p.orgId,
        principalId: p.principalId,
        displayName: p.displayName ?? "",
      });
    };
    if (q.url === "/v1/signin/google")
      return b.idToken!.startsWith("forged")
        ? send(401, { error: "not_signed_in" })
        : issue(PEOPLE[b.idToken!.split(":")[1]!]);
    if (q.url === "/v1/signin/email/start") return send(200, { sent: true });
    if (q.url === "/v1/signin/email/verify")
      return b.ticket
        ? issue(PEOPLE.both)
        : b.code === "123456"
          ? issue(PEOPLE[b.email!.split("@")[0]!], "ticket-ticket-ticket-ticket")
          : send(401, { error: "code_invalid" });
    if (q.url === "/v1/grants/revoke") return revoked.add(b.grant!), send(200, { ok: true });
    if (q.url === "/v1/grants/resolve") {
      const p = personOf(b.grant!);
      if (!p) return send(200, { state: "missing" });
      if (revoked.has(b.grant!)) return send(200, { state: "revoked" });
      if (p.orgId !== b.intendedOrgId) return send(200, { state: "cross_tenant" });
      return send(200, {
        state: "valid",
        context: {
          clientId: mode === "other-client" ? "ogc" : "webos",
          purpose: "webos.platform",
          orgId: p.orgId,
          principalId: p.principalId,
          role: p.role,
          orgAdmin: p.orgAdmin ?? false,
          requestId: "r",
          grantRef: "g",
          expiresAt: "x",
        },
      });
    }
    return send(404, {});
  });
});

let T: TestDb, app: FastifyInstance;
beforeAll(async () => {
  await new Promise<void>((r) => iios.listen(0, "127.0.0.1", r));
  T = await testDb("signin");
  expect(await openOrg(T.ownerUrl, ORG, "Xưởng")).toBe("opened");
  expect(await openOrg(T.ownerUrl, ORG, "Xưởng Web")).toBe("renamed");
  app = buildApi({
    db: T.db,
    signIn: {
      mode: "iios",
      iios: httpIios({
        baseUrl: `http://127.0.0.1:${(iios.address() as AddressInfo).port}`,
        clientSecret: SECRET,
      }),
      googleClientId: "x.apps.googleusercontent.com",
      emailCode: true,
    },
  });
});
afterAll(async () => {
  await app?.close();
  await T?.drop();
  iios.closeAllConnections();
  iios.close();
});
beforeEach(() => ((mode = "up"), revoked.clear(), (calls.length = 0)));

const post = async <R = Record<string, unknown>>(url: string, payload: object, headers = {}) => {
  const r = await app.inject({ method: "POST", url, payload, headers });
  return { status: r.statusCode, body: r.json() as R & { error?: string } };
};
const google = (who: string, orgId?: string) =>
  post<{ token: string; orgId: string }>("/v1/auth/google", {
    idToken: `google-id-token-stub:${who}`,
    ...(orgId ? { orgId } : {}),
  });
const session = async (who: string) => {
  const r = await google(who);
  expect(r.status).toBe(200);
  const headers = { authorization: `Bearer ${r.body.token}`, "x-webos-org": r.body.orgId };
  return {
    headers,
    get: async <R>(url: string) => {
      const x = await app.inject({ url, headers });
      return { status: x.statusCode, body: x.json() as R & { error?: string } };
    },
    post: <R>(url: string, b: object) => post<R>(url, b, headers),
  };
};

describe("signing in", () => {
  it("the development doors do not exist", async () => {
    expect((await app.inject("/v1/dev/personas")).statusCode).toBe(404);
    expect((await post("/v1/dev/login", {})).status).toBe(404);
    expect((await app.inject("/v1/auth/options")).json()).toEqual({
      mode: "iios",
      googleClientId: "x.apps.googleusercontent.com",
      emailCode: true,
    });
  });
  it("an organization administrator is an administrator at once; a colleague waits for a role", async () => {
    const boss = await session("boss");
    expect((await boss.get<Me>("/v1/me")).body).toMatchObject({
      displayName: "Sếp",
      role: "admin",
      orgName: "Xưởng Web",
    });
    const lan = await session("lan");
    expect((await lan.get<Me>("/v1/me")).body).toMatchObject({ role: null, permissions: [] });
    expect(await lan.get("/v1/projects")).toMatchObject({
      status: 403,
      body: { error: "no_role" },
    });
    expect((await lan.get("/v1/members")).status).toBe(403);
    expect((await boss.post("/v1/members/Lan.K/role", { role: "operator" })).status).toBe(200);
    expect((await lan.get("/v1/projects")).status).toBe(200);
    const rows = (await boss.get<MemberRow[]>("/v1/members")).body;
    expect(rows.find((m) => m.principalId === "Lan.K")).toMatchObject({
      role: "operator",
      roleSetBy: "boss",
    });
    await session("lan"); // signing in again keeps the role
    expect((await lan.get<Me>("/v1/me")).body.role).toBe("operator");
    expect((await boss.post("/v1/members/Lan.K/role", { role: null })).status).toBe(200);
    expect((await lan.get("/v1/projects")).status).toBe(403);
    expect((await boss.post("/v1/members/boss/role", { role: "viewer" })).status).toBe(409);
    expect((await boss.post("/v1/members/ghost/role", { role: "viewer" })).status).toBe(404);
    const log = (await boss.get<{ action: string }[]>("/v1/audit")).body.map((e) => e.action);
    expect(log).toEqual(expect.arrayContaining(["auth.sign_in", "member.role"]));
  });
  it("administration in IIOS is not copied: when it ends there, it ends here", async () => {
    const boss = await session("boss");
    PEOPLE.boss![0]!.orgAdmin = false;
    try {
      expect((await boss.get<Me>("/v1/me")).body.role).toBeNull();
    } finally {
      PEOPLE.boss![0]!.orgAdmin = true;
    }
  });
  it("refuses, and closes the session it was given: teachers, organizations without WebOS", async () => {
    expect(await google("teacher")).toMatchObject({ status: 403, body: { error: "not_staff" } });
    expect(await google("closed")).toMatchObject({ status: 403, body: { error: "org_not_open" } });
    expect(revoked.size).toBe(2);
    expect((await T.su.query("select 1 from member where principal_id = 'teacher'")).rowCount).toBe(
      0,
    );
  });
  it("refuses strangers and forged tokens", async () => {
    expect(await google("nobody")).toMatchObject({ status: 403, body: { error: "not_invited" } });
    expect((await post("/v1/auth/google", { idToken: "forged-forged-forged-forged" })).status).toBe(
      401,
    );
    expect((await post("/v1/auth/google", { idToken: "x" })).status).toBe(400);
  });
  it("several organizations: offers only those that have WebOS, then signs in to the one chosen", async () => {
    const r = await post<SignInResult & { choose: object[] }>("/v1/auth/google", {
      idToken: "google-id-token-stub:both",
    });
    expect(r.body.choose).toEqual([{ orgId: ORG, orgName: "Xưởng Web" }]);
    expect((await google("both", ORG)).status).toBe(200);
  });
  it("e-mail code: same answer for everyone, wrong code refused, ticket completes a choice", async () => {
    expect((await post("/v1/auth/email/start", { email: "ai-do@x.vn" })).body).toEqual({
      sent: true,
    });
    expect(
      (await post("/v1/auth/email/verify", { email: "lan@x.vn", code: "000000" })).status,
    ).toBe(401);
    expect(
      (await post("/v1/auth/email/verify", { email: "lan@x.vn", code: "123456" })).status,
    ).toBe(200);
    const r = await post<{ ticket: string }>("/v1/auth/email/verify", {
      email: "both@x.vn",
      code: "123456",
    });
    expect(
      (await post("/v1/auth/email/verify", { ticket: r.body.ticket, orgId: ORG })).status,
    ).toBe(200);
  });
});

describe("every request asks IIOS", () => {
  it("sign-out and removal in IIOS take effect at once", async () => {
    const boss = await session("boss");
    expect((await boss.post("/v1/auth/sign-out", {})).body).toEqual({ revoked: true });
    expect((await boss.get("/v1/projects")).status).toBe(401);
  });
  it("fails closed: IIOS down, a nonsense answer, a grant of another application", async () => {
    const boss = await session("boss");
    for (mode of ["down", "garbage", "other-client"] as const)
      expect([mode, (await boss.get("/v1/projects")).status]).toEqual([mode, 503]);
    mode = "down";
    expect((await google("boss")).status).toBe(503);
  });
  it("another organization's name on a valid grant opens nothing", async () => {
    const boss = await session("boss");
    const r = await app.inject({
      url: "/v1/projects",
      headers: { ...boss.headers, "x-webos-org": CLOSED },
    });
    expect(r.statusCode).toBe(401);
  });
  it("the client secret goes to IIOS and never comes out", async () => {
    await session("boss");
    expect(calls.every((c) => c.auth === `Bearer ${SECRET}`)).toBe(true);
    expect((await app.inject("/v1/auth/options")).body).not.toContain(SECRET);
  });
});

it("the database: a role can be neither slipped in with a new person nor taken by oneself", async () => {
  const run = (q: string) =>
    T.db.transaction().execute(async (tx) => {
      const { sql } = await import("kysely");
      await sql`select set_config('app.org_id', ${ORG}, true)`.execute(tx);
      return sql.raw(q).execute(tx);
    });
  await expect(
    run(
      `insert into member (org_id, principal_id, display_name, role) values ('${ORG}', 'x', 'x', 'admin')`,
    ),
  ).rejects.toThrow(/permission denied/);
  await session("lan");
  await expect(
    run("update member set role = 'admin', role_set_by = 'Lan.K' where principal_id = 'Lan.K'"),
  ).rejects.toThrow(/somebody else/);
});
