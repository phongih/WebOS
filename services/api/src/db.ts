/* Tenant-scoped data access. Handlers never get a raw handle: only a transaction bound to one organization. */
import { Kysely, PostgresDialect, sql, type Generated, type Transaction } from "kysely";
import pg from "pg";
import type { Decision, ProjectInput, Role, RunStatus } from "@webos/contracts";

type Json = unknown;
export interface Database {
  org: { org_id: string; name: string };
  member: {
    org_id: string;
    principal_id: string;
    display_name: string;
    role: Role | null;
    role_set_by: Generated<string | null>;
    last_sign_in: Generated<Date | null>;
  };
  project: {
    org_id: string;
    id: Generated<string>;
    name: string;
    source_url: string;
    authorization_basis: ProjectInput["authorizationBasis"];
    authorization_note: string;
    created_by: string;
    created_at: Generated<Date>;
  };
  extraction_run: {
    org_id: string;
    id: Generated<string>;
    project_id: string;
    adapter: string;
    max_pages: number;
    status: Generated<RunStatus>;
    progress: Json | null;
    error: string | null;
    snapshot_id: string | null;
    started_by: string;
    started_at: Generated<Date>;
    finished_at: Date | null;
  };
  snapshot: {
    org_id: string;
    id: string;
    project_id: string;
    adapter: string;
    profile: string;
    content_hash: string;
    document_hash: string;
    document: Json;
    stats: Json;
    valid: boolean;
    validation: Json;
    created_at: Generated<Date>;
  };
  review: {
    org_id: string;
    seq: Generated<string>;
    snapshot_id: string;
    target_id: string;
    decision: Decision;
    correction: string | null;
    note: string | null;
    principal_id: string;
    at: Generated<Date>;
  };
  acceptance: {
    org_id: string;
    snapshot_id: string;
    document_hash: string;
    note: string;
    principal_id: string;
    at: Generated<Date>;
  };
  audit_event: {
    org_id: string;
    event_id: Generated<string>;
    at: Generated<Date>;
    principal_id: string;
    request_id: string;
    action: string;
    resource: Json;
    outcome: "allowed" | "denied";
  };
}
export type Db = Kysely<Database>;
export type Tx = Transaction<Database>;

export const connect = (url: string): Db =>
  new Kysely<Database>({
    dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString: url, max: 10 }) }),
  });

export const withOrg = <T>(db: Db, orgId: string, f: (tx: Tx) => Promise<T>): Promise<T> =>
  db.transaction().execute(async (tx) => {
    await sql`select set_config('app.org_id', ${orgId}, true)`.execute(tx);
    return f(tx);
  });

/** The API refuses to run as a role that row-level security does not bind. */
export async function assertBoundRole(db: Db): Promise<void> {
  const { rows } = await sql<{ bad: boolean }>`select rolsuper or rolbypassrls or exists (
    select 1 from pg_class where relname = 'snapshot' and relowner = pg_roles.oid) as bad from pg_roles where rolname = current_user`.execute(
    db,
  );
  if (rows[0]?.bad !== false)
    throw new Error("api: the database role is an owner, superuser or BYPASSRLS — use webos_app");
}
