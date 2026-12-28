-- Files that people send: documents, pictures, imports and student work. The bytes are in private storage, never here.
-- A file is `waiting` until its bytes were sent, `checking` while the server looks at them, and then `ready` or `refused`
-- for ever. Only a ready file can be used, by the person who sent it. One that nothing uses is removed after some days.

create table app.files (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid references identity.users on delete set null,
  purpose text not null check (purpose in ('document', 'questionPicture', 'taskFile', 'questionImport', 'studentWork', 'doubtPicture')),
  -- Shown to people, and never used as a place in storage.
  name text not null check (name <> '' and char_length(name) <= 200),
  type text not null check (type in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'text/csv')),
  bytes integer not null check (bytes between 1 and 25 * 1024 * 1024),
  state text not null default 'waiting' check (state in ('waiting', 'checking', 'ready', 'refused')),
  refused_because text check (refused_because in ('wrongType', 'tooLarge', 'unsafe', 'unreadable')),
  -- Where the checked copy is. Each check makes a new one, so nobody can change a file after it was checked.
  place uuid unique,
  checking_since timestamptz(3),
  created_at timestamptz(3) not null default clock_timestamp(),
  -- Null while something uses it.
  unused_since timestamptz(3) default clock_timestamp(),
  -- A job is removing it. It can no longer be used or read.
  removing_at timestamptz(3),
  check ((state = 'refused') = (refused_because is not null)),
  check ((state = 'checking') = (checking_since is not null)),
  check (state not in ('checking', 'ready') or place is not null),
  check (state = 'ready' or unused_since is not null),
  check (unused_since is not null or removing_at is null)
);
create index on app.files (sender_id);
create index on app.files (unused_since) where unused_since is not null;
alter table app.files enable row level security;
create trigger fixed after update on app.files for each row execute function
  app.keep_unchanged('sender_id', 'state', 'refused_because', 'place', 'checking_since', 'unused_since', 'removing_at');

create function app.check_file_step() returns trigger
  language plpgsql set search_path = ''
as $$
begin
  if old.state in ('ready', 'refused') and (new.state, new.refused_because, new.place) is distinct from (old.state, old.refused_because, old.place) then
    raise exception 'a checked file does not change' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger step before update on app.files for each row execute function app.check_file_step();

-- What uses a file. The number is that of the finished version, or 0 for a draft.
create table app.file_uses (
  file_id uuid not null references app.files,
  kind text not null check (kind in ('document', 'question', 'task', 'import', 'attempt', 'work', 'doubt')),
  owner_id uuid not null,
  number integer not null check (number >= 0),
  -- In an explanation, a marking scheme or an example answer, so a student sees it only after submitting.
  is_answer boolean not null default false,
  primary key (file_id, owner_id, number, is_answer)
);
create index on app.file_uses (owner_id, number);
alter table app.file_uses enable row level security;

create function app.count_file_use() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    update app.files set unused_since = null where id = new.file_id and unused_since is not null;
  else
    -- Locked first, so that two uses that end at once cannot each see the other.
    perform from app.files where id = old.file_id for update;
    update app.files set unused_since = clock_timestamp()
      where id = old.file_id and unused_since is null and not exists (select from app.file_uses where file_id = old.file_id);
  end if;
  return null;
end $$;
create trigger counted after insert or delete on app.file_uses for each row execute function app.count_file_use();
create trigger fixed after update on app.file_uses for each row execute function app.keep_unchanged();

-- Makes these the files of one draft or version: `[{"id", "purpose", "isAnswer"}]`. Returns those that this person may
-- not use. The caller then refuses the whole change. One that the same item already uses stays allowed.
create function app.use_files(p_kind text, p_owner uuid, p_number integer, p_files jsonb) returns uuid[]
  language plpgsql security definer set search_path = ''
as $$
declare
  v_refused uuid[];
begin
  -- In one order, so that two saves cannot wait for each other. The job that removes files then finds them in use.
  perform from app.files where id in (select (value ->> 'id')::uuid from jsonb_array_elements(p_files)) order by id for update;
  select array_agg(distinct (asked.value ->> 'id')::uuid) into v_refused
    from jsonb_array_elements(p_files) asked
    left join app.files on files.id = (asked.value ->> 'id')::uuid
    where files.id is null or files.state <> 'ready' or files.removing_at is not null or files.purpose <> asked.value ->> 'purpose'
      or (files.sender_id is distinct from app.current_person()
        and not exists (select from app.file_uses where file_id = files.id and owner_id = p_owner));
  if v_refused is not null then return v_refused; end if;
  insert into app.file_uses (file_id, kind, owner_id, number, is_answer)
    select distinct (value ->> 'id')::uuid, p_kind, p_owner, p_number, coalesce((value ->> 'isAnswer')::boolean, false)
    from jsonb_array_elements(p_files)
    on conflict do nothing;
  delete from app.file_uses uses where owner_id = p_owner and number = p_number and not exists (
    select from jsonb_array_elements(p_files)
    where (value ->> 'id')::uuid = uses.file_id and coalesce((value ->> 'isAnswer')::boolean, false) = uses.is_answer
  );
  return '{}';
