-- Sign-in internals: password hashes, sessions and codes. Only the `dse_auth` login can reach them.
-- The name is not `auth`, because Supabase keeps its own tables there.
create schema identity;
grant usage on schema identity to dse_auth;

-- The columns of the first three tables follow Better Auth, which reads and writes them.
create table identity.users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email)),
  email_verified boolean not null default false,
  -- Better Auth needs these two. Names are in app.profiles, so they stay empty.
  name text not null default '' check (name = ''),
  image text check (image is null),
  -- For messages that no page asked for, such as a warning about a change.
  language text not null default 'en' check (language in ('en', 'zh-HK')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table identity.credentials (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references identity.users on delete cascade,
  account_id text not null check (account_id = user_id::text),
  provider_id text not null default 'credential' check (provider_id = 'credential'),
  password text not null check (password like '$argon2id$%'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table identity.sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references identity.users on delete cascade,
  token text not null unique,
  expires_at timestamptz not null,
  user_agent text,
  -- We do not keep addresses.
  ip_address text check (ip_address = ''),
  -- When the password was last accepted in this session. Sensitive changes need it to be recent.
  password_confirmed_at timestamptz not null default now(),
  -- When the person gave their name and phone in this session.
  details_confirmed_at timestamptz,
  -- When the last sign-in step was done. Nothing opens before that.
  ready_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on identity.sessions (user_id);

-- A registration that waits for the emailed code. It is not an account.
create table identity.registrations (
  id uuid primary key default gen_random_uuid(),
  email text not null check (email = lower(email)),
  password_hash text not null check (password_hash like '$argon2id$%'),
  first_name text not null,
  last_name text,
  name_order text not null,
  phone text not null,
  terms_version text not null,
  privacy_version text not null,
  marketing_consent boolean not null,
  language text not null check (language in ('en', 'zh-HK')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index on identity.registrations (expires_at);

create table identity.codes (
  id uuid primary key default gen_random_uuid(),
  purpose text not null check (purpose in ('registration', 'email', 'phone')),
  registration_id uuid references identity.registrations on delete cascade,
  user_id uuid references identity.users on delete cascade,
  -- The email or phone it was sent to.
  destination text not null,
  -- Keyed with a server secret, because six digits are quick to guess from a plain hash.
  code_hash text not null,
  tries smallint not null default 0 check (tries between 0 and 5),
  -- The request that asked for it, so that repeating the request sends nothing twice.
  request_key text not null unique,
  request_fingerprint text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  -- When it was used, or replaced by a newer one.
  ended_at timestamptz,
  check ((purpose = 'registration') = (registration_id is not null)),
  check ((purpose = 'registration') = (user_id is null))
);
create index on identity.codes (registration_id, created_at);
create index on identity.codes (user_id, purpose, created_at);
create index on identity.codes (expires_at);

grant select, insert, update, delete on all tables in schema identity to dse_auth;
