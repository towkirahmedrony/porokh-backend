-- Verification pipeline tables (verify_config / verify_queue / verify_flags).
--
-- These tables existed in production before any migration created them, so this
-- file only records what is live. Every statement is idempotent: on the current
-- database it is a no-op, and on a fresh database it creates the same objects.
--
-- FLAG-ONLY: nothing here touches questions, comprehensions or
-- question_verifications.

create table if not exists public.verify_config (
  id boolean primary key default true check (id),
  dry_run boolean not null default true,
  paused_until timestamptz,
  strong_verifiers text[] not null default array[
    'Claude Sonnet 5.6', 'Claude Sonnet 5.5', 'Claude Opus 5.5', 'GPT-6', 'ChatGPT (GPT-6)'
  ],
  updated_at timestamptz not null default now(),
  request_window_started_at timestamptz,
  request_count smallint not null default 0,
  tick_interval_seconds smallint not null default 10,
  cost_cap_usd numeric(10, 4) not null default 5,
  total_cost_usd numeric(12, 6) not null default 0,
  key_state jsonb not null default '{}'::jsonb
);

insert into public.verify_config (id) values (true) on conflict (id) do nothing;

create table if not exists public.verify_queue (
  question_id uuid primary key references public.questions (id) on delete cascade,
  priority smallint not null default 100,
  state text not null default 'pending'
    check (state in ('pending', 'processing', 'done', 'failed')),
  attempts smallint not null default 0,
  locked_at timestamptz,
  checked_revision integer,
  checked_at timestamptz,
  model text,
  last_error text,
  created_at timestamptz not null default now()
);

create index if not exists verify_queue_pick_idx
  on public.verify_queue (priority, created_at) where state = 'pending';

create table if not exists public.verify_flags (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.questions (id) on delete cascade,
  revision integer,
  category text not null
    check (category in ('typo', 'translation', 'calculation', 'answer_mismatch',
                        'option_issue', 'latex', 'explanation', 'missing_stimulus', 'other')),
  severity text not null default 'medium' check (severity in ('low', 'medium', 'high')),
  field text not null default '',
  current_value text,
  suggested_value text,
  reason text,
  model text,
  review_status text not null default 'open'
    check (review_status in ('open', 'fixed', 'dismissed')),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists verify_flags_open_uniq
  on public.verify_flags (question_id, category, field) where review_status = 'open';
create index if not exists verify_flags_review_idx
  on public.verify_flags (review_status, severity, created_at);

-- Service-role only: RLS on with no policies, so anon/authenticated see nothing.
alter table public.verify_config enable row level security;
alter table public.verify_queue enable row level security;
alter table public.verify_flags enable row level security;
