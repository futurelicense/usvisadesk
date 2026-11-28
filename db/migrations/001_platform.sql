-- Multi-niche platform: accounts, workspaces, the shared source catalog, ingested updates,
-- refresh history, and workspace data (follows, bookmarks, drafts, AI usage).

create table users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email)),
  name text not null default '',
  password_hash text not null,
  is_platform_admin boolean not null default false,
  created_at timestamptz not null default now()
);

-- Only a hash of each session token is stored, so a database leak doesn't expose live sessions.
create table sessions (
  token_hash text primary key,
  user_id uuid not null references users (id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index sessions_user_idx on sessions (user_id);

create table niches (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null,
  description text not null default '',
  -- [{ slug, label, keywords[], titleOnly? }] used to tag updates for this niche.
  topics jsonb not null default '[]',
  status text not null default 'active' check (status in ('active', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table sources (
  id uuid primary key default gen_random_uuid(),
  -- Stable key used by seeds and by the legacy feed (e.g. 'uscis-alerts').
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null,
  connector text not null check (connector in ('rss', 'federal_register', 'reference')),
  url text not null default '',
  config jsonb not null default '{}',
  tier text not null default 'official' check (tier in ('official', 'news')),
  refresh_minutes integer not null default 60 check (refresh_minutes between 5 and 10080),
  status text not null default 'draft' check (status in ('draft', 'active', 'paused')),
  next_run_at timestamptz,
  -- Set while a refresh holds the source, so two runs never fetch it at once.
  locked_until timestamptz,
  last_attempt_at timestamptz,
  last_success_at timestamptz,
  latest_item_at timestamptz,
  last_new_items integer,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index sources_due_idx on sources (next_run_at) where status = 'active';

-- One upstream source can feed several niches, each with its own filters.
create table source_niches (
  source_id uuid not null references sources (id) on delete cascade,
  niche_id uuid not null references niches (id) on delete cascade,
  -- { include[], includeIn: 'text'|'title', exclude[], topics[], locations[] }
  filters jsonb not null default '{}',
  is_default boolean not null default true,
  position integer not null default 0,
  primary key (source_id, niche_id)
);
create index source_niches_niche_idx on source_niches (niche_id);

-- One normalized record per update. The id is the same hash the file-based feed used.
create table updates (
  id text primary key,
  url text not null,
  title text not null,
  summary text not null default '',
  publisher text not null,
  published_at timestamptz not null,
  first_seen_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index updates_published_idx on updates (published_at desc);

create table update_sources (
  update_id text not null references updates (id) on delete cascade,
  source_id uuid not null references sources (id) on delete cascade,
  first_seen_at timestamptz not null default now(),
  primary key (update_id, source_id)
);
create index update_sources_source_idx on update_sources (source_id);

create table refresh_runs (
  id bigint generated always as identity primary key,
  source_id uuid not null references sources (id) on delete cascade,
  trigger text not null check (trigger in ('schedule', 'manual', 'cli')),
  status text not null check (status in ('running', 'success', 'failed')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  fetched integer,
  new_items integer,
  error text
);
create index refresh_runs_source_idx on refresh_runs (source_id, started_at desc);

create table workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  niche_id uuid not null references niches (id),
  brand jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table workspace_members (
  workspace_id uuid not null references workspaces (id) on delete cascade,
  user_id uuid not null references users (id) on delete cascade,
  role text not null default 'owner' check (role in ('owner', 'member')),
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index workspace_members_user_idx on workspace_members (user_id);

-- The sources a workspace follows, chosen from its niche's approved sources.
create table workspace_sources (
  workspace_id uuid not null references workspaces (id) on delete cascade,
  source_id uuid not null references sources (id) on delete cascade,
  primary key (workspace_id, source_id)
);

create table bookmarks (
  workspace_id uuid not null references workspaces (id) on delete cascade,
  update_id text not null references updates (id) on delete cascade,
  created_by uuid references users (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (workspace_id, update_id)
);

create table drafts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  created_by uuid references users (id) on delete set null,
  origin text not null check (origin in ('update', 'original')),
  update_id text references updates (id) on delete set null,
  title text not null default '',
  design jsonb not null,
  -- The content fingerprint an editor confirmed against the source. Any edit changes it.
  verified_hash text,
  verified_by uuid references users (id) on delete set null,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index drafts_workspace_idx on drafts (workspace_id, updated_at desc);
create index drafts_update_idx on drafts (workspace_id, update_id);

-- Saved AI results, so the same source text is never paid for twice.
create table ai_drafts (
  key text primary key,
  draft jsonb not null,
  created_at timestamptz not null default now()
);

create table ai_usage (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references workspaces (id) on delete cascade,
  user_id uuid references users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index ai_usage_workspace_idx on ai_usage (workspace_id, created_at desc);
