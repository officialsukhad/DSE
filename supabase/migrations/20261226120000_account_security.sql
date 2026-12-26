-- Recovery, sensitive changes, devices, the staff second step and attempt limits.

alter table identity.sessions
  -- Written at most once a minute. A staff session ends an hour after it.
  add column last_used_at timestamptz(3) not null default now(),
  -- When the authenticator or backup code was last accepted in this session. Staff access needs it.
  add column second_step_confirmed_at timestamptz;

alter table identity.codes
  drop constraint codes_purpose_check,
  drop constraint codes_check,
  drop constraint codes_check1,
  add constraint codes_purpose_check
    check (purpose in ('registration', 'email', 'phone', 'secondStep', 'newEmail', 'recovery')),
  add constraint codes_registration_check check ((purpose = 'registration') = (registration_id is not null)),
  -- A recovery code belongs to an email, whether or not it has an account, so that both look the same.
  add constraint codes_user_check check ((purpose in ('registration', 'recovery')) = (user_id is null));
create index on identity.codes (destination, created_at) where purpose = 'recovery';

create table identity.second_steps (
  user_id uuid primary key references identity.users on delete cascade,
  -- Encrypted with a server secret that is not in the database.
  encrypted_key text,
  confirmed_at timestamptz,
  -- The time slot of the last accepted code. No code from it, or from before it, works again.
  last_time_slot bigint not null default 0,
  -- A new key, until a code from it is entered. The old one works until then.
  pending_key text,
  pending_expires_at timestamptz,
  check ((encrypted_key is null) = (confirmed_at is null)),
  check ((pending_key is null) = (pending_expires_at is null))
);

create table identity.backup_codes (
  user_id uuid not null references identity.second_steps on delete cascade,
  code_hash text not null,
  used_at timestamptz,
  primary key (user_id, code_hash)
);

-- How often something was tried. The key is hashed with a server secret, so it shows no email, phone or address.
create table identity.attempts (
  key text primary key check (key ~ '^[0-9a-f]{64}$'),
  hits integer not null check (hits >= 0),
  window_ends_at timestamptz not null
);
create index on identity.attempts (window_ends_at);

grant select, insert, update, delete on identity.second_steps, identity.backup_codes, identity.attempts to dse_auth;

-- One parent's name and phone, saved by the student. It gives the parent no account and no access.
create table app.parent_contacts (
  person_id uuid primary key references identity.users on delete cascade,
  name text not null check (name <> '' and char_length(name) <= 100),
  phone text not null check (phone ~ '^\+[1-9][0-9]{6,14}$'),
  -- Support cannot rely on a contact until 7 days after this.
  changed_at timestamptz not null default now()
);
alter table app.parent_contacts enable row level security;
create policy own_row_of_a_student on app.parent_contacts to dse_request
  using (person_id = (select app.current_person()))
  with check (
    person_id = (select app.current_person())
    and exists (
      select from app.workspace_access access
      where access.person_id = parent_contacts.person_id and access.workspace = 'student'
    )
  );
grant select, insert (person_id, name, phone), update (name, phone, changed_at), delete on app.parent_contacts to dse_request;

-- The staff second step has to know the staff workspaces. No login can add one: S02.5 builds the only way to.
alter table app.workspace_access
  drop constraint workspace_access_workspace_check,
  add constraint workspace_access_workspace_check check (
    workspace in (
      'student', 'tutor', 'admin', 'finance', 'marketing', 'support', 'content', 'teachingAssistant'
    )
  );
drop policy new_account on app.workspace_access;
create policy new_account on app.workspace_access for insert to dse_auth with check (workspace = 'student');
