-- What a person may read or change about themselves. Every table here has row security.
grant usage on schema app to dse_auth;

-- The signed-in person, set inside each transaction. Null when nobody is, and then no row matches.
create function app.current_person() returns uuid
  language sql stable
  return nullif(current_setting('app.person_id', true), '')::uuid;
grant execute on function app.current_person() to dse_request;

create table app.profiles (
  person_id uuid primary key references identity.users on delete cascade,
  first_name text not null check (first_name <> '' and char_length(first_name) <= 100),
  -- Null for someone with one name.
  last_name text check (last_name <> '' and char_length(last_name) <= 100),
  name_order text not null check (name_order in ('firstNameFirst', 'lastNameFirst')),
  updated_at timestamptz not null default now()
);
alter table app.profiles enable row level security;
create policy own_row on app.profiles to dse_request
  using (person_id = (select app.current_person()))
  with check (person_id = (select app.current_person()));
grant select, insert, update on app.profiles to dse_request;

-- Families may share a phone, so numbers are not unique.
create table app.phones (
  person_id uuid primary key references identity.users on delete cascade,
  verified_number text check (verified_number ~ '^\+[1-9][0-9]{6,14}$'),
  verified_at timestamptz,
  -- A new number, until its code is entered. The verified one stays until then.
  pending_number text check (pending_number ~ '^\+[1-9][0-9]{6,14}$'),
  updated_at timestamptz not null default now(),
  check ((verified_number is null) = (verified_at is null)),
  check (verified_number is not null or pending_number is not null)
);
alter table app.phones enable row level security;
create policy own_row on app.phones to dse_request
  using (person_id = (select app.current_person()))
  with check (person_id = (select app.current_person()));
grant select, insert (person_id, pending_number), update (pending_number, updated_at) on app.phones to dse_request;
-- Only the code check marks a number as verified, and only `dse_auth` can read codes.
create policy verify_by_code on app.phones to dse_auth using (true) with check (true);
grant select, insert, update on app.phones to dse_auth;

-- Every choice is a new row, so the history stays.
create table app.consents (
  id bigint generated always as identity primary key,
  person_id uuid not null references identity.users on delete cascade,
  kind text not null check (kind in ('terms', 'privacy', 'marketing')),
  -- Which text was accepted. Marketing has none.
  version text check (version <> ''),
  given boolean not null,
  recorded_at timestamptz not null default now(),
  check ((kind = 'marketing') = (version is null)),
  check (given or kind = 'marketing')
);
create index on app.consents (person_id, kind, recorded_at desc);
alter table app.consents enable row level security;
create policy own_rows on app.consents to dse_request
  using (person_id = (select app.current_person()))
  with check (person_id = (select app.current_person()));
grant select, insert (person_id, kind, version, given) on app.consents to dse_request;

-- Which workspaces a person can open. S02.5 adds staff workspaces, and only through its own rules.
create table app.workspace_access (
  person_id uuid not null references identity.users on delete cascade,
  workspace text not null check (workspace = 'student'),
  granted_at timestamptz not null default now(),
  primary key (person_id, workspace)
);
alter table app.workspace_access enable row level security;
create policy own_rows on app.workspace_access for select to dse_request
  using (person_id = (select app.current_person()));
grant select on app.workspace_access to dse_request;

-- A new account's first rows, saved together with the account.
create policy new_account on app.profiles for insert to dse_auth with check (true);
create policy new_account on app.consents for insert to dse_auth with check (true);
create policy new_account on app.workspace_access for insert to dse_auth with check (true);
grant insert on app.profiles, app.consents, app.workspace_access to dse_auth;
