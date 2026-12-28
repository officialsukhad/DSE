-- Staff access, invitations and audit records.
-- No login of the server can write these tables, apart from audit records of a person's own changes.
-- Staff access changes only through the functions below. Each one checks the Super admin and writes its audit record.

create function app.staff_workspaces() returns text[]
  language sql immutable
  return array['tutor', 'admin', 'finance', 'marketing', 'support', 'content', 'teachingAssistant'];

-- Everyone who has, or had, staff access. The access itself is in app.workspace_access.
create table app.staff_members (
  person_id uuid primary key references identity.users on delete cascade,
  -- Goes up with every change, so that nobody saves over a change they have not seen.
  version integer not null default 1 check (version > 0),
  -- When they last went from no staff access to some.
  added_at timestamptz(3) not null default now()
);
alter table app.staff_members enable row level security;
-- Access that an administrator added by hand, before there was another way.
insert into app.staff_members (person_id)
  select distinct person_id from app.workspace_access where workspace = any (app.staff_workspaces());

-- An invitation is not an account. It becomes one when the person sets their first password.
create table app.staff_invitations (
  id uuid primary key default gen_random_uuid(),
  email text not null check (email = lower(email)),
  workspaces text[] not null check (cardinality(workspaces) > 0 and workspaces <@ app.staff_workspaces()),
  created_at timestamptz(3) not null default now(),
  expires_at timestamptz(3) not null default now() + interval '7 days',
  ended_at timestamptz(3),
  ending text check (ending in ('used', 'withdrawn', 'replaced', 'expired', 'hasAccount', 'notSent')),
  check ((ended_at is null) = (ending is null))
);
create unique index on app.staff_invitations (email) where ended_at is null;
alter table app.staff_invitations enable row level security;

-- What an invitation request answered, so that repeating it does nothing twice. Kept for a day.
create table app.staff_requests (
  key text primary key,
  person_id uuid not null references identity.users on delete cascade,
  fingerprint text not null,
  outcome text not null check (outcome in ('invited', 'granted')),
  invitation_id uuid references app.staff_invitations on delete cascade,
  created_at timestamptz not null default now()
);
create index on app.staff_requests (created_at);
alter table app.staff_requests enable row level security;
create policy own_rows on app.staff_requests for select to dse_request
  using (person_id = (select app.current_person()));
grant select on app.staff_requests to dse_request;

-- Who changed what. It holds no names, phones, emails or codes. The people are not foreign keys, so a record
-- outlives the account it is about.
create table app.audit_events (
  id bigint generated always as identity primary key,
  recorded_at timestamptz not null default now(),
  -- Null for a command run on the server.
  actor_id uuid,
  action text not null check (action ~ '^(staff|account)\.[a-zA-Z]+$'),
  -- Whose account it is about. Null for an invitation, which has no account yet.
  subject_id uuid,
  invitation_id uuid,
  workspaces_before text[],
  workspaces_after text[],
  reason text check (char_length(reason) between 1 and 500),
  -- The same as in the server's log.
  request_id text
);
create index on app.audit_events (subject_id, recorded_at);
create index on app.audit_events (actor_id, recorded_at);
alter table app.audit_events enable row level security;

-- The server adds records of a person's own changes, in the same transaction as the change.
-- No login of the server can read, change or remove one.
grant insert (actor_id, action, subject_id, request_id) on app.audit_events to dse_request, dse_auth;
create policy own_changes on app.audit_events for insert to dse_request
  with check (
    actor_id = (select app.current_person())
    and subject_id = actor_id
    and action in ('account.nameChanged', 'account.parentContactSaved', 'account.parentContactRemoved')
  );
create policy own_changes_at_sign_in on app.audit_events for insert to dse_auth
  with check (
    subject_id = actor_id
    and action in (
      'account.phoneChanged', 'account.emailChanged', 'account.passwordChanged', 'account.recovered', 'account.secondStepSet'
    )
  );

-- The functions run as the owner of the tables, so each has a fixed search path and checks its caller.
-- The internal ones are granted to nobody.