end $$;

-- ---- Sending a file ----

-- `p_staff_help` is the server's setting: without it, nobody asks a question with a picture.
create function app.start_file(p_purpose text, p_name text, p_type text, p_bytes integer, p_staff_help boolean) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not app.holds(case when p_purpose in ('studentWork', 'doubtPicture') then 'student' else 'tutor' end) then
    raise exception 'not allowed' using errcode = 'DS403';
  end if;
  if p_purpose = 'doubtPicture' and not p_staff_help then raise exception 'off' using errcode = 'DS503'; end if;
  insert into app.files (sender_id, purpose, name, type, bytes) values (app.current_person(), p_purpose, p_name, p_type, p_bytes)
    returning id into v_id;
  return v_id;
end $$;

-- Takes a file for checking, with a new place for the copy that is checked. Null when someone is checking it now or it is
-- final. A check that was cut short is taken over after `p_lease`, and `oldPlace` is what it may have left.
create function app.take_file(p_file uuid, p_lease interval) returns jsonb
  language plpgsql security definer set search_path = ''
as $$
declare
  v_file app.files;
  v_place uuid := gen_random_uuid();
begin
  select * into v_file from app.files where id = p_file and sender_id = app.current_person() and removing_at is null for update;
  if not found then raise exception 'no such file' using errcode = 'DS404'; end if;
  if v_file.state in ('ready', 'refused') or v_file.checking_since > clock_timestamp() - p_lease then return null; end if;
  update app.files set state = 'checking', checking_since = clock_timestamp(), place = v_place where id = p_file;
  return jsonb_build_object('place', v_place, 'oldPlace', v_file.place, 'type', v_file.type, 'bytes', v_file.bytes);
end $$;

-- Ends the check that took this place: `ready`, `refused` with the reason, or `waiting` when the check could not be done.
-- False if another check has taken over.
create function app.end_file_check(p_file uuid, p_place uuid, p_state text, p_because text) returns boolean
  language plpgsql security definer set search_path = ''
as $$
begin
  if p_state not in ('ready', 'refused', 'waiting') then raise exception 'not an end' using errcode = '23514'; end if;
  update app.files set state = p_state, refused_because = p_because, checking_since = null, place = case when p_state = 'ready' then place end
    where id = p_file and place = p_place and state = 'checking' and sender_id = app.current_person();
  return found;
end $$;

-- ---- Reading a file ----

-- Whether this person may read a ready file now: `download`, `read` without keeping a copy, or null.
create function app.file_access(p_file uuid) returns text
  language sql stable security definer set search_path = ''
  begin atomic
    select 'download' from app.files where id = p_file and sender_id = app.current_person();
  end;

create function app.find_file(p_file uuid) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    select jsonb_build_object(
      'file', jsonb_build_object('id', id, 'purpose', purpose, 'name', name, 'type', type, 'bytes', bytes, 'state', state, 'refusedBecause', refused_because),
      -- Null until it is ready.
      'place', case when state = 'ready' then place end,
      'canDownload', app.file_access(id) = 'download'
    )
    from app.files
    where id = p_file and removing_at is null
      and (sender_id = app.current_person() or (state = 'ready' and app.file_access(id) is not null));
  end;

-- ---- Removing what nobody uses, as `dse_jobs` ----

-- Files that nothing has used for `p_age`. From now on they cannot be used or read. One whose removal was cut short comes again.
create function app.take_unused_files(p_age interval, p_most integer) returns table (id uuid, place uuid)
  language sql security definer set search_path = ''
  begin atomic
    update app.files set removing_at = clock_timestamp()
      where files.id in (
        select due.id from app.files due
        where due.unused_since < clock_timestamp() - p_age
          and (due.removing_at is null or due.removing_at < clock_timestamp() - interval '1 hour')
        order by due.unused_since limit p_most for update skip locked
      )
      returning files.id, files.place;
  end;

-- Its bytes are gone.
create function app.forget_file(p_file uuid) returns void
  language sql security definer set search_path = ''
  begin atomic
    delete from app.files where id = p_file and removing_at is not null;
  end;

grant execute on function app.start_file, app.take_file, app.end_file_check, app.find_file to dse_request;
grant execute on function app.take_unused_files, app.forget_file to dse_jobs;
