-- Questions from a CSV file. Checking saves none of them. `commit` then saves all that were checked, or none.

create table app.question_imports (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references identity.users on delete restrict,
  file_id uuid not null references app.files,
  file_name text not null,
  version integer not null default 1 check (version > 0),
  state text not null default 'checking' check (state in ('checking', 'checked', 'committed', 'reversed', 'unreadable')),
  -- `{"valid", "duplicate", "warning", "rejected"}`
  counts jsonb not null default '{"valid": 0, "duplicate": 0, "warning": 0, "rejected": 0}',
  problems jsonb not null default '[]',
  -- What `commit` saves: `[{"id", "externalIds", "isReady", "content"}]`.
  questions jsonb,
  hash text check (hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz(3) not null default clock_timestamp(),
  check ((state in ('checking', 'unreadable')) = (hash is null)),
  check ((state = 'checked') = (questions is not null))
);
create index on app.question_imports (owner_id, created_at desc, id desc);
create index on app.question_imports (file_id);
alter table app.question_imports enable row level security;
create trigger fixed after update on app.question_imports for each row execute function
  app.keep_unchanged('version', 'state', 'counts', 'problems', 'questions', 'hash');

-- Which question a tutor's `external_id` became. A question in two languages has two.
create table app.imported_questions (
  owner_id uuid not null references identity.users on delete restrict,
  external_id text not null check (char_length(external_id) between 1 and 200),
  import_id uuid not null references app.question_imports,
  question_id uuid not null references app.bank_questions,
  -- As the import saved it. Another version means that someone changed it since.
  version integer not null,
  primary key (owner_id, external_id)
);
create index on app.imported_questions (import_id);
create index on app.imported_questions (question_id);
alter table app.imported_questions enable row level security;
create trigger fixed after update on app.imported_questions for each row execute function app.keep_unchanged();

-- Starts with a ready file of the current person.
create function app.start_import(p_file uuid) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not app.holds('tutor') then raise exception 'needs a tutor' using errcode = 'DS403'; end if;
  insert into app.question_imports (owner_id, file_id, file_name)
    select app.current_person(), id, name from app.files where id = p_file and sender_id = app.current_person() returning id into v_id;
  if v_id is null or app.use_files('import', v_id, 1, jsonb_build_array(jsonb_build_object('id', p_file, 'purpose', 'questionImport'))) <> '{}' then
    raise exception 'no such file' using errcode = 'DS404';
  end if;
  return v_id;
end $$;

-- Which of these the current tutor has already.
create function app.known_external_ids(p_ids text[]) returns setof text
  language sql stable security definer set search_path = ''
  begin atomic
    select external_id from app.imported_questions where owner_id = app.current_person() and external_id = any (p_ids);
  end;

create function app.known_subjects() returns setof text
  language sql stable security definer set search_path = ''
  begin atomic
    select key from app.subjects;
  end;

-- Keeps the result of a check, once. Without a hash, the file could not be read.
create function app.end_import_check(p_id uuid, p_counts jsonb, p_problems jsonb, p_questions jsonb, p_hash text) returns void
  language sql security definer set search_path = ''
  begin atomic
    update app.question_imports
      set state = case when p_hash is null then 'unreadable' else 'checked' end, counts = coalesce(p_counts, counts), problems = coalesce(p_problems, problems),
        questions = p_questions, hash = p_hash, version = version + 1
      where id = p_id and owner_id = app.current_person() and state = 'checking' and app.holds('tutor');
  end;

create function app.lock_import(p_id uuid, p_version integer) returns app.question_imports
  language plpgsql security definer set search_path = ''
as $$
declare
  v_import app.question_imports;
begin
  -- One at a time for each tutor, so that two files with the same questions cannot both save them.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('imports:' || app.current_person(), 0));
  select * into v_import from app.question_imports where id = p_id and owner_id = app.current_person() for update;
  if not found or not app.holds('tutor') then raise exception 'no such import' using errcode = 'DS404'; end if;
  if v_import.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  return v_import;
end $$;

-- The questions of a checked import, one row for each. For functions only.
create function app.questions_in(p_questions jsonb) returns table (id uuid, external_ids text[], is_ready boolean, content jsonb)
  language sql immutable
  begin atomic
    select (value ->> 'id')::uuid, array(select jsonb_array_elements_text(value -> 'externalIds')), (value ->> 'isReady')::boolean, value -> 'content'
    from jsonb_array_elements(p_questions);
  end;

create function app.commit_import(p_id uuid, p_version integer, p_hash text, p_request_id text) returns void
  language plpgsql security definer set search_path = '' set jit = off
as $$
declare
  v_import app.question_imports := app.lock_import(p_id, p_version);