-- Invitations, registrations and email changes for one address take turns.
create function app.lock_email(p_email text) returns void
  language sql security definer set search_path = ''
  begin atomic
    select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('staffEmail:' || p_email, 0));
  end;

-- Staff changes take turns, so that two Super admins cannot remove each other at the same moment.
create function app.lock_staff() returns void
  language sql security definer set search_path = ''
  begin atomic
    select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('staff', 0));
  end;

create function app.require_super_admin() returns void
  language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (
    select from app.workspace_access where person_id = app.current_person() and workspace = 'admin'
  ) then
    raise exception 'needs a Super admin' using errcode = 'DS403';
  end if;
end $$;

create function app.staff_access_of(p_person uuid) returns text[]
  language sql stable security definer set search_path = ''
  begin atomic
    select coalesce(array_agg(workspace order by workspace), '{}')
    from app.workspace_access
    where person_id = p_person and workspace = any (app.staff_workspaces());
  end;

-- Gives exactly these staff workspaces, and never touches the Student one.
create function app.save_staff_access(
  p_actor uuid, p_action text, p_person uuid, p_workspaces text[], p_reason text, p_request_id text,
  p_invitation uuid default null
) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_before text[] := app.staff_access_of(p_person);
begin
  if not p_workspaces <@ app.staff_workspaces() then
    raise exception 'not a staff workspace' using errcode = '23514';
  end if;
  delete from app.workspace_access
    where person_id = p_person and workspace = any (v_before) and workspace <> all (p_workspaces);
  insert into app.workspace_access (person_id, workspace)
    select p_person, unnest(p_workspaces) on conflict do nothing;
  insert into app.staff_members as members (person_id) values (p_person)
    on conflict (person_id) do update set
      version = members.version + 1,
      added_at = case when cardinality(v_before) = 0 then now() else members.added_at end;
  insert into app.audit_events
      (actor_id, action, subject_id, invitation_id, workspaces_before, workspaces_after, reason, request_id)
    values (p_actor, p_action, p_person, p_invitation, v_before, app.staff_access_of(p_person), p_reason, p_request_id);
  -- Their next sign-in asks for the second step. A session from before it could not make sensitive changes.
  if cardinality(v_before) = 0 then
    delete from identity.sessions where user_id = p_person;
  end if;
end $$;

-- Replaces an open invitation to the same email. The caller holds the lock on that email.
create function app.save_invitation(
  p_actor uuid, p_email text, p_workspaces text[], p_reason text, p_request_id text
) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  -- Someone may have begun to register with this email. Their password must not open the staff account.
  -- One that is being confirmed right now is locked. It becomes a Student account, and ends the invitation.
  delete from identity.registrations where id in (
    select id from identity.registrations where email = p_email for update skip locked
  );
  update app.staff_invitations
    set ended_at = now(), ending = case when expires_at > now() then 'replaced' else 'expired' end
    where email = p_email and ended_at is null;
  insert into app.staff_invitations (email, workspaces) values (p_email, p_workspaces) returning id into v_id;
  insert into app.audit_events (actor_id, action, invitation_id, workspaces_after, reason, request_id)
    values (p_actor, 'staff.invited', v_id, p_workspaces, p_reason, p_request_id);
  return v_id;
end $$;

-- For the Super admin's page.

create view app.staff_list as
  select 'member' as kind, members.person_id as id, users.email, profiles.first_name, profiles.last_name,
    profiles.name_order, app.staff_access_of(members.person_id) as workspaces, members.version,
    members.added_at, null::timestamptz(3) as expires_at
  from app.staff_members members
  join identity.users users on users.id = members.person_id
  left join app.profiles profiles on profiles.person_id = members.person_id
  union all
  select 'invitation', id, email, null, null, null, workspaces, null, created_at, expires_at
  from app.staff_invitations
  where ended_at is null and expires_at > now();

-- Newest first, after the last one of the page before.
create function app.list_staff(p_before timestamptz, p_before_id uuid, p_limit integer) returns setof app.staff_list
  language plpgsql stable security definer set search_path = ''
