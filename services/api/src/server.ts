import { safeFetcher, type Fetcher } from "@webos/adapters";
import {
  AcceptInput,
  PERMISSIONS,
  ProjectInput,
  ReviewInput,
  RunInput,
  type AuditEvent,
  type Me,
  type Permission,
  type Persona,
  type ProjectHead,
  type Review,
  type Run,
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
import { issue, verify } from "./session.js";
import { blockersOf, isOpen } from "./snapshots.js";

export interface ApiOptions {
  db: Db;
  sessionSecret: string;
  /** Development sign-in with seeded people. The process entry refuses it in production. */
  personas: Persona[];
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
    me: Me,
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

  /** Role and membership come from the database on every request, never from the token. */
  async function asMember<T>(
    q: FastifyRequest,
    need: Permission | null,
    f: (tx: Tx, me: Me) => Promise<T>,
  ): Promise<T> {
    const token = /^Bearer (.+)$/.exec(q.headers.authorization ?? "")?.[1];
    const s = token ? verify(token, o.sessionSecret) : null;
    if (!s) throw new HttpError(401, "unauthenticated", "Cần đăng nhập");
    const denied = Symbol();
    const r = await withOrg(o.db, s.orgId, async (tx) => {
      const m = await tx
        .selectFrom("member")
        .innerJoin("org", "org.org_id", "member.org_id")
        .select(["display_name", "role", "org.name as org_name"])
        .where("principal_id", "=", s.principalId)
        .executeTakeFirst();
      if (!m) throw new HttpError(403, "not_a_member", "Tài khoản không còn thuộc tổ chức này");
      const me: Me = {
        principalId: s.principalId,
        displayName: m.display_name,
        role: m.role,
        orgId: s.orgId,
        orgName: m.org_name,
        permissions: PERMISSIONS[m.role],
      };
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

  app.get("/v1/health", async () => ({
    ok: true,
    signIn: o.personas.length ? "development" : "none",
  }));
  app.get("/v1/dev/personas", async () => o.personas);
  app.post("/v1/dev/login", async (q) => {
    const { orgId, principalId } = z
      .object({ orgId: z.string().uuid(), principalId: z.string().max(64) })
      .strict()
      .parse(q.body);
    if (!o.personas.some((p) => p.orgId === orgId && p.principalId === principalId))
      throw new HttpError(403, "not_a_member", "Không có tài khoản thử này");
    return { token: issue({ orgId, principalId }, o.sessionSecret) };
  });
  app.get("/v1/me", (q) => asMember(q, null, async (_tx, me) => me));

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
