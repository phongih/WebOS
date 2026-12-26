/* The API on a real PostgreSQL, signed in as the bound application role. */
import type { Fetcher } from "@webos/adapters";
import type { ProjectDetail, SnapshotDetail } from "@webos/contracts";
import type { FastifyInstance } from "fastify";
import { randomBytes } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { A, D, ORIGIN, siteFetcher } from "../../../packages/adapters/test/sites.js";
import { assertBoundRole, connect, type Db } from "../src/db.js";
import { migrate, MIGRATIONS_DIR } from "../src/migrate.js";
import { PERSONAS, seed } from "../src/seed.js";
import { buildApi } from "../src/server.js";
import { issue } from "../src/session.js";

const ADMIN = process.env.WEBOS_TEST_PG_ADMIN_URL;
if (!ADMIN) throw new Error("Set WEBOS_TEST_PG_ADMIN_URL (a throwaway PostgreSQL superuser URL)");
const name = `webos_test_${process.pid}`;
const SECRET = "test-secret-test-secret-test-secret-0";
const url = (user?: string, pw?: string) => {
  const u = new URL(ADMIN);
  u.pathname = `/${name}`;
  if (user) [u.username, u.password] = [user, pw!];
  return u.href;
};
const pw = randomBytes(12).toString("hex");
const appUser = `webos_api_${process.pid}`;
let admin: pg.Client, su: pg.Client, db: Db, app: FastifyInstance;
let site: Fetcher;

beforeAll(async () => {
  admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(
    `do $$ begin if not exists (select 1 from pg_roles where rolname = 'webos_app') then create role webos_app nologin; end if; end $$`,
  );
  await admin.query(`create role ${appUser} login password '${pw}' in role webos_app`);
  await admin.query(`create database ${name}`);
  await migrate(url(), MIGRATIONS_DIR);
  expect((await migrate(url(), MIGRATIONS_DIR)).applied).toEqual([]);
  await seed(url());
  su = new pg.Client({ connectionString: url() });
  await su.connect();
  db = connect(url(appUser, pw));
  site = siteFetcher(D);
  app = buildApi({
    db,
    sessionSecret: SECRET,
    personas: PERSONAS,
    makeFetcher: () => ({ get: (...a) => site.get(...a) }),
  });
});
afterAll(async () => {
  await app?.close();
  await db?.destroy();
  await su?.end();
  await admin.query(`drop database if exists ${name} with (force)`);
  await admin.query(`drop role if exists ${appUser}`);
  await admin.end();
});

const as = (who: string) => {
  const p = PERSONAS.find((x) => x.principalId === who)!;
  const authorization = `Bearer ${issue(p, SECRET)}`;
  return async <T = Record<string, unknown>>(
    method: "GET" | "POST",
    path: string,
    payload?: object,
  ) => {
    const r = await app.inject({
      method,
      url: path,
      headers: { authorization },
      ...(payload ? { payload } : {}),
    });
    return { status: r.statusCode, body: r.json() as T };
  };
};
const admin1 = as("an-quan-tri"),
  operator = as("binh-van-hanh"),
  reviewer = as("chi-kien-truc"),
  viewer = as("dung-khach"),
  other = as("em-quan-tri");
const PROJECT = {
  name: "Phòng khám Mẫu",
  sourceUrl: `${ORIGIN}/`,
  authorizationBasis: "owner",
  authorizationNote: "Website của chính tổ chức",
};
const extract = async (projectId: string, adapter = "generic-crawler") => {
  const r = await operator<{ id: string }>("POST", `/v1/projects/${projectId}/runs`, { adapter });
  expect(r.status).toBe(202);
  for (;;) {
    const run = (
      await viewer<{ status: string; snapshotId: string; error: string }>(
        "GET",
        `/v1/runs/${r.body.id}`,
      )
    ).body;
    if (run.status !== "running") return run;
    await new Promise((x) => setTimeout(x, 20));
  }
};
let projectId = "",
  snapshotId = "";

