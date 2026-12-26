/* Runs extractions inside the API process, one per project; the database enforces the "one". */
import { genericCrawler, wordpressAdapter, type Fetcher } from "@webos/adapters";
import { contentHash, documentHash, validateIR } from "@webos/ir";
import { randomUUID } from "node:crypto";
import { withOrg, type Db } from "./db.js";
import { statsOf } from "./snapshots.js";

export interface RunJob {
  orgId: string;
  runId: string;
  projectId: string;
  url: string;
  adapter: "generic-crawler" | "wordpress";
  maxPages: number;
}
export function createRunner(db: Db, makeFetcher: () => Fetcher, log: (m: string) => void) {
  const live = new Map<string, { abort: AbortController; done: Promise<void> }>();
  const set = (j: RunJob, values: Record<string, unknown>) =>
    withOrg(db, j.orgId, (tx) =>
      tx
        .updateTable("extraction_run")
        .set(values)
        .where("id", "=", j.runId)
        .where("status", "=", "running")
        .executeTakeFirst(),
    );

  async function work(j: RunJob, abort: AbortController): Promise<void> {
    let saved = 0;
    try {
      const adapter = j.adapter === "wordpress" ? wordpressAdapter() : genericCrawler;
      const ir = await adapter.extract(
        await adapter.inspect(
          { url: j.url, projectId: j.projectId },
          {
            fetcher: makeFetcher(),
            maxPages: j.maxPages,
            snapshotId: randomUUID(),
            signal: abort.signal,
            onProgress: (progress) => {
              if (Date.now() - saved < 700) return;
              saved = Date.now();
              void set(j, { progress: JSON.stringify(progress) }).catch(() => undefined);
            },
          },
        ),
      );
      abort.signal.throwIfAborted();
      const validation = validateIR(ir);
      const id = ir.manifest.snapshotId;
      // The snapshot and the end of the run are one transaction: no run without its result, or the reverse.
      await withOrg(db, j.orgId, async (tx) => {
        await tx
          .insertInto("snapshot")
          .values({
            org_id: j.orgId,
            id,
            project_id: j.projectId,
            adapter: ir.manifest.sourceAdapter.name,
            profile: ir.manifest.extractionProfile,
            content_hash: contentHash(ir),
            document_hash: documentHash(ir),
            document: JSON.stringify(ir),
            stats: JSON.stringify(statsOf(ir)),
            valid: validation.valid,
            validation: JSON.stringify(validation),
          })
          .execute();
        await tx
          .updateTable("extraction_run")
          .set({ status: "succeeded", snapshot_id: id, finished_at: new Date() })
          .where("id", "=", j.runId)
          .where("status", "=", "running")
          .executeTakeFirstOrThrow();
      });
    } catch (e) {
      const cancelled = abort.signal.aborted;
      if (!cancelled) log(`run ${j.runId} failed: ${(e as Error).message}`);
      await set(j, {
        status: cancelled ? "cancelled" : "failed",
        error: cancelled ? null : (e as Error).message.slice(0, 500),
        finished_at: new Date(),
      }).catch((x: Error) => log(`run ${j.runId}: ${x.message}`));
    } finally {
      live.delete(j.runId);
    }
  }
  return {
    get size() {
      return live.size;
    },
    start(j: RunJob): void {
      const abort = new AbortController();
      live.set(j.runId, { abort, done: work(j, abort) });
    },
    cancel(runId: string): boolean {
      live.get(runId)?.abort.abort();
      return live.has(runId);
    },
    async stop(): Promise<void> {
      const all = [...live.values()];
      all.forEach((r) => r.abort.abort());
      await Promise.all(all.map((r) => r.done));
    },
  };
}
