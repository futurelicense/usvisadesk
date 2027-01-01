-- Admin dashboard: suspended accounts, last activity, and a log of admin actions.
alter table users add column suspended_at timestamptz;
alter table users add column last_seen_at timestamptz;

create table admin_actions (
  id bigserial primary key,
  admin_id uuid references users (id) on delete set null,
  action text not null,
  target_type text not null,
  target_id text not null,
  detail jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index admin_actions_created_idx on admin_actions (created_at desc);
