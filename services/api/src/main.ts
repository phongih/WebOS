/* WebOS API process entry. Configuration comes from the environment only. */
import { sql } from "kysely";
import { assertBoundRole, connect } from "./db.js";
import { PERSONAS } from "./seed.js";
import { buildApi } from "./server.js";

const need = (name: string): string => {
  const v = process.env[name];
  if (!v) throw new Error(`api: ${name} is required`);
  return v;
};
// B0 has no real sign-in yet (ADR-010). Until it does, there is nothing safe to run in production.
if (process.env.NODE_ENV === "production")
  throw new Error(
    "api: refused with NODE_ENV=production — B0 only has the development sign-in (ADR-010)",
  );
if (process.env.WEBOS_DEV_LOGIN !== "1")
  throw new Error("api: set WEBOS_DEV_LOGIN=1 to accept the development sign-in");
const sessionSecret = need("WEBOS_SESSION_SECRET");
if (sessionSecret.length < 32)
  throw new Error("api: WEBOS_SESSION_SECRET needs at least 32 characters");
const host = process.env.HOST ?? "127.0.0.1";
if (host !== "127.0.0.1" && host !== "::1" && process.env.WEBOS_ALLOW_REMOTE !== "1")
  throw new Error("api: the development sign-in stays on loopback (HOST)");

const db = connect(need("DATABASE_URL"));
await assertBoundRole(db);
const { rows } = await sql<{ n: number }>`select webos_fail_orphan_runs() as n`.execute(db);
const app = buildApi({
  db,
  sessionSecret,
  personas: PERSONAS,
  allowPrivateTargets: process.env.WEBOS_ALLOW_PRIVATE_TARGETS === "1",
  delayMs: Number(process.env.WEBOS_CRAWL_DELAY_MS ?? 200),
  logger: true,
});
if (rows[0]?.n) app.log.warn(`${rows[0].n} runs were interrupted by the last restart`);
await app.listen({ host, port: Number(process.env.PORT ?? 8795) });
for (const s of ["SIGTERM", "SIGINT"] as const)
  process.once(s, () => void app.close().then(() => db.destroy()));
