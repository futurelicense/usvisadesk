import { promises as fs } from "node:fs";
import path from "node:path";
import { sql } from "./db";

const DIR = path.join(process.cwd(), "db", "migrations");

/** Applies db/migrations/*.sql in order, each in its own transaction. Safe to run again. */
export async function migrate(log: (message: string) => void = console.log): Promise<void> {
  await sql`create table if not exists schema_migrations (
    name text primary key,
    applied_at timestamptz not null default now()
  )`;
  const done = new Set((await sql<{ name: string }[]>`select name from schema_migrations`).map((r) => r.name));
  const files = (await fs.readdir(DIR)).filter((f) => f.endsWith(".sql")).sort();

  for (const file of files) {
    if (done.has(file)) continue;
    const text = await fs.readFile(path.join(DIR, file), "utf8");
    await sql.begin(async (tx) => {
      await tx.unsafe(text);
      await tx`insert into schema_migrations (name) values (${file})`;
    });
    log(`applied ${file}`);
  }
  log("migrations up to date");
}
