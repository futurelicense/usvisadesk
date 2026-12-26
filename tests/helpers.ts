import http from "node:http";
import type { AddressInfo } from "node:net";
import { hashPassword, type User } from "../src/server/auth";
import { sql } from "../src/server/db";
import { getNicheBySlug } from "../src/server/feed";
import { migrate } from "../src/server/migrate";
import { seedCatalog } from "../src/server/seed";
import { createWorkspace, workspaceForUser, workspaceNiches, type WorkspaceContext } from "../src/server/workspace";
import { DEFAULT_BRAND } from "../src/lib/studio/draft";

/** Resets the test database. Refuses anything not named *_test, because it drops everything. */
export async function resetDatabase() {
  const [{ db }] = await sql<{ db: string }[]>`select current_database() as db`;
  if (!db.endsWith("_test")) throw new Error(`Refusing to reset "${db}". Point PGDATABASE at a *_test database.`);
  await sql.unsafe("drop schema public cascade; create schema public;");
  await migrate(() => {});
  await seedCatalog();
  // Seeded sources point at real feeds; tests use their own.
  await sql`update sources set status = 'paused'`;
}

export interface FakeFeed {
  url: string;
  requests: () => number;
  setItems: (items: { title: string; link: string; description?: string; date?: string }[]) => void;
  failWith: (status: number | null) => void;
  close: () => Promise<void>;
}

/** A local RSS server whose items and failures the test controls. */
export async function startFakeFeed(): Promise<FakeFeed> {
  let count = 0;
  let status: number | null = null;
  let items: { title: string; link: string; description?: string; date?: string }[] = [];
  const server = http.createServer((_req, res) => {
    count++;
    if (status) {
      res.statusCode = status;
      res.end("upstream error");
      return;
    }
    res.setHeader("content-type", "application/rss+xml");
    res.end(`<?xml version="1.0"?><rss version="2.0"><channel><title>Fake</title>${items
      .map(
        (i) =>
          `<item><title>${i.title}</title><link>${i.link}</link><description>${i.description ?? ""}</description><pubDate>${
            i.date ?? new Date().toUTCString()
          }</pubDate></item>`,
      )
      .join("")}</channel></rss>`);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/feed.xml`,
    requests: () => count,
    setItems: (next) => (items = next),
    failWith: (next) => (status = next),
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

export async function makeMember(email: string, nicheSlug = "immigration", sourceIds: string[] = []): Promise<WorkspaceContext> {
  const [row] = await sql<{ id: string }[]>`
    insert into users (email, name, password_hash) values (${email}, ${email}, ${await hashPassword("password-123")})
    returning id`;
  const user: User = { id: row.id, email, name: email, isPlatformAdmin: false };
  const niche = (await getNicheBySlug(nicheSlug))!;
  await createWorkspace(user, { name: `${email} workspace`, nicheId: niche.id, sourceIds, brand: { ...DEFAULT_BRAND } });
  const workspace = (await workspaceForUser(user.id))!;
  return { user, workspace, niche, niches: await workspaceNiches(workspace) };
}
