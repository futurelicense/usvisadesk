-- Leased reservations prevent duplicate paid jobs across web processes.
create table ai_draft_jobs (
  key text primary key,
  token uuid not null,
  expires_at timestamptz not null
);
create index ai_usage_created_idx on ai_usage (created_at desc);
