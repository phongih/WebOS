import { safeFetcher, type Fetcher } from "@webos/adapters";
import {
  AcceptInput,
  PERMISSIONS,
  ProjectInput,
  ReviewInput,
  RoleInput,
  RunInput,
  type AuditEvent,
  type Me,
  type MemberRow,
  type Permission,
  type Persona,
  type ProjectHead,
  type Review,
  type Run,
  type SignInOptions,
  type SignInResult,
  type SnapshotComparison,
  type SnapshotDetail,
  type SnapshotHead,
  type SnapshotStats,
} from "@webos/contracts";
import { compareIR, type CanonicalWebsiteIR, type IRValidationResult } from "@webos/ir";
import { assessCompatibility, TARGET_PROFILES } from "@webos/targets";
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import { sql, type Selectable } from "kysely";
import { z } from "zod";
import { withOrg, type Database, type Db, type Tx } from "./db.js";
import { createRunner } from "./runner.js";
import type { Caller, Iios, Resolved, SignIn } from "./iios.js";
import { issue, verify } from "./session.js";
import { blockersOf, isOpen } from "./snapshots.js";

export interface ApiOptions {
  db: Db;
  signIn:
    | { mode: "iios"; iios: Iios; googleClientId?: string; emailCode?: boolean }
    /** Seeded people, no credential. The process entry refuses it in production. */
    | { mode: "development"; sessionSecret: string; personas: Persona[] };
  allowPrivateTargets?: boolean;
  delayMs?: number;
  makeFetcher?: () => Fetcher;
  logger?: boolean;
}
class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
const notFound = () => new HttpError(404, "not_found", "Không tìm thấy");
const Id = z.object({ id: z.string().uuid() });
const MAX_RUNS_PER_ORG = 3;

const head = (
  s: Pick<
    Selectable<Database["snapshot"]>,
    "id" | "project_id" | "adapter" | "profile" | "content_hash" | "valid" | "stats" | "created_at"
  > & { accepted_at: Date | null },
): SnapshotHead => ({
  id: s.id,
  projectId: s.project_id,
  adapter: s.adapter,
  profile: s.profile,
  contentHash: s.content_hash,
  valid: s.valid,
  stats: s.stats as SnapshotStats,
  createdAt: s.created_at.toISOString(),
  accepted: s.accepted_at !== null,
});
const run = (r: Selectable<Database["extraction_run"]>): Run => ({
  id: r.id,
  projectId: r.project_id,
  adapter: r.adapter,
  maxPages: r.max_pages,
  status: r.status,
  progress: r.progress as Run["progress"],
  error: r.error,
  snapshotId: r.snapshot_id,
  startedBy: r.started_by,
  startedAt: r.started_at.toISOString(),
  finishedAt: r.finished_at?.toISOString() ?? null,
});
const heads = (tx: Tx) =>
  tx
    .selectFrom("snapshot as s")
    .leftJoin("acceptance as a", (j) =>
      j.onRef("a.org_id", "=", "s.org_id").onRef("a.snapshot_id", "=", "s.id"),
    )
    .select([
      "s.id",
      "s.project_id",
      "s.adapter",
      "s.profile",
      "s.content_hash",
      "s.valid",
      "s.stats",
      "s.created_at",
      "a.at as accepted_at",
    ])
    .orderBy("s.created_at", "desc");
const reviewsOf = async (tx: Tx, snapshotId: string): Promise<Review[]> =>
  (
    await tx
      .selectFrom("review")
      .selectAll()
      .distinctOn("target_id")
      .where("snapshot_id", "=", snapshotId)
      .orderBy("target_id")
      .orderBy("seq", "desc")
      .execute()
  ).map((r) => ({
    targetId: r.target_id,
    decision: r.decision,
    correction: r.correction,
    note: r.note,
    by: r.principal_id,
    at: r.at.toISOString(),
  }));