describe("from website to accepted snapshot", () => {
  it("records why the inventory is allowed; refuses bad addresses and unknown fields", async () => {
    const r = await operator<{ id: string }>("POST", "/v1/projects", PROJECT);
    expect(r.status).toBe(201);
    projectId = r.body.id;
    for (const bad of [
      { sourceUrl: "ftp://x.example/" },
      { sourceUrl: "https://u:p@x.example/" },
      { authorizationNote: "" },
      { surprise: 1 },
    ])
      expect((await operator("POST", "/v1/projects", { ...PROJECT, ...bad })).status).toBe(400);
  });
  it("extracts, validates and stores a snapshot", async () => {
    const run = await extract(projectId);
    expect(run).toMatchObject({ status: "succeeded", error: null });
    snapshotId = run.snapshotId;
    const s = (await viewer<SnapshotDetail>("GET", `/v1/snapshots/${snapshotId}`)).body;
    expect(s.valid).toBe(true);
    expect(s.manifest.projectId).toBe(projectId);
    expect(s.blockers.losses.length).toBeGreaterThan(2);
  });
  it("the same website again gives the same content hash", async () => {
    const run = await extract(projectId);
    const p = (await viewer<ProjectDetail>("GET", `/v1/projects/${projectId}`)).body;
    expect(p.snapshots).toHaveLength(2);
    expect(p.snapshots[0]!.contentHash).toBe(p.snapshots[1]!.contentHash);
    const c = (
      await viewer<{ agreement: number }>(
        "GET",
        `/v1/snapshots/${snapshotId}/compare/${run.snapshotId}`,
      )
    ).body;
    expect(c.agreement).toBe(1);
  });
  it("is not accepted while decisions are open, then is, then is closed", async () => {
    const accept = () =>
      reviewer("POST", `/v1/snapshots/${snapshotId}/accept`, { note: "Đủ để lập kế hoạch" });
    const review = (targetIds: string[], decision: string, extra = {}) =>
      reviewer("POST", `/v1/snapshots/${snapshotId}/reviews`, { targetIds, decision, ...extra });
    expect((await accept()).status).toBe(409);
    const s = (await viewer<SnapshotDetail>("GET", `/v1/snapshots/${snapshotId}`)).body;
    expect((await review(s.blockers.losses, "approved")).status).toBe(400); // a loss is accepted, not approved
    expect((await review(s.blockers.losses, "accepted_loss")).status).toBe(400); // and it needs a reason
    expect((await review(["loss:nope"], "accepted_loss", { note: "x" })).status).toBe(400);
    expect(
      (await review(s.blockers.losses, "accepted_loss", { note: "Làm lại biểu mẫu ở đích" }))
        .status,
    ).toBe(201);
    expect((await review(s.blockers.interpretations, "approved")).status).toBe(201);
    await review([s.blockers.losses[0]!], "needs_work", { note: "Hỏi lại chủ website" });
    expect((await accept()).status).toBe(409); // sent back: the latest decision counts
    await review([s.blockers.losses[0]!], "accepted_loss", { note: "Đã hỏi" });
    expect((await accept()).status).toBe(201);
    expect((await accept()).status).toBe(409);
    expect((await review([s.blockers.losses[0]!], "needs_work", { note: "muộn" })).status).toBe(
      409,
    );
    const after = (await viewer<SnapshotDetail>("GET", `/v1/snapshots/${snapshotId}`)).body;
    expect(after.acceptance).toMatchObject({ by: "chi-kien-truc" });
  });
  it("a failed or cancelled run says so and leaves no snapshot", async () => {
    site = {
      get: async () => {
        throw new Error("offline");
      },
    };
    expect(await extract(projectId)).toMatchObject({
      status: "failed",
      error: "offline",
      snapshotId: null,
    });
    site = {
      get: (u, o) =>
        new Promise((ok, no) =>
          o?.signal
            ? o.signal.addEventListener("abort", () => no(new Error("aborted")))
            : ok(siteFetcher(A).get(u)),
        ),
    };
    const r = await operator<{ id: string }>("POST", `/v1/projects/${projectId}/runs`, {
      adapter: "generic-crawler",
    });
    expect(
      (await operator("POST", `/v1/projects/${projectId}/runs`, { adapter: "generic-crawler" }))
        .status,
    ).toBe(409);
    await new Promise((x) => setTimeout(x, 100));
    expect(
      (await operator<{ cancelling: boolean }>("POST", `/v1/runs/${r.body.id}/cancel`)).body
        .cancelling,
    ).toBe(true);
    await new Promise((x) => setTimeout(x, 200));
    expect((await viewer<{ status: string }>("GET", `/v1/runs/${r.body.id}`)).body.status).toBe(
      "cancelled",
    );
    site = siteFetcher(D);
  });
  it("a website without WordPress fails the WordPress adapter clearly", async () =>
    expect((await extract(projectId, "wordpress")).error).toContain("REST API"));
});

