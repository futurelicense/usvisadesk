-- Posting directly to YouTube, TikTok and Instagram.

-- Accounts a workspace connected. Tokens are encrypted with SOCIAL_TOKEN_KEY before they're
-- stored, so a database leak alone doesn't expose them.
create table social_accounts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  platform text not null check (platform in ('youtube', 'tiktok', 'instagram')),
  external_id text not null,
  name text not null default '',
  handle text not null default '',
  avatar_url text not null default '',
  access_token bytea not null,
  refresh_token bytea,
  expires_at timestamptz,
  refresh_expires_at timestamptz,
  scopes text not null default '',
  status text not null default 'active' check (status in ('active', 'expired')),
  last_error text,
  connected_by uuid references users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, platform, external_id)
);

-- A file made in the browser, uploaded in parts, kept until its posts finish. Instagram
-- fetches it from a link with an unguessable token; only the token's hash is stored.
create table social_media (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  created_by uuid references users (id) on delete set null,
  kind text not null check (kind in ('video', 'image')),
  mime text not null check (mime in ('video/mp4', 'image/jpeg')),
  size int not null check (size > 0 and size <= 100000000),
  data bytea,
  public_token_hash text unique,
  complete boolean not null default false,
  expires_at timestamptz not null default now() + interval '1 day',
  created_at timestamptz not null default now()
);
create index social_media_expires_idx on social_media (expires_at);

create table social_media_parts (
  media_id uuid not null references social_media (id) on delete cascade,
  n int not null check (n >= 0 and n < 100),
  data bytea not null,
  primary key (media_id, n)
);

-- One post to one account. The runner moves it through its steps.
create table social_posts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  created_by uuid references users (id) on delete set null,
  account_id uuid references social_accounts (id) on delete set null,
  platform text not null check (platform in ('youtube', 'tiktok', 'instagram')),
  draft_id uuid references drafts (id) on delete set null,
  infographic_id uuid references infographics (id) on delete set null,
  plan_id uuid references scheduled_posts (id) on delete set null,
  media_id uuid references social_media (id) on delete set null,
  options jsonb not null default '{}',
  state jsonb not null default '{}',
  status text not null default 'queued' check (status in ('queued', 'processing', 'published', 'failed')),
  next_step_at timestamptz not null default now(),
  attempts int not null default 0,
  remote_id text,
  remote_url text,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz
);
create index social_posts_workspace_idx on social_posts (workspace_id, created_at desc);
create index social_posts_due_idx on social_posts (next_step_at) where status in ('queued', 'processing');