as $$
begin
  perform app.require_super_admin();
  return query
    select * from app.staff_list list
    where cardinality(list.workspaces) > 0
      and (p_before is null or (list.added_at, list.id) < (p_before, p_before_id))
    order by list.added_at desc, list.id desc
    limit p_limit;
end $$;

create function app.read_staff_member(p_person uuid) returns setof app.staff_list
  language plpgsql stable security definer set search_path = ''
as $$
begin
  perform app.require_super_admin();
  return query select * from app.staff_list list where list.kind = 'member' and list.id = p_person;
end $$;

-- `notified` is the person or the invitation to send an email about. Null when nothing changed.
create function app.invite_staff(
  p_email text, p_workspaces text[], p_reason text, p_confirmed boolean,
  p_key text, p_fingerprint text, p_request_id text,
  out outcome text, out notified uuid, out first_name text, out last_name text, out name_order text
)
  language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := app.current_person();
  v_request app.staff_requests;
  v_person uuid;
  v_before text[];
  v_invitation uuid;
begin
  perform app.lock_staff();
  perform app.require_super_admin();
  select * into v_request from app.staff_requests where key = p_key;
  if found then
    outcome := case when v_request.fingerprint = p_fingerprint then v_request.outcome else 'conflict' end;
    return;
  end if;

  perform app.lock_email(p_email);
  select id into v_person from identity.users where email = p_email and email_verified;
  if v_person = v_actor then
    outcome := 'own';
    return;
  end if;
  if v_person is not null and not p_confirmed then
    outcome := 'needsConfirmation';
    select profiles.first_name, profiles.last_name, profiles.name_order
      into invite_staff.first_name, invite_staff.last_name, invite_staff.name_order
      from app.profiles profiles where person_id = v_person;
    return;
  end if;

  if v_person is not null then
    outcome := 'granted';
    v_before := app.staff_access_of(v_person);
    if not p_workspaces <@ v_before then
      perform app.save_staff_access(v_actor, 'staff.granted', v_person, v_before || p_workspaces, p_reason, p_request_id);
      notified := v_person;
    end if;
  else
    outcome := 'invited';
    v_invitation := app.save_invitation(v_actor, p_email, p_workspaces, p_reason, p_request_id);
    notified := v_invitation;
  end if;
  delete from app.staff_requests where created_at < now() - interval '1 day';
  insert into app.staff_requests (key, person_id, fingerprint, outcome, invitation_id)
    values (p_key, v_actor, p_fingerprint, outcome, v_invitation);
end $$;

-- The email could not be sent, so the person will never hear of it. The same request can then be tried again.
create function app.end_unsent_invitation(p_id uuid, p_request_id text) returns void
  language plpgsql security definer set search_path = ''
as $$
begin
  perform app.lock_staff();
  perform app.require_super_admin();
  delete from app.staff_requests where invitation_id = p_id;
  update app.staff_invitations set ended_at = now(), ending = 'notSent' where id = p_id and ended_at is null;
  if found then
    insert into app.audit_events (actor_id, action, invitation_id, request_id)
      values (app.current_person(), 'staff.invitationNotSent', p_id, p_request_id);
  end if;
end $$;

create function app.withdraw_staff_invitation(p_id uuid, p_request_id text) returns text
  language plpgsql security definer set search_path = ''
as $$
declare
  v_invitation app.staff_invitations;
begin
  perform app.lock_staff();
  perform app.require_super_admin();
  select * into v_invitation from app.staff_invitations where id = p_id for update;
  if not found then return 'missing'; end if;
  if v_invitation.ending = 'used' then return 'used'; end if;
  if v_invitation.ended_at is null and v_invitation.expires_at > now() then
    update app.staff_invitations set ended_at = now(), ending = 'withdrawn' where id = p_id;
    insert into app.audit_events (actor_id, action, invitation_id, workspaces_before, request_id)
      values (app.current_person(), 'staff.invitationWithdrawn', p_id, v_invitation.workspaces, p_request_id);
  end if;
  return 'withdrawn';
end $$;

create function app.change_staff_access(
  p_person uuid, p_workspaces text[], p_version integer, p_reason text, p_request_id text
) returns text
  language plpgsql security definer set search_path = ''
