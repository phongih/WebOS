/* Synthetic organizations and people for development. Refuses production. */
import type { Persona } from "@webos/contracts";
import pg from "pg";

const org = (n: number, name: string, people: [string, string, Persona["role"]][]): Persona[] =>
  people.map(([principalId, displayName, role]) => ({
    orgId: `00000000-0000-4000-8000-00000000000${n}`,
    orgName: name,
    principalId,
    displayName,
    role,
  }));
export const PERSONAS: Persona[] = [
  ...org(1, "Xưởng Web Mẫu", [
    ["an-quan-tri", "An (quản trị)", "admin"],
    ["binh-van-hanh", "Bình (vận hành)", "operator"],
    ["chi-kien-truc", "Chi (kiến trúc sư)", "reviewer"],
    ["dung-khach", "Dũng (khách xem)", "viewer"],
  ]),
  ...org(2, "Tổ chức Khác", [["em-quan-tri", "Em (quản trị)", "admin"]]),
];
export async function seed(url: string): Promise<void> {
  if (process.env.NODE_ENV === "production")
    throw new Error("seed: refused with NODE_ENV=production");
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    for (const p of PERSONAS) {
      await c.query("begin");
      await c.query("select set_config('app.org_id', $1, true)", [p.orgId]);
      await c.query("insert into org values ($1, $2) on conflict do nothing", [p.orgId, p.orgName]);
      await c.query("insert into member values ($1, $2, $3, $4) on conflict do nothing", [
        p.orgId,
        p.principalId,
        p.displayName,
        p.role,
      ]);
      await c.query("commit");
    }
  } finally {
    await c.end();
  }
}
if (
  process.argv[1] &&
  /seed\.(mjs|ts)$/.test(process.argv[1]) &&
  import.meta.url === `file://${process.argv[1]}`
) {
  if (!process.env.DATABASE_URL_MIGRATE) throw new Error("seed: DATABASE_URL_MIGRATE is required");
  await seed(process.env.DATABASE_URL_MIGRATE);
  console.log(`seed: ${PERSONAS.length} people`);
}
