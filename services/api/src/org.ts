/*
 * Opens an organization in WebOS, for people who already have it in IIOS. The owner runs it:
 *   DATABASE_URL_MIGRATE=… node dist/org.mjs <org uuid> <name>
 * People are not listed here: they sign in through IIOS and an administrator gives them a role.
 */
import pg from "pg";

export async function openOrg(
  url: string,
  orgId: string,
  name: string,
): Promise<"opened" | "renamed"> {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(orgId))
    throw new Error("org: the id must be a lower-case uuid (the same as in IIOS)");
  if (!name.trim()) throw new Error("org: a name is required");
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    await c.query("begin");
    await c.query("select set_config('app.org_id', $1, true)", [orgId]);
    const r = await c.query("insert into org values ($1, $2) on conflict (org_id) do nothing", [
      orgId,
      name.trim(),
    ]);
    if (!r.rowCount)
      await c.query("update org set name = $2 where org_id = $1", [orgId, name.trim()]);
    await c.query("commit");
    return r.rowCount ? "opened" : "renamed";
  } finally {
    await c.end();
  }
}
if (
  process.argv[1] &&
  /org\.(mjs|ts)$/.test(process.argv[1]) &&
  import.meta.url === `file://${process.argv[1]}`
) {
  const url = process.env.DATABASE_URL_MIGRATE;
  if (!url) throw new Error("org: DATABASE_URL_MIGRATE is required (the owner role)");
  console.log(`org: ${await openOrg(url, process.argv[2] ?? "", process.argv.slice(3).join(" "))}`);
}
