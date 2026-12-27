-- Tasks that a tutor writes, and what students write for them: one draft, and submitted versions that never change.
-- A marking scheme and an example answer leave the database only after the first submission.

-- ---- Tasks ----

-- Every text of a task. What is there in one language has to be there in the other, if the task has both.
create function app.pieces_of_task(p_content jsonb) returns table (path text, value jsonb, is_answer boolean)
  language sql immutable
  begin atomic
    select 'prompt', p_content -> 'prompt', false
    union all
    select 'guide', p_content -> 'guide', true
    union all
    select 'exampleAnswer', p_content -> 'exampleAnswer', true
    union all
    select 'criteria.' || criterion.place - 1 || '.description', criterion.value -> 'description', false
      from jsonb_array_elements(p_content -> 'criteria') with ordinality as criterion (value, place);
  end;

create function app.languages_of_task(p_content jsonb) returns text[]
  language sql immutable
  begin atomic
    select array(
      select language from (values ('en', 1), ('zh-HK', 2)) languages (language, place)
      where exists (select from app.pieces_of_task(p_content) pieces where app.has_words(pieces.value, language)) order by place
    );
  end;

-- The page's language if the task has it, and otherwise the other one.
create function app.language_for_task(p_content jsonb, p_locale text) returns text
  language sql immutable
  return case when p_locale = any (app.languages_of_task(p_content)) then p_locale else (app.languages_of_task(p_content))[1] end;

create function app.task_problems(p_content jsonb) returns jsonb
  language sql immutable set jit = off
  begin atomic
    select coalesce(jsonb_agg(app.field(pieces.path || '.' || language, 'REQUIRED') order by pieces.path, language), '[]')
    from app.pieces_of_task(p_content) pieces
    cross join unnest(case when app.languages_of_task(p_content) = '{}' then array['en'] else app.languages_of_task(p_content) end) language
    where not app.has_words(pieces.value, language)
      and (pieces.path = 'prompt' or app.has_words(pieces.value, case language when 'en' then 'zh-HK' else 'en' end));
  end;

create function app.files_of_task(p_content jsonb) returns jsonb
  language sql immutable
  begin atomic
    select coalesce(jsonb_agg(file), '[]') from (
      select jsonb_build_object('id', value, 'purpose', 'taskFile', 'isAnswer', false, 'path', 'fileIds.' || place - 1) as file
        from jsonb_array_elements(p_content -> 'fileIds') with ordinality as file (value, place)
      union all
      select jsonb_build_object('id', block.value -> 'fileId', 'purpose', 'questionPicture', 'isAnswer', pieces.is_answer,
          'path', pieces.path || '.' || language || '.' || block.place - 1 || '.fileId')
        from app.pieces_of_task(p_content) pieces
        cross join (values ('en'), ('zh-HK')) languages (language)
        cross join lateral jsonb_array_elements(case when app.has_words(pieces.value, language) then pieces.value -> language else '[]' end)
          with ordinality as block (value, place)
        where block.value ->> 'kind' = 'picture'
    ) files;
  end;

create or replace function app.files_of(p_kind text, p_content jsonb) returns jsonb
  language sql immutable
  return case
    when p_kind = 'document' and p_content ->> 'fileId' is not null
      then jsonb_build_array(jsonb_build_object('id', p_content -> 'fileId', 'purpose', 'document', 'path', 'fileId'))
    when p_kind = 'task' then app.files_of_task(p_content)
    else '[]'
  end;

-- As before, with the problems of a task.
create or replace function app.item_problems(p_kind text, p_item uuid, p_content jsonb) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    select coalesce(jsonb_agg(app.field(path, code) order by place), '[]') from (
      select 0 as place, 'fileId' as path, 'REQUIRED' as code where p_kind = 'document' and p_content ->> 'fileId' is null
      union all
      select 0, 'questions', 'REQUIRED' where p_kind = 'test' and p_content -> 'questions' = '[]'
      union all
      select named.place, 'questions.' || named.place - 1, 'INVALID_FORMAT'
        from jsonb_array_elements(case when p_kind = 'test' then p_content -> 'questions' else '[]' end) with ordinality as named (value, place)
        where not exists (
          select from app.question_versions versions join app.bank_questions questions on questions.id = versions.question_id
          where versions.question_id = (named.value ->> 'id')::uuid and versions.number = (named.value ->> 'number')::integer
            and (questions.owner_id = app.current_person() and not questions.archived or exists (
              select from app.test_questions known where known.test_id = p_item and known.question_id = versions.question_id
            ))
        )
      union all
      select 0, value ->> 'path', value ->> 'code' from jsonb_array_elements(case when p_kind = 'task' then app.task_problems(p_content) else '[]' end)
    ) problems;
  end;