export function buildApi(o: ApiOptions): FastifyInstance {
  const app = Fastify({ logger: o.logger ?? false, bodyLimit: 64 * 1024 });
  const runner = createRunner(
    o.db,
    o.makeFetcher ??
      (() =>
        safeFetcher({ allowPrivate: o.allowPrivateTargets ?? false, delayMs: o.delayMs ?? 200 })),
    (m) => app.log.warn(m),
  );
  app.addHook("onClose", () => runner.stop());

  app.setErrorHandler((e: Error & { statusCode?: number }, q, reply) => {
    if (e instanceof HttpError)
      return reply.code(e.status).send({ error: e.code, message: e.message });
    if (e instanceof z.ZodError)
      return reply.code(400).send({
        error: "invalid",
        message: e.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
      });
    if (e.statusCode && e.statusCode < 500)
      return reply.code(e.statusCode).send({ error: "bad_request", message: e.message });
    q.log.error(e);
    return reply.code(500).send({ error: "internal", message: "Lỗi máy chủ" });
  });
  app.setNotFoundHandler((_q, reply) =>
    reply.code(404).send({ error: "not_found", message: "Không tìm thấy" }),
  );

  const audit = (
    tx: Tx,
    me: Pick<Me, "orgId" | "principalId">,
    q: FastifyRequest,
    action: string,
    resource: Record<string, unknown>,
    outcome: "allowed" | "denied" = "allowed",
  ) =>
    tx
      .insertInto("audit_event")
      .values({
        org_id: me.orgId,
        principal_id: me.principalId,
        request_id: q.id,
        action,
        resource: JSON.stringify(resource),
        outcome,
      })
      .execute();

  const S = o.signIn;
  const unavailable = () =>
    new HttpError(
      503,
      "iios_unavailable",
      "Hệ thống đăng nhập (IIOS) đang không phản hồi, thử lại sau",
    );
  const who = async (token: string, orgId: string): Promise<Resolved> => {
    if (S.mode === "iios") return S.iios.resolve(token, orgId);
    const s = verify(token, S.sessionSecret);
    return s && s.orgId === orgId
      ? { kind: "valid", caller: { ...s, orgAdmin: false } }
      : { kind: "denied" };
  };
  const bearer = (q: FastifyRequest) =>
    /^Bearer (\S+)$/.exec(q.headers.authorization ?? "")?.[1] ?? null;
  const Uuid = z.string().uuid();
  async function caller(q: FastifyRequest): Promise<Caller> {
    const token = bearer(q);
    const orgId = Uuid.safeParse(q.headers["x-webos-org"]);
    if (!token || !orgId.success) throw new HttpError(401, "unauthenticated", "Cần đăng nhập");
    const r = await who(token, orgId.data);
    if (r.kind === "unavailable") throw unavailable();
    if (r.kind === "not_staff")
      throw new HttpError(403, "not_staff", "WebOS chỉ dành cho nhân sự của tổ chức");
    if (r.kind === "denied")
      throw new HttpError(
        401,
        "unauthenticated",
        "Phiên đã hết hạn hoặc bị thu hồi, hãy đăng nhập lại",
      );
    return r.caller;
  }

  /**
   * Who and which organization: IIOS, on every request. Role inside WebOS: this database, except that
   * an organization administrator in IIOS is always an administrator here (so the first one can start).
   */
  async function asMember<T>(
    q: FastifyRequest,
    need: Permission | "signed-in" | null,
    f: (tx: Tx, me: Me) => Promise<T>,
  ): Promise<T> {
    const c = await caller(q);
    const denied = Symbol();
    const r = await withOrg(o.db, c.orgId, async (tx) => {
      const m = await tx
        .selectFrom("member")
        .innerJoin("org", "org.org_id", "member.org_id")
        .select(["display_name", "role", "org.name as org_name"])
        .where("principal_id", "=", c.principalId)
        .executeTakeFirst();
      if (!m) throw new HttpError(403, "not_a_member", "Tài khoản không còn thuộc tổ chức này");
      const role = c.orgAdmin ? "admin" : m.role;
      const me: Me = {
        principalId: c.principalId,
        displayName: m.display_name,
        role,
        orgId: c.orgId,
        orgName: m.org_name,
        permissions: role ? PERMISSIONS[role] : [],
      };
      if (need === "signed-in") return f(tx, me);
      if (!role) throw new HttpError(403, "no_role", "Quản trị viên chưa cấp vai trò cho bạn");
      if (need && !me.permissions.includes(need)) {
        await audit(
          tx,
          me,
          q,
          `${q.method} ${q.routeOptions.url}`,
          { need, ...(q.params as object) },
          "denied",
        );
        return denied; // commit the audit row, then refuse
      }
      return f(tx, me);
    });
    if (r === denied)
      throw new HttpError(403, "forbidden", "Vai trò của bạn không được làm việc này");
    return r as T;
  }

  app.get("/v1/health", async () => ({ ok: true, signIn: S.mode }));
  app.get(
    "/v1/auth/options",
    async (): Promise<SignInOptions> =>
      S.mode === "development"
        ? { mode: S.mode }
        : {
            mode: S.mode,
            googleClientId: S.googleClientId ?? null,
            emailCode: S.emailCode ?? false,
          },
  );
  if (S.mode === "development") {
    app.get("/v1/dev/personas", async () => S.personas);
    app.post("/v1/dev/login", async (q): Promise<SignInResult> => {
      const b = z
        .object({ orgId: Uuid, principalId: z.string().max(64) })
        .strict()
        .parse(q.body);
      if (!S.personas.some((p) => p.orgId === b.orgId && p.principalId === b.principalId))
        throw new HttpError(403, "not_a_member", "Không có tài khoản thử này");
      return {
        token: issue(b, S.sessionSecret),
        orgId: b.orgId,
        expiresAt: new Date(Date.now() + 12 * 3_600_000).toISOString(),
      };
    });
  } else {
    const { iios } = S;
    const WHY: Record<string, string> = {
      not_signed_in: "Không xác minh được tài khoản, hãy thử lại",
      not_invited: "Tài khoản này chưa được mời vào WebOS",
      not_a_member: "Tài khoản này không còn thuộc tổ chức",
      consent_required: "WebOS chỉ dành cho nhân sự của tổ chức",
      code_invalid: "Mã không đúng hoặc đã hết hạn",
    };
    const nameOf = async (orgId: string) =>
      (await withOrg(o.db, orgId, (tx) => tx.selectFrom("org").select("name").executeTakeFirst()))
        ?.name ?? null;
    /** Turns IIOS's answer into a session, after checking that it really opens and that WebOS knows the organization. */
    const finish = async (q: FastifyRequest, r: SignIn): Promise<SignInResult> => {
      if (r.kind === "unavailable") throw unavailable();
      if (r.kind === "refused")
        throw new HttpError(
          ["not_signed_in", "code_invalid"].includes(r.reason) ? 401 : 403,
          r.reason,
          WHY[r.reason]!,
        );
      if (r.kind === "choose") {
        const known = (
          await Promise.all(
            r.orgIds.map(async (orgId) => ({ orgId, orgName: await nameOf(orgId) })),
          )
        ).flatMap((x) => (x.orgName ? [{ orgId: x.orgId, orgName: x.orgName }] : []));
        if (!known.length)
          throw new HttpError(403, "org_not_open", "Tổ chức của bạn chưa mở WebOS");
        return { choose: known, ...(r.ticket ? { ticket: r.ticket } : {}) };
      }
      const refuse = async (e: HttpError): Promise<never> => {
        await iios.revoke(r.grant); // a session nobody can use should not stay open
        throw e;
      };
      const c = await who(r.grant, r.orgId);
      if (c.kind === "not_staff")
        return refuse(new HttpError(403, "not_staff", "WebOS chỉ dành cho nhân sự của tổ chức"));
      if (c.kind !== "valid" || c.caller.principalId !== r.principalId)
        return refuse(unavailable());
      if (!(await nameOf(r.orgId)))
        return refuse(new HttpError(403, "org_not_open", "Tổ chức của bạn chưa mở WebOS"));
      const display_name = (r.displayName?.trim() || r.principalId).slice(0, 200);
      const last_sign_in = new Date();
      await withOrg(o.db, r.orgId, async (tx) => {
        await tx
          .insertInto("member")
          .columns(["org_id", "principal_id", "display_name", "last_sign_in"])
          .values({
            org_id: r.orgId,
            principal_id: r.principalId,
            display_name,
            last_sign_in,
          } as never)
          .onConflict((x) =>
            x.columns(["org_id", "principal_id"]).doUpdateSet({ display_name, last_sign_in }),
          )
          .execute();
        await audit(tx, { orgId: r.orgId, principalId: r.principalId }, q, "auth.sign_in", {});
      });
      return { token: r.grant, orgId: r.orgId, expiresAt: r.expiresAt };
    };
    if (S.googleClientId)
      app.post("/v1/auth/google", async (q) => {
        const b = z
          .object({ idToken: z.string().min(20).max(8192), orgId: Uuid.optional() })
          .strict()
          .parse(q.body);
        return finish(q, await iios.google(b.idToken, b.orgId));
      });
    if (S.emailCode) {
      const Email = z.string().trim().toLowerCase().max(254).email();
      app.post("/v1/auth/email/start", async (q) => {
        const { email } = z.object({ email: Email }).strict().parse(q.body);
        const r = await iios.emailStart(email);
        if (r === "unavailable") throw unavailable();
        if (r === "bad") throw new HttpError(400, "invalid", "E-mail không hợp lệ");
        return { sent: true }; // the same answer whether or not the address is known
      });
      app.post("/v1/auth/email/verify", async (q) => {
        const b = z
          .union([
            z.object({ email: Email, code: z.string().regex(/^\d{6}$/) }).strict(),
            z.object({ ticket: z.string().min(20).max(4096), orgId: Uuid }).strict(),
          ])
          .parse(q.body);
        return finish(q, await iios.emailVerify(b));
      });
    }
  }
  app.post("/v1/auth/sign-out", async (q) => {
    const token = bearer(q);
    return { revoked: S.mode === "iios" && token ? await S.iios.revoke(token) : false };
  });
  app.get("/v1/me", (q) => asMember(q, "signed-in", async (_tx, me) => me));

  app.get("/v1/members", (q) =>
    asMember(
      q,
      "member:write",
      async (tx): Promise<MemberRow[]> =>
        (await tx.selectFrom("member").selectAll().orderBy("display_name").execute()).map((m) => ({
          principalId: m.principal_id,
          displayName: m.display_name,
          role: m.role,
          roleSetBy: m.role_set_by,
          lastSignIn: m.last_sign_in?.toISOString() ?? null,
        })),
    ),
  );
  app.post("/v1/members/:principalId/role", (q) =>
    asMember(q, "member:write", async (tx, me) => {
      const { principalId } = z.object({ principalId: z.string().max(128) }).parse(q.params);
      const { role } = RoleInput.parse(q.body);
      if (principalId === me.principalId)
        throw new HttpError(409, "own_role", "Bạn không đổi được vai trò của chính mình");
      const before = await tx
        .selectFrom("member")
        .select("role")
        .where("principal_id", "=", principalId)
        .executeTakeFirst();
      if (!before) throw notFound();
      await tx
        .updateTable("member")
        .set({ role, role_set_by: me.principalId })
        .where("principal_id", "=", principalId)
        .execute();
      await audit(tx, me, q, "member.role", { principalId, from: before.role, to: role });
      return { ok: true };
    }),
  );

  app.get("/v1/projects", (q) =>
    asMember(q, null, async (tx) => {
      const [projects, snaps, live] = await Promise.all([
        tx.selectFrom("project").selectAll().orderBy("created_at", "desc").execute(),
        heads(tx)
          .distinctOn("s.project_id")
          .clearOrderBy()
          .orderBy("s.project_id")
          .orderBy("s.created_at", "desc")
          .execute(),
        tx
          .selectFrom("extraction_run")
          .select("project_id")
          .where("status", "=", "running")
          .execute(),
      ]);
      return projects.map((p): ProjectHead => {
        const s = snaps.find((x) => x.project_id === p.id);
        return {
          id: p.id,
          name: p.name,
          sourceUrl: p.source_url,
          authorizationBasis: p.authorization_basis,
          authorizationNote: p.authorization_note,
          createdAt: p.created_at.toISOString(),
          latest: s ? head(s) : null,
          running: live.some((r) => r.project_id === p.id),
        };
      });
    }),
  );
  app.post("/v1/projects", async (q, reply) => {
    const id = await asMember(q, "project:write", async (tx, me) => {
      const b = ProjectInput.parse(q.body);
      const u = new URL(b.sourceUrl);
      if (!/^https?:$/.test(u.protocol) || u.username || u.password)
        throw new HttpError(400, "invalid", "Địa chỉ phải là http(s) và không chứa mật khẩu");
      const p = await tx
        .insertInto("project")
        .values({
          org_id: me.orgId,
          name: b.name,
          source_url: u.href,
          authorization_basis: b.authorizationBasis,
          authorization_note: b.authorizationNote,
          created_by: me.principalId,
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      await audit(tx, me, q, "project.create", {
        projectId: p.id,
        url: u.href,
        authorizationBasis: b.authorizationBasis,
      });
      return p.id;
    });
    return reply.code(201).send({ id });
  });
  app.get("/v1/projects/:id", (q) =>
    asMember(q, null, async (tx) => {
      const { id } = Id.parse(q.params);
      const p = await tx.selectFrom("project").selectAll().where("id", "=", id).executeTakeFirst();
      if (!p) throw notFound();
      const snapshots = (await heads(tx).where("s.project_id", "=", id).execute()).map(head);
      const runs = (
        await tx
          .selectFrom("extraction_run")
          .selectAll()
          .where("project_id", "=", id)
          .orderBy("started_at", "desc")
          .limit(20)
          .execute()
      ).map(run);
      return {
        id: p.id,
        name: p.name,
        sourceUrl: p.source_url,
        authorizationBasis: p.authorization_basis,
        authorizationNote: p.authorization_note,
        createdAt: p.created_at.toISOString(),
        latest: snapshots[0] ?? null,
        running: runs.some((r) => r.status === "running"),
        runs,
        snapshots,
      };
    }),
  );

  app.post("/v1/projects/:id/runs", async (q, reply) => {
    const { id } = Id.parse(q.params);
    const job = await asMember(q, "run:start", async (tx, me) => {
      const b = RunInput.parse(q.body);
      const p = await tx
        .selectFrom("project")
        .select("source_url")
        .where("id", "=", id)
        .executeTakeFirst();
      if (!p) throw notFound();
      const live = await tx
        .selectFrom("extraction_run")
        .select("project_id")
        .where("status", "=", "running")
        .execute();
      if (live.some((r) => r.project_id === id))
        throw new HttpError(409, "already_running", "Dự án này đang được khảo sát");
      if (live.length >= MAX_RUNS_PER_ORG)
        throw new HttpError(
          429,
          "too_many_runs",
          `Mỗi tổ chức chạy tối đa ${MAX_RUNS_PER_ORG} lượt cùng lúc`,
        );
      const r = await tx
        .insertInto("extraction_run")
        .values({
          org_id: me.orgId,
          project_id: id,
          adapter: b.adapter,
          max_pages: b.maxPages,
          started_by: me.principalId,
        })
        .returning("id")
        .executeTakeFirstOrThrow()
        .catch((e: { code?: string }) => {
          if (e.code === "23505")
            throw new HttpError(409, "already_running", "Dự án này đang được khảo sát");
          throw e;
        });
      await audit(tx, me, q, "run.start", {
        projectId: id,
        runId: r.id,
        adapter: b.adapter,
        maxPages: b.maxPages,
      });
      return {
        orgId: me.orgId,
        runId: r.id,
        projectId: id,
        url: p.source_url,
        adapter: b.adapter,
        maxPages: b.maxPages,
      };
    });
    runner.start(job); // after commit, so the job always finds its row
    return reply.code(202).send({ id: job.runId });
  });
  app.get("/v1/runs/:id", (q) =>
    asMember(q, null, async (tx) => {
      const r = await tx
        .selectFrom("extraction_run")
        .selectAll()
        .where("id", "=", Id.parse(q.params).id)
        .executeTakeFirst();
      if (!r) throw notFound();
      return run(r);
    }),
  );
  app.post("/v1/runs/:id/cancel", (q) =>
    asMember(q, "run:start", async (tx, me) => {
      const { id } = Id.parse(q.params);
      const r = await tx
        .selectFrom("extraction_run")
        .select("status")
        .where("id", "=", id)
        .executeTakeFirst();
      if (!r) throw notFound();
      await audit(tx, me, q, "run.cancel", { runId: id });
      return { cancelling: r.status === "running" && runner.cancel(id) };
    }),
  );

  const load = async (tx: Tx, id: string) => {
    const s = await tx.selectFrom("snapshot").selectAll().where("id", "=", id).executeTakeFirst();
    if (!s) throw notFound();
    return { row: s, ir: s.document as CanonicalWebsiteIR };
  };
  app.get("/v1/snapshots/:id", (q) =>
    asMember(q, null, async (tx): Promise<SnapshotDetail> => {
      const { id } = Id.parse(q.params);
      const { row, ir } = await load(tx, id);
      const reviews = await reviewsOf(tx, id);
      const a = await tx
        .selectFrom("acceptance")
        .selectAll()
        .where("snapshot_id", "=", id)
        .executeTakeFirst();
      const p = await tx
        .selectFrom("project")
        .select("name")
        .where("id", "=", row.project_id)
        .executeTakeFirstOrThrow();
      return {
        ...head({ ...row, accepted_at: a?.at ?? null }),
        projectName: p.name,
        documentHash: row.document_hash,
        manifest: ir.manifest,
        site: ir.site,
        validation: row.validation as IRValidationResult,
        reviews,
        acceptance: a ? { by: a.principal_id, at: a.at.toISOString(), note: a.note } : null,
        blockers: blockersOf(ir, row.valid, reviews),
      };
    }),
  );
  app.get("/v1/snapshots/:id/ir", (q) =>
    asMember(q, null, async (tx) => (await load(tx, Id.parse(q.params).id)).ir),
  );
  app.get("/v1/snapshots/:id/targets", (q) =>
    asMember(q, null, async (tx) => {
      const { ir } = await load(tx, Id.parse(q.params).id);
      return TARGET_PROFILES.map((p) => ({ name: p.name, ...assessCompatibility(ir, p) }));
    }),
  );
  app.get("/v1/snapshots/:id/compare/:other", (q) =>
    asMember(q, null, async (tx) => {
      const { id, other } = Id.extend({ other: z.string().uuid() }).parse(q.params);
      const [l, r] = [await load(tx, id), await load(tx, other)];
      if (l.row.project_id !== r.row.project_id)
        throw new HttpError(
          400,
          "different_projects",
          "Chỉ so sánh được hai bản chụp của cùng một website",
        );
      const side = ({ row }: typeof l) => ({
        id: row.id,
        adapter: row.adapter,
        createdAt: row.created_at.toISOString(),
      });
      const mode = l.row.adapter === r.row.adapter ? "snapshots" : "adapters";
      return {
        ...compareIR(l.ir, r.ir, mode),
        left: side(l),
        right: side(r),
      } satisfies SnapshotComparison;
    }),
  );
  const refuseAccepted = async (tx: Tx, id: string) => {
    if (
      await tx
        .selectFrom("acceptance")
        .select("at")
        .where("snapshot_id", "=", id)
        .executeTakeFirst()
    )
      throw new HttpError(409, "accepted", "Bản chụp đã được nghiệm thu, không đổi được nữa");
  };
  /** Reviews and the acceptance of one snapshot take turns, so nothing changes under an acceptance. */
  const lock = async (tx: Tx, id: string) => {
    await sql`select pg_advisory_xact_lock(hashtextextended(${id}, 0))`.execute(tx);
  };
  app.post("/v1/snapshots/:id/reviews", async (q, reply) => {
    await asMember(q, "review:write", async (tx, me) => {
      const { id } = Id.parse(q.params);
      const b = ReviewInput.parse(q.body);
      const { ir } = await load(tx, id);
      await lock(tx, id);
      await refuseAccepted(tx, id);
      const losses = new Set(ir.provenance.losses.map((l) => l.id));
      const readings = new Set(ir.provenance.interpretations.map((i) => i.id));
      for (const t of b.targetIds) {
        if (!losses.has(t) && !readings.has(t))
          throw new HttpError(400, "unknown_target", `${t} không có trong bản chụp này`);
        const fits = losses.has(t)
          ? ["accepted_loss", "needs_work"]
          : ["approved", "rejected", "corrected", "needs_work"];
        if (!fits.includes(b.decision))
          throw new HttpError(400, "wrong_decision", `${t} không nhận quyết định “${b.decision}”`);
      }
      await tx
        .insertInto("review")
        .values(
          [...new Set(b.targetIds)].map((t) => ({
            org_id: me.orgId,
            snapshot_id: id,
            target_id: t,
            decision: b.decision,
            correction: b.decision === "corrected" ? b.correction! : null,
            note: b.note || null,
            principal_id: me.principalId,
          })),
        )
        .execute();
      await audit(tx, me, q, "snapshot.review", {
        snapshotId: id,
        decision: b.decision,
        targets: b.targetIds.length,
      });
    });
    return reply.code(201).send({ ok: true });
  });
  app.post("/v1/snapshots/:id/accept", async (q, reply) => {
    await asMember(q, "snapshot:accept", async (tx, me) => {
      const { id } = Id.parse(q.params);
      const { note } = AcceptInput.parse(q.body);
      const { row, ir } = await load(tx, id);
      await lock(tx, id);
      await refuseAccepted(tx, id);
      const open = blockersOf(ir, row.valid, await reviewsOf(tx, id));
      if (isOpen(open))
        throw new HttpError(
          409,
          "blocked",
          open.invalid
            ? "Bản chụp không hợp lệ"
            : `Còn ${open.losses.length} mất mát và ${open.interpretations.length} diễn giải chưa có quyết định`,
        );
      await tx
        .insertInto("acceptance")
        .values({
          org_id: me.orgId,
          snapshot_id: id,
          document_hash: row.document_hash,
          note,
          principal_id: me.principalId,
        })
        .execute();
      await audit(tx, me, q, "snapshot.accept", {
        snapshotId: id,
        documentHash: row.document_hash,
      });
    });
    return reply.code(201).send({ ok: true });
  });
  app.get("/v1/audit", (q) =>
    asMember(
      q,
      "audit:read",
      async (tx): Promise<AuditEvent[]> =>
        (
          await tx.selectFrom("audit_event").selectAll().orderBy("at", "desc").limit(200).execute()
        ).map((e) => ({
          id: e.event_id,
          at: e.at.toISOString(),
          by: e.principal_id,
          action: e.action,
          resource: e.resource as Record<string, unknown>,
          outcome: e.outcome,
        })),
    ),
  );
  return app;
}