as $$
declare
  v_version integer;
  v_before text[] := '{}';
begin
  perform app.lock_staff();
  perform app.require_super_admin();
  -- This also keeps the last Super admin: whoever makes a change still is one afterwards.
  if p_person = app.current_person() then return 'own'; end if;
  select version into v_version from app.staff_members where person_id = p_person;
  if not found then return 'missing'; end if;
  v_before := app.staff_access_of(p_person);
  -- The first reply may have been lost.
  if v_before <@ p_workspaces and p_workspaces <@ v_before then return 'unchanged'; end if;
  if v_version <> p_version then return 'conflict'; end if;
  -- Someone with no staff access gets it back only through the form that asks for confirmation.
  if cardinality(v_before) = 0 then return 'missing'; end if;
  perform app.save_staff_access(app.current_person(), 'staff.changed', p_person, p_workspaces, p_reason, p_request_id);
  return 'changed';
end $$;

grant execute on function app.list_staff, app.read_staff_member, app.invite_staff, app.end_unsent_invitation,
  app.withdraw_staff_invitation, app.change_staff_access to dse_request;

-- For signing in.

create function app.has_staff_invitation(p_email text) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select exists (
      select from app.staff_invitations where email = p_email and ended_at is null and expires_at > now()
    );
  end;

-- Makes the account of an invited person, once a code sent to that email was right. Null without an open invitation.
create function app.use_staff_invitation(p_email text, p_request_id text) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_invitation app.staff_invitations;
  v_person uuid;
begin
  perform app.lock_email(p_email);
  update app.staff_invitations set ended_at = now(), ending = 'used'
    where email = p_email and ended_at is null and expires_at > now()
    returning * into v_invitation;
  if not found then return null; end if;
  insert into identity.users (email, email_verified) values (p_email, true)
    on conflict (email) do update set email_verified = true
    returning id into v_person;
  perform app.save_staff_access(
    v_person, 'staff.joined', v_person, v_invitation.workspaces, null, p_request_id, v_invitation.id
  );
  return v_person;
end $$;

grant execute on function app.has_staff_invitation, app.use_staff_invitation to dse_auth;

-- An invitation is only for an email with no verified account. Registering, or changing an email to it, ends it.
create function app.end_invitation_of_account() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  if new.email_verified then
    perform app.lock_email(new.email);
    update app.staff_invitations set ended_at = now(), ending = 'hasAccount'
      where email = new.email and ended_at is null;
  end if;
  return new;
end $$;
-- Before the row is written, so that whoever waits for the lock does not already hold the email.
create trigger end_invitation before insert or update of email, email_verified on identity.users
  for each row execute function app.end_invitation_of_account();

-- For the commands in scripts/staff.ts. Only the owner of the tables can run them.

create function app.create_first_super_admin(p_email text) returns text
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid;
  v_reason constant text := 'The first Super admin, from the server command';
begin
  perform app.lock_staff();
  if exists (select from app.workspace_access where workspace = 'admin') then return 'exists'; end if;
  -- The command may have been run before with a mistyped email.
  update app.staff_invitations set ended_at = now(), ending = 'replaced'
    where ended_at is null and 'admin' = any (workspaces);
  perform app.lock_email(p_email);
  select id into v_person from identity.users where email = p_email and email_verified;
  if v_person is null then
    perform app.save_invitation(null, p_email, '{admin}', v_reason, null);
    return 'invited';
  end if;
  perform app.save_staff_access(null, 'staff.granted', v_person, app.staff_access_of(v_person) || '{admin}', v_reason, null);
  return 'granted';
end $$;

create function app.reset_second_step(p_email text, p_reason text) returns boolean
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid;
begin
  delete from identity.second_steps steps using identity.users users
    where users.id = steps.user_id and users.email = p_email
    returning users.id into v_person;
  if not found then return false; end if;
  delete from identity.sessions where user_id = v_person;
  insert into app.audit_events (action, subject_id, reason) values ('staff.secondStepReset', v_person, p_reason);
  return true;
end $$;