-- ---- What a student writes ----

create table app.works (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references identity.users on delete restrict,
  task_id uuid not null references app.course_items,
  -- The version of the task at the last save, and from the first submission on the one that the student stays on.
  task_number integer not null,
  revision integer not null default 1 check (revision > 0),
  plan text not null check (char_length(plan) <= 10000),
  -- `[{"id", "text"}]`
  paragraphs jsonb not null check (jsonb_typeof(paragraphs) = 'array'),
  file_ids uuid[] not null check (cardinality(file_ids) <= 5),
  saved_at timestamptz(3) not null default clock_timestamp(),
  -- The last save or submission.
  changed_at timestamptz(3) not null default clock_timestamp(),
  unique (person_id, task_id),
  foreign key (task_id, task_number) references app.item_versions (item_id, number)
);
create index on app.works (person_id, changed_at desc, id desc);
create index on app.works (task_id);
alter table app.works enable row level security;
create trigger fixed after update on app.works for each row execute function
  app.keep_unchanged('task_number', 'revision', 'plan', 'paragraphs', 'file_ids', 'saved_at', 'changed_at');

create table app.work_versions (
  -- Goes with its work, for when staff may delete old student work (decision 15).
  work_id uuid not null references app.works on delete cascade,
  number integer not null check (number > 0),
  task_number integer not null,
  submitted_at timestamptz(3) not null default clock_timestamp(),
  is_late boolean not null,
  paragraphs jsonb not null,
  file_ids uuid[] not null,
  -- `{"marks": [{"criterionId", "marks"}], "note"}`
  self_check jsonb,
  primary key (work_id, number)
);
alter table app.work_versions enable row level security;
create trigger fixed after update on app.work_versions for each row execute function app.keep_unchanged('self_check');

create function app.is_empty_work(p_paragraphs jsonb, p_files uuid[]) returns boolean
  language sql immutable
  return cardinality(p_files) = 0 and not exists (select from jsonb_array_elements(p_paragraphs) where value ->> 'text' ~ '\S');

-- Whether two texts are the same to a reader. The identifiers of paragraphs do not count.
create function app.is_same_work(p_paragraphs jsonb, p_files uuid[], p_other jsonb, p_other_files uuid[]) returns boolean
  language sql immutable
  return p_files = p_other_files
    and (select array_agg(value ->> 'text' order by place) from jsonb_array_elements(p_paragraphs) with ordinality as paragraph (value, place))
      is not distinct from (select array_agg(value ->> 'text' order by place) from jsonb_array_elements(p_other) with ordinality as paragraph (value, place));

-- The tasks that the current person can open now: those that their courses name, and those that they started.
-- After a submission it is the version that was answered then, and otherwise the one that the course names now.
create function app.open_tasks() returns table (
  id uuid, course_id uuid, course_title jsonb, number integer, content jsonb, finished_at timestamptz, due_at timestamptz, work_id uuid, versions integer
)
  language sql stable security definer set search_path = '' set jit = off
  begin atomic
    select items.id, items.course_id, courses.content -> 'title', versions.number, versions.content, versions.finished_at,
      mine.starts_at + (versions.content ->> 'dueAfterDays')::integer * interval '1 day', works.id, submitted.count
    from app.my_courses mine
    join app.course_versions courses on courses.course_id = mine.course_id and courses.number = app.seen_version(mine.course_id)
    join app.course_items items on items.course_id = mine.course_id and items.kind = 'task'
    left join app.works on works.task_id = items.id and works.person_id = app.current_person()
    cross join lateral (select count(*)::integer as count from app.work_versions where work_id = works.id) submitted
    left join lateral (
      select materials.item_number from app.course_materials materials
      where materials.course_id = mine.course_id and materials.number = courses.number and materials.item_id = items.id limit 1
    ) named on true
    join app.item_versions versions on versions.item_id = items.id
      and versions.number = case when submitted.count > 0 then works.task_number else coalesce(named.item_number, works.task_number) end
    where mine.state = 'active';
  end;

create function app.file_records(p_ids uuid[]) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    select coalesce(jsonb_agg(jsonb_build_object('id', files.id, 'purpose', files.purpose, 'name', files.name, 'type', files.type, 'bytes', files.bytes,
      'state', files.state, 'refusedBecause', files.refused_because) order by asked.place), '[]')
    from unnest(p_ids) with ordinality as asked (id, place) join app.files on files.id = asked.id;
  end;

