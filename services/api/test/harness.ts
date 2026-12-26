/* One throwaway database per test file, with the API connecting as the bound application role. */
import { randomBytes } from "node:crypto";
import pg from "pg";
import { connect, type Db } from "../src/db.js";
import { migrate, MIGRATIONS_DIR } from "../src/migrate.js";

export interface TestDb {
  ownerUrl: string;
  appUrl: string;
  db: Db;
  su: pg.Client;
  drop(): Promise<void>;
}
export async function testDb(label: string): Promise<TestDb> {
  const ADMIN = process.env.WEBOS_TEST_PG_ADMIN_URL;
  if (!ADMIN) throw new Error("Set WEBOS_TEST_PG_ADMIN_URL (a throwaway PostgreSQL superuser URL)");
  const name = `webos_test_${label}_${process.pid}`;
  const user = `webos_api_${label}_${process.pid}`;
  const pw = randomBytes(12).toString("hex");
  const url = (login?: boolean) => {
    const u = new URL(ADMIN);
    u.pathname = `/${name}`;
    if (login) [u.username, u.password] = [user, pw];
    return u.href;
  };
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(
    `do $$ begin if not exists (select 1 from pg_roles where rolname = 'webos_app') then create role webos_app nologin; end if; end $$`,
  );
  await admin.query(`create role ${user} login password '${pw}' in role webos_app`);
  await admin.query(`create database ${name}`);
  await migrate(url(), MIGRATIONS_DIR);
  const again = await migrate(url(), MIGRATIONS_DIR);
  if (again.applied.length) throw new Error("migrations are not idempotent");
  const su = new pg.Client({ connectionString: url() });
  await su.connect();
  const db = connect(url(true));
  return {
    ownerUrl: url(),
    appUrl: url(true),
    db,
    su,
    async drop() {
      await db.destroy();
      await su.end();
      await admin.query(`drop database if exists ${name} with (force)`);
      await admin.query(`drop role if exists ${user}`);
      await admin.end();
    },
  };
}
