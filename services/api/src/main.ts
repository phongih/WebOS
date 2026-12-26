/* WebOS API process entry. Configuration comes from the environment only. */
import { sql } from "kysely";
import { assertBoundRole, connect } from "./db.js";
import { PERSONAS } from "./seed.js";
import { httpIios } from "./iios.js";
import { buildApi, type ApiOptions } from "./server.js";

const need = (name: string): string => {
  const v = process.env[name];
  if (!v) throw new Error(`api: ${name} is required`);
  return v;
};
const production = process.env.NODE_ENV === "production";
const host = process.env.HOST ?? "127.0.0.1";
const loopback = host === "127.0.0.1" || host === "::1";
/** ADR-010: IIOS, or the development people. Never both, and in production only IIOS. */
function signIn(): ApiOptions["signIn"] {
  if (process.env.WEBOS_IIOS_URL) {
    if (process.env.WEBOS_DEV_LOGIN === "1")
      throw new Error("api: WEBOS_DEV_LOGIN and WEBOS_IIOS_URL exclude each other");
    const url = new URL(process.env.WEBOS_IIOS_URL);
    if (url.protocol !== "https:" && !["127.0.0.1", "[::1]"].includes(url.hostname))
      throw new Error("api: WEBOS_IIOS_URL must be https, or http on this machine");
    const clientSecret = need("WEBOS_IIOS_CLIENT_SECRET");
    if (clientSecret.length < 32)
      throw new Error("api: WEBOS_IIOS_CLIENT_SECRET needs at least 32 characters");
    const googleClientId = process.env.WEBOS_GOOGLE_CLIENT_ID;
    if (googleClientId && !/^[\w-]+\.apps\.googleusercontent\.com$/.test(googleClientId))
      throw new Error("api: WEBOS_GOOGLE_CLIENT_ID does not look like a Google client id");
    const emailCode = process.env.WEBOS_SIGNIN_EMAIL === "1";
    if (!googleClientId && !emailCode)
      throw new Error(
        "api: set WEBOS_GOOGLE_CLIENT_ID or WEBOS_SIGNIN_EMAIL=1, or nobody can sign in",
      );
    return {
      mode: "iios",
      iios: httpIios({ baseUrl: url.href, clientSecret }),
      emailCode,
      ...(googleClientId ? { googleClientId } : {}),
    };
  }
  if (production)
    throw new Error(
      "api: refused with NODE_ENV=production without IIOS sign-in (WEBOS_IIOS_URL, ADR-010)",
    );
  if (process.env.WEBOS_DEV_LOGIN !== "1")
    throw new Error("api: set WEBOS_IIOS_URL, or WEBOS_DEV_LOGIN=1 for the development sign-in");
  if (!loopback) throw new Error("api: the development sign-in stays on loopback (HOST)");
  const sessionSecret = need("WEBOS_SESSION_SECRET");
  if (sessionSecret.length < 32)
    throw new Error("api: WEBOS_SESSION_SECRET needs at least 32 characters");
  return { mode: "development", sessionSecret, personas: PERSONAS };
}
if (production && process.env.WEBOS_ALLOW_PRIVATE_TARGETS === "1")
  throw new Error("api: WEBOS_ALLOW_PRIVATE_TARGETS is refused with NODE_ENV=production");
const chosen = signIn();

const db = connect(need("DATABASE_URL"));
await assertBoundRole(db);
const { rows } = await sql<{ n: number }>`select webos_fail_orphan_runs() as n`.execute(db);
const app = buildApi({
  db,
  signIn: chosen,
  allowPrivateTargets: process.env.WEBOS_ALLOW_PRIVATE_TARGETS === "1",
  delayMs: Number(process.env.WEBOS_CRAWL_DELAY_MS ?? 200),
  logger: true,
});
if (rows[0]?.n) app.log.warn(`${rows[0].n} runs were interrupted by the last restart`);
await app.listen({ host, port: Number(process.env.PORT ?? 8795) });
for (const s of ["SIGTERM", "SIGINT"] as const)
  process.once(s, () => void app.close().then(() => db.destroy()));