create function app.show_task(p_task uuid, p_locale text, p_most integer) returns jsonb
  language plpgsql stable security definer set search_path = '' set jit = off
as $$
declare
  v_task record;
  v_work app.works;
  v_newest app.work_versions;
  v_language text;
begin
  select * into v_task from app.open_tasks() where id = p_task;
  if not found then raise exception 'no such task' using errcode = 'DS404'; end if;
  select * into v_work from app.works where id = v_task.work_id;
  select * into v_newest from app.work_versions where work_id = v_task.work_id order by number desc limit 1;
  v_language := app.language_for_task(v_task.content, p_locale);
  return jsonb_build_object(
    'id', p_task, 'courseId', v_task.course_id, 'courseTitle', v_task.course_title -> p_locale, 'number', v_task.number,
    'title', v_task.content -> 'title' -> p_locale, 'kind', v_task.content -> 'kind', 'prompt', app.words_in(v_task.content -> 'prompt', v_language),
    'files', app.file_records(array(select jsonb_array_elements_text(v_task.content -> 'fileIds')::uuid)),
    'length', v_task.content -> 'length', 'minutes', v_task.content -> 'minutes', 'dueAt', app.iso(v_task.due_at), 'late', v_task.content -> 'late',
    'canAttach', v_task.content -> 'canAttach', 'markedBy', v_task.content -> 'markedBy',
    'criteria', (
      select jsonb_agg(jsonb_build_object('id', value -> 'id', 'name', value -> 'name' -> p_locale, 'maximum', value -> 'maximum',
        'description', app.words_in(value -> 'description', v_language)) order by place)
      from jsonb_array_elements(v_task.content -> 'criteria') with ordinality as criterion (value, place)
    ),
    'state', case when v_newest.number is not null then 'submitted' when v_work.id is not null then 'draft' else 'notStarted' end,
    'draft', jsonb_build_object('revision', coalesce(v_work.revision, 0), 'plan', coalesce(v_work.plan, ''), 'paragraphs', coalesce(v_work.paragraphs, '[]'),
      'files', app.file_records(coalesce(v_work.file_ids, '{}')), 'savedAt', app.iso(v_work.saved_at)),
    'versions', (
      select coalesce(jsonb_agg(jsonb_build_object('number', number, 'taskNumber', task_number, 'submittedAt', app.iso(submitted_at), 'isLate', is_late,
        'paragraphs', paragraphs, 'files', app.file_records(file_ids), 'selfCheck', self_check, 'reportId', null) order by number desc), '[]')
      from app.work_versions where work_id = v_work.id
    ),
    'guide', case when v_newest.number is not null then app.words_in(v_task.content -> 'guide', v_language) end,
    'exampleAnswer', case when v_newest.number is not null and app.has_words(v_task.content -> 'exampleAnswer', v_language)
      then v_task.content -> 'exampleAnswer' -> v_language end,
    'canSubmit', v_work.id is not null and not app.is_empty_work(v_work.paragraphs, v_work.file_ids)
      and (v_newest.number is null or not app.is_same_work(v_work.paragraphs, v_work.file_ids, v_newest.paragraphs, v_newest.file_ids))
      and (v_task.content ->> 'late' <> 'refuse' or v_task.due_at is null or clock_timestamp() <= v_task.due_at)
      and v_task.versions < p_most
  );
end $$;

-- One change at a time for each student and task, also before there is a record.
create function app.lock_work(p_task uuid) returns void
  language sql security definer set search_path = ''
  begin atomic
    select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('work:' || app.current_person() || p_task, 0));
  end;

create function app.save_work(p_task uuid, p_revision integer, p_plan text, p_paragraphs jsonb, p_files uuid[]) returns jsonb
  language plpgsql security definer set search_path = ''
as $$
declare
  v_task record;
  v_work app.works;
