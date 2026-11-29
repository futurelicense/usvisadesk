-- Images uploaded in the Studio. Stored per workspace and served only to its members.
create table assets (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  created_by uuid references users (id) on delete set null,
  mime text not null check (mime in ('image/webp', 'image/png', 'image/jpeg')),
  bytes bytea not null,
  width integer not null check (width between 1 and 4096),
  height integer not null check (height between 1 and 4096),
  created_at timestamptz not null default now()
);
create index assets_workspace_idx on assets (workspace_id, created_at desc);
