-- Narrated reels: generated speech is cached so the same words in the same voice are only
-- paid for once, and usage is counted per workspace to cap costs.
create table voice_clips (
  key text primary key,
  audio bytea not null,
  created_at timestamptz not null default now()
);

create table voice_usage (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references workspaces (id) on delete cascade,
  user_id uuid references users (id) on delete set null,
  chars integer not null check (chars > 0),
  created_at timestamptz not null default now()
);
create index voice_usage_workspace_idx on voice_usage (workspace_id, created_at desc);
create index voice_usage_created_idx on voice_usage (created_at desc);