begin
  perform app.lock_work(p_task);
  select * into v_task from app.open_tasks() where id = p_task;
  if not found then raise exception 'no such task' using errcode = 'DS404'; end if;
  select * into v_work from app.works where id = v_task.work_id for update;
  -- The same save once more, because its reply was lost.
  if v_work.revision = p_revision + 1 and (v_work.plan, v_work.paragraphs, v_work.file_ids) = (p_plan, p_paragraphs, p_files) then
    return jsonb_build_object('revision', v_work.revision, 'savedAt', app.iso(v_work.saved_at));
  end if;
  if coalesce(v_work.revision, 0) <> p_revision then raise exception 'changed since' using errcode = 'DS409'; end if;
  if cardinality(p_files) > 0 and not (v_task.content ->> 'canAttach')::boolean then
    perform app.refuse_fields(jsonb_build_array(app.field('fileIds', 'INVALID_FORMAT')));
  end if;
  insert into app.works as works (person_id, task_id, task_number, plan, paragraphs, file_ids)
    values (app.current_person(), p_task, v_task.number, p_plan, p_paragraphs, p_files)
    on conflict (person_id, task_id) do update set task_number = excluded.task_number, plan = excluded.plan, paragraphs = excluded.paragraphs,
      file_ids = excluded.file_ids, revision = works.revision + 1, saved_at = excluded.saved_at, changed_at = excluded.changed_at
    returning * into v_work;
  if app.use_files('work', v_work.id, 0, (select coalesce(jsonb_agg(jsonb_build_object('id', file, 'purpose', 'studentWork')), '[]') from unnest(p_files) file)) <> '{}' then
    perform app.refuse_fields(jsonb_build_array(app.field('fileIds', 'INVALID_FORMAT')));
  end if;
  return jsonb_build_object('revision', v_work.revision, 'savedAt', app.iso(v_work.saved_at));
end $$;

-- Makes the next version of the draft. The same draft again makes none.
create function app.submit_work(p_task uuid, p_revision integer, p_most integer) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_task record;
  v_work app.works;
  v_newest app.work_versions;
  v_is_late boolean;
begin
  perform app.lock_work(p_task);
  select * into v_task from app.open_tasks() where id = p_task;
  if not found then raise exception 'no such task' using errcode = 'DS404'; end if;
  select * into v_work from app.works where id = v_task.work_id for update;
  if v_work.revision is distinct from p_revision then raise exception 'changed since' using errcode = 'DS409'; end if;
  select * into v_newest from app.work_versions where work_id = v_work.id order by number desc limit 1;
  if v_newest.number is not null and app.is_same_work(v_work.paragraphs, v_work.file_ids, v_newest.paragraphs, v_newest.file_ids) then return; end if;
  if app.is_empty_work(v_work.paragraphs, v_work.file_ids) then
    perform app.refuse_fields(jsonb_build_array(app.field('paragraphs', 'REQUIRED')));
  end if;
  v_is_late := coalesce(clock_timestamp() > v_task.due_at, false);
  if (v_is_late and v_task.content ->> 'late' = 'refuse') or v_task.versions >= p_most then
    raise exception 'late, or too many versions' using errcode = 'DS403';
  end if;
  insert into app.work_versions (work_id, number, task_number, is_late, paragraphs, file_ids)
    values (v_work.id, v_task.versions + 1, v_task.number, v_is_late and v_task.content ->> 'late' = 'acceptAndMarkLate', v_work.paragraphs, v_work.file_ids);
  perform app.finish_files(v_work.id, v_task.versions + 1);
  update app.works set task_number = v_task.number, changed_at = clock_timestamp() where id = v_work.id;
end $$;

-- What the student gives themselves, against the criteria of the version that they answered.
create function app.check_own_work(p_task uuid, p_number integer, p_check jsonb) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_task record;
begin
  perform app.lock_work(p_task);
  select * into v_task from app.open_tasks() where id = p_task;
  if not found or not exists (select from app.work_versions where work_id = v_task.work_id and number = p_number) then
    raise exception 'no such version' using errcode = 'DS404';
  end if;
  perform app.refuse_fields((
    select coalesce(jsonb_agg(app.field('marks.' || given.place - 1, 'INVALID_FORMAT') order by given.place), '[]')
    from jsonb_array_elements(p_check -> 'marks') with ordinality as given (value, place)
    left join lateral (
      select (value ->> 'maximum')::numeric as maximum from jsonb_array_elements(v_task.content -> 'criteria') where value -> 'id' = given.value -> 'criterionId'
    ) criterion on true
    where criterion.maximum is null or (given.value ->> 'marks')::numeric > criterion.maximum
      or exists (
        select from jsonb_array_elements(p_check -> 'marks') with ordinality as earlier (value, place)
        where earlier.place < given.place and earlier.value -> 'criterionId' = given.value -> 'criterionId'
      )
  ));
  update app.work_versions set self_check = p_check where work_id = v_task.work_id and number = p_number;
end $$;