begin
  if v_import.state <> 'checked' or v_import.hash <> p_hash then raise exception 'not what was checked' using errcode = 'DS409'; end if;
  if (v_import.counts ->> 'rejected')::integer > 0 or v_import.questions = '[]' then
    raise exception 'has rejected rows, or nothing to save' using errcode = 'DS403';
  end if;
  if exists (select from app.questions_in(v_import.questions) questions cross join lateral unnest(questions.external_ids) external (id)
      join app.imported_questions known on known.owner_id = v_import.owner_id and known.external_id = external.id)
    or exists (select from app.questions_in(v_import.questions) questions where not exists (select from app.subjects where key = questions.content ->> 'subject')) then
    raise exception 'something changed since the check' using errcode = 'DS409';
  end if;
  if exists (select from app.questions_in(v_import.questions) questions where questions.is_ready and app.question_problems(questions.content) <> '[]') then
    raise exception 'a question is not complete' using errcode = 'DS403';
  end if;
  insert into app.bank_questions (id, owner_id, content, search_text)
    select id, v_import.owner_id, content, app.search_text_of(content) from app.questions_in(v_import.questions);
  insert into app.question_parts (id, question_id)
    select (part.value ->> 'id')::uuid, questions.id
    from app.questions_in(v_import.questions) questions cross join lateral jsonb_array_elements(questions.content -> 'parts') part;
  insert into app.question_versions (question_id, number, content) select id, 1, content from app.questions_in(v_import.questions) where is_ready;
  update app.bank_questions set latest = 1, version = 2 where id in (select id from app.questions_in(v_import.questions) where is_ready);
  insert into app.imported_questions (owner_id, external_id, import_id, question_id, version)
    select v_import.owner_id, external.id, p_id, questions.id, case when questions.is_ready then 2 else 1 end
    from app.questions_in(v_import.questions) questions cross join lateral unnest(questions.external_ids) external (id);
  update app.question_imports set state = 'committed', questions = null, version = version + 1 where id = p_id;
  perform app.record_publishing('question', p_id, null, 'import', jsonb_array_length(v_import.questions), null, p_request_id);
end $$;

-- The questions of an import that nobody used or changed since.
create function app.unused_imported(p_import uuid) returns table (question_id uuid)
  language sql stable security definer set search_path = ''
  begin atomic
    select distinct imported.question_id from app.imported_questions imported
    join app.bank_questions questions on questions.id = imported.question_id
    where imported.import_id = p_import and questions.version = imported.version and not questions.archived
      and not exists (select from app.attempt_questions used where used.question_id = questions.id)
      and not exists (select from app.test_questions named where named.question_id = questions.id);
  end;

-- Archives them, and frees their `external_id`.
create function app.reverse_import(p_id uuid, p_version integer, p_request_id text) returns void
  language plpgsql security definer set search_path = '' set jit = off
as $$
declare
  v_import app.question_imports := app.lock_import(p_id, p_version);
  v_questions uuid[];
begin
  if v_import.state <> 'committed' then raise exception 'not saved' using errcode = 'DS409'; end if;
  -- An edit that is going on ends first, and then counts.
  perform from app.bank_questions where id in (select question_id from app.imported_questions where import_id = p_id) order by id for update;
  select array_agg(question_id) into v_questions from app.unused_imported(p_id);
  if v_questions is null then raise exception 'all were used or changed' using errcode = 'DS403'; end if;
  update app.bank_questions set archived = true, version = version + 1, updated_at = clock_timestamp() where id = any (v_questions);
  delete from app.imported_questions where question_id = any (v_questions);
  update app.question_imports set state = 'reversed', version = version + 1 where id = p_id;
  perform app.record_publishing('question', p_id, null, 'reverseImport', cardinality(v_questions), null, p_request_id);
end $$;

create view app.my_question_imports with (security_barrier) as
  select imports.id, imports.version, imports.file_id, imports.file_name, imports.state, imports.created_at, imports.counts, imports.problems, imports.hash,
    imports.state = 'checked' and imports.counts ->> 'rejected' = '0' and imports.questions <> '[]' and not exists (
      select from jsonb_array_elements(imports.questions) question
      cross join lateral jsonb_array_elements_text(question.value -> 'externalIds') external (id)
      join app.imported_questions known on known.owner_id = imports.owner_id and known.external_id = external.id
    ) as can_commit,
    imports.state = 'committed' and exists (select from app.unused_imported(imports.id)) as can_reverse
  from app.question_imports imports
  where imports.owner_id = (select app.current_person()) and (select app.holds('tutor'));

grant execute on function app.start_import, app.known_external_ids, app.known_subjects, app.end_import_check, app.commit_import, app.reverse_import, app.unused_imported to dse_request;
grant select on app.my_question_imports to dse_request;
