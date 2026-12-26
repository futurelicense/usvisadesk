-- Syntra: workspaces follow several industries ("lanes"), sign in with Google or a passkey,
-- have a 14-day trial then a subscription, and keep infographics alongside posts.

-- Lanes ----------------------------------------------------------------------
-- workspaces.niche_id stays as the primary industry (Studio defaults, disclaimers).
create table workspace_niches (
  workspace_id uuid not null references workspaces (id) on delete cascade,
  niche_id uuid not null references niches (id),
  position integer not null default 0,
  created_at timestamptz not null default now(),
  primary key (workspace_id, niche_id)
);
create index workspace_niches_niche_idx on workspace_niches (niche_id);
insert into workspace_niches (workspace_id, niche_id, position)
select id, niche_id, 0 from workspaces
on conflict do nothing;

-- Sign-in methods ----------------------------------------------------------------
-- Accounts made with a password haven't proven they own their email address. Google
-- sign-in has, so it may take over an unverified account (and turns its password off).
alter table users add column email_verified boolean not null default false;
alter table users add column google_sub text unique;

create table passkeys (
  -- The credential id, base64url.
  id text primary key,
  user_id uuid not null references users (id) on delete cascade,
  public_key bytea not null,
  counter bigint not null default 0,
  transports text[] not null default '{}',
  name text not null default '',
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
create index passkeys_user_idx on passkeys (user_id);

-- One-time WebAuthn challenges, kept for a few minutes.
create table auth_challenges (
  id uuid primary key default gen_random_uuid(),
  challenge text not null,
  user_id uuid references users (id) on delete cascade,
  purpose text not null check (purpose in ('register', 'login')),
  expires_at timestamptz not null
);

-- Billing ----------------------------------------------------------------------
create table subscriptions (
  workspace_id uuid primary key references workspaces (id) on delete cascade,
  status text not null default 'trialing' check (status in ('trialing', 'active', 'past_due', 'canceled')),
  trial_ends_at timestamptz not null,
  current_period_end timestamptz,
  provider text,
  customer_code text,
  subscription_code text,
  email_token text,
  updated_at timestamptz not null default now()
);
-- Existing workspaces start their trial now.
insert into subscriptions (workspace_id, trial_ends_at)
select id, now() + interval '14 days' from workspaces
on conflict do nothing;

-- Each payment provider event is applied once.
create table billing_events (
  id text primary key,
  workspace_id uuid references workspaces (id) on delete set null,
  kind text not null,
  amount integer,
  received_at timestamptz not null default now()
);

-- Library ----------------------------------------------------------------------
alter table drafts add column published_at timestamptz;

create table infographics (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  created_by uuid references users (id) on delete set null,
  update_id text references updates (id) on delete set null,
  title text not null default '',
  spec jsonb not null,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index infographics_workspace_idx on infographics (workspace_id, updated_at desc);