describe("who may do what", () => {
  it("roles", async () => {
    expect((await viewer("POST", "/v1/projects", PROJECT)).status).toBe(403);
    expect(
      (await reviewer("POST", `/v1/projects/${projectId}/runs`, { adapter: "wordpress" })).status,
    ).toBe(403);
    expect(
      (await operator("POST", `/v1/snapshots/${snapshotId}/accept`, { note: "12345" })).status,
    ).toBe(403);
    const log = (await admin1<{ action: string; outcome: string }[]>("GET", "/v1/audit")).body;
    expect(log.filter((e) => e.outcome === "denied").length).toBeGreaterThanOrEqual(3);
    expect(log.some((e) => e.action === "snapshot.accept")).toBe(true);
    expect((await operator("GET", "/v1/audit")).status).toBe(403);
  });
  it("tokens: missing, forged, expired, removed member", async () => {
    const get = (authorization?: string) =>
      app
        .inject({ url: "/v1/projects", headers: authorization ? { authorization } : {} })
        .then((r) => r.statusCode);
    const p = PERSONAS[0]!;
    expect(await get()).toBe(401);
    expect(await get(`Bearer ${issue(p, "another-secret-another-secret-another")}`)).toBe(401);
    expect(await get(`Bearer ${issue(p, SECRET, Date.now() - 13 * 3_600_000)}`)).toBe(401);
    expect(await get("Bearer a.b.c")).toBe(401);
    expect(await get(`Bearer ${issue({ ...p, principalId: "ghost" }, SECRET)}`)).toBe(403);
    expect(await get(`Bearer ${issue({ ...p, orgId: PERSONAS.at(-1)!.orgId }, SECRET)}`)).toBe(403);
  });
  it("another organization sees nothing", async () => {
    expect((await other("GET", "/v1/projects")).body).toEqual([]);
    for (const p of [
      `/v1/projects/${projectId}`,
      `/v1/snapshots/${snapshotId}`,
      `/v1/snapshots/${snapshotId}/ir`,
      `/v1/snapshots/${snapshotId}/targets`,
    ])
      expect((await other("GET", p)).status).toBe(404);
    expect(
      (await other("POST", `/v1/projects/${projectId}/runs`, { adapter: "wordpress" })).status,
    ).toBe(404);
  });
  it("private targets are refused by default", async () => {
    const guarded = buildApi({ db, sessionSecret: SECRET, personas: PERSONAS, delayMs: 0 });
    const h = { authorization: `Bearer ${issue(PERSONAS[0]!, SECRET)}` };
    const p = await guarded.inject({
      method: "POST",
      url: "/v1/projects",
      headers: h,
      payload: { ...PROJECT, sourceUrl: "http://169.254.169.254/latest/meta-data" },
    });
    const r = await guarded.inject({
      method: "POST",
      url: `/v1/projects/${(p.json() as { id: string }).id}/runs`,
      headers: h,
      payload: { adapter: "generic-crawler" },
    });
    await new Promise((x) => setTimeout(x, 300));
    const run = await guarded.inject({
      url: `/v1/runs/${(r.json() as { id: string }).id}`,
      headers: h,
    });
    expect(run.json()).toMatchObject({
      status: "failed",
      error: expect.stringContaining("not a public address"),
    });
    await guarded.close();
  });
});

describe("the database holds the line by itself", () => {
  const asApp = async (sqlText: string, org = PERSONAS[0]!.orgId) => {
    const c = new pg.Client({ connectionString: url(appUser, pw) });
    await c.connect();
    try {
      if (org) await c.query("select set_config('app.org_id', $1, false)", [org]);
      return (await c.query(sqlText)).rows;
    } finally {
      await c.end();
    }
  };
  it("no organization set: no rows", async () =>
    expect(await asApp("select 1 from snapshot", "")).toEqual([]));
  it.each([
    "update snapshot set valid = true",
    "delete from snapshot",
    "delete from review",
    "update audit_event set action = 'x'",
    "update extraction_run set started_by = 'x'",
    "select * from org_index",
    "select webos_org_ids()",
    "insert into member values ('00000000-0000-4000-8000-000000000001', 'x', 'x', 'admin')",
    "insert into audit_event (org_id, principal_id, request_id, action, resource, outcome) values ('00000000-0000-4000-8000-000000000002', 'x', 'x', 'x', '{}', 'allowed')",
  ])("refuses: %s", async (s) => {
    await expect(asApp(s)).rejects.toThrow();
  });
  it("even the owner cannot rewrite a snapshot", async () =>
    await expect(su.query("update snapshot set valid = false")).rejects.toThrow(/append-only/));
  it("an acceptance of another document is refused", async () => {
    const rows = await asApp("select id from snapshot order by created_at desc limit 1");
    await expect(
      asApp(
        `insert into acceptance (org_id, snapshot_id, document_hash, note, principal_id) values ('${PERSONAS[0]!.orgId}', '${rows[0].id}', 'sha256:x', 'n', 'x')`,
      ),
    ).rejects.toThrow(/acceptance refused/);
  });
  it("orphaned runs are closed at start; an owner or superuser role is refused", async () => {
    await asApp(
      `insert into extraction_run (org_id, project_id, adapter, max_pages, started_by) values ('${PERSONAS[0]!.orgId}', '${projectId}', 'generic-crawler', 1, 'x')`,
    );
    expect(await asApp("select webos_fail_orphan_runs() as n", "")).toEqual([{ n: 1 }]);
    await assertBoundRole(db);
    const owner = connect(url());
    await expect(assertBoundRole(owner)).rejects.toThrow(/webos_app/);
    await owner.destroy();
  });
});
