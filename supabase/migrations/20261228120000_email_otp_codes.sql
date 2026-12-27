-- Short-lived 6-digit email verification codes for signup verification and
-- password reset. Only an HMAC of the code is stored; the plain code exists
-- solely in the outgoing email.
create table if not exists public.email_otp_codes (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  purpose text not null check (purpose in ('signup_verify', 'password_reset')),
  code_hash text not null,
  expires_at timestamptz not null,
  attempts integer not null default 0,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists email_otp_codes_lookup_idx
  on public.email_otp_codes (email, purpose, created_at desc);

-- Service-role only: no policies means anon/authenticated cannot read codes.
alter table public.email_otp_codes enable row level security;
revoke all on public.email_otp_codes from anon, authenticated;
