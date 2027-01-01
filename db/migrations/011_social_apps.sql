-- A workspace can bring its own YouTube, TikTok or Instagram app keys instead of Syntra's.
-- The secret is encrypted with SOCIAL_TOKEN_KEY, like the account tokens.
create table social_apps (
  workspace_id uuid not null references workspaces (id) on delete cascade,
  platform text not null check (platform in ('youtube', 'tiktok', 'instagram')),
  client_id text not null,
  client_secret bytea not null,
  updated_by uuid references users (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (workspace_id, platform)
);

-- Which keys an account was connected with, so its token is refreshed with the same ones.
alter table social_accounts add column own_app boolean not null default false;
-- Uploads through a workspace's own YouTube app don't use Syntra's shared daily quota.
alter table social_posts add column own_app boolean not null default false;
