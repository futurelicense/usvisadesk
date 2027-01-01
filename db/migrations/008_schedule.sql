-- Scheduled posts: a post or infographic planned for a time, with a reminder to the person
-- who planned it. Posting stays manual (one tap from the reminder), so no social account
-- access is needed.
create table scheduled_posts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  created_by uuid references users (id) on delete set null,
  kind text not null check (kind in ('draft', 'infographic')),
  draft_id uuid references drafts (id) on delete cascade,
  infographic_id uuid references infographics (id) on delete cascade,
  due_at timestamptz not null,
  channel text not null default '' check (length(channel) <= 20),
  note text not null default '' check (length(note) <= 280),
  reminded_at timestamptz,
  done_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((kind = 'draft') = (draft_id is not null)),
  check ((kind = 'infographic') = (infographic_id is not null))
);
create index scheduled_posts_workspace_idx on scheduled_posts (workspace_id, due_at);
-- The reminder pass only looks at open, unreminded plans.
create index scheduled_posts_due_idx on scheduled_posts (due_at) where reminded_at is null and done_at is null;

-- Browser push subscriptions for reminders. Pushes carry no content: the service worker
-- fetches what's due with the person's own session, so nothing readable passes through
-- the push service.
create table push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users (id) on delete cascade,
  endpoint text not null unique check (length(endpoint) <= 1000),
  failures int not null default 0,
  created_at timestamptz not null default now(),
  last_ok_at timestamptz
);
create index push_subscriptions_user_idx on push_subscriptions (user_id);