-- The current person's own words, of tasks that they can no longer open.
create view app.my_written_work with (security_barrier) as
  select works.id, works.task_id, versions.content -> 'title' as title, versions.content ->> 'kind' as kind, works.plan, works.paragraphs, works.saved_at, works.changed_at,
    (select max(submitted_at) from app.work_versions where work_id = works.id) as submitted_at
  from app.works join app.item_versions versions on versions.item_id = works.task_id and versions.number = works.task_number
  where works.person_id = (select app.current_person()) and works.task_id not in (select open.id from app.open_tasks() open);

create view app.my_written_versions with (security_barrier) as
  select versions.work_id, versions.number, versions.submitted_at, versions.is_late, versions.paragraphs
  from app.work_versions versions join app.my_written_work works on works.id = versions.work_id;

create view app.my_lesson_tasks with (security_barrier) as
  select materials.course_id, materials.lesson_id, materials.position, tasks.id, tasks.content -> 'title' as title, tasks.content ->> 'kind' as kind, tasks.due_at,
    tasks.versions > 0 as is_submitted
  from app.course_materials materials join app.open_tasks() tasks on tasks.id = materials.item_id
  where materials.kind = 'task' and materials.number = app.seen_version(materials.course_id);

-- ---- What was promised to earlier slices ----

create or replace function app.work_used(p_person uuid, p_course uuid, p_since timestamptz) returns table (tests integer, works integer, last_at timestamptz)
  language sql stable security definer set search_path = ''
  begin atomic
    select attempts.count, written.count, greatest(attempts.last_at, written.last_at)
    from (
      select count(*)::integer as count, max(coalesce(submitted_at, started_at)) as last_at from app.attempts
      where person_id = p_person and started_at >= p_since
        and exists (select from app.attempt_questions where attempt_id = attempts.id and course_id = p_course)
    ) attempts
    cross join (
      select (count(*) filter (where exists (select from app.work_versions where work_id = works.id and submitted_at >= p_since)))::integer as count,
        max(works.changed_at) as last_at
      from app.works join app.course_items items on items.id = works.task_id
      where works.person_id = p_person and items.course_id = p_course and works.changed_at >= p_since
    ) written;
  end;

-- As before, and also the files of a task: for its tutor, its approver, and a student who can open it. What belongs to the
-- marking scheme or the example answer only after submitting.
create function app.sees_task_file(p_file uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select exists (
      select from app.file_uses uses
      where uses.file_id = p_file and uses.kind = 'task' and uses.number > 0 and exists (
        select from app.open_tasks() tasks
        where tasks.id = uses.owner_id and tasks.number = uses.number and (tasks.versions > 0 or not uses.is_answer)
      )
    );
  end;

create or replace function app.file_access(p_file uuid) returns text
  language sql stable security definer set search_path = ''
  begin atomic
    select case when bool_or(can_keep) then 'download' when count(*) > 0 then 'read' end
    from (
      select true as can_keep from app.files where id = p_file and sender_id = app.current_person()
      union all
      select true from app.file_uses uses join app.course_items items on items.id = uses.owner_id
        where uses.file_id = p_file and uses.kind in ('document', 'task')
          and (app.teaches(items.course_id) or app.reviews_material(items.id, uses.number))
      union all
      select document.can_download
        from app.file_uses uses cross join lateral app.readable_document(uses.owner_id, uses.number) document
        where uses.file_id = p_file and uses.kind = 'document' and uses.number > 0
      union all
      select true from app.file_uses uses join app.bank_questions questions on questions.id = uses.owner_id
        where uses.file_id = p_file and uses.kind = 'question' and app.holds('tutor') and questions.owner_id = app.current_person()
      union all
      select true from app.file_uses uses
        join app.question_versions versions on versions.question_id = uses.owner_id and uses.number in (versions.number, versions.corrected_by)
        join app.test_questions named on named.question_id = versions.question_id and named.question_number = versions.number
        join app.course_items items on items.id = named.test_id
        where uses.file_id = p_file and uses.kind = 'question'
          and (app.reviews_material(named.test_id, named.test_number) or app.teaches(items.course_id))
      union all
      select false where app.sees_question_file(p_file)
      union all
      select true where app.sees_task_file(p_file)
    ) reasons;
  end;

grant execute on function app.show_task, app.save_work, app.submit_work, app.check_own_work to dse_request;
-- For the lists and views. It gives only what the current person's own courses have.
grant execute on function app.open_tasks to dse_request;
grant select on app.my_written_work, app.my_written_versions, app.my_lesson_tasks to dse_request;
