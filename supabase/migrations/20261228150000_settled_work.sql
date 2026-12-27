-- What both sides settled after the pages were begun: a save says whether the draft can be submitted, and a draft whose
-- task the course no longer names gets the last version that the student could have seen.

-- The number of an item in the last version of its course that named it while the current person had access.
create function app.last_named(p_item uuid) returns integer
  language sql stable security definer set search_path = ''
  begin atomic
    select materials.item_number
    from app.course_materials materials
    join app.course_versions versions on versions.course_id = materials.course_id and versions.number = materials.number
    -- Students saw it until a higher number was public.
    cross join lateral (
      select coalesce(min(later.public_from), 'infinity') as public_until from app.course_versions later
      where later.course_id = versions.course_id and later.number > versions.number and later.state = 'published'
    ) seen
    where materials.item_id = p_item and versions.state = 'published' and versions.public_from <= clock_timestamp()
      and versions.public_from < seen.public_until
      and exists (
        select from app.course_access access
        where access.person_id = app.current_person() and access.course_id = versions.course_id and access.starts_at < seen.public_until
          and least(access.ends_at, access.withdrawn_at) > versions.public_from
      )
    order by versions.number desc limit 1;
  end;

-- As before, with the last version named for a draft that has none now.
create or replace function app.open_tasks() returns table (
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
      and versions.number = case
        when submitted.count > 0 then works.task_number
        when named.item_number is not null then named.item_number
        -- Only what they started stays open.
        when works.id is not null then coalesce(app.last_named(items.id), works.task_number)
      end
    where mine.state = 'active';
  end;

-- The one rule for whether the current person can submit their draft of a task now.
create function app.can_submit(p_task uuid, p_most integer) returns boolean
  language sql stable security definer set search_path = '' set jit = off
  begin atomic
    select exists (
      select from app.open_tasks() tasks
      join app.works on works.id = tasks.work_id
      left join app.work_versions newest on newest.work_id = works.id and newest.number = tasks.versions
      where tasks.id = p_task and tasks.versions < p_most and not app.is_empty_work(works.paragraphs, works.file_ids)
        and (newest.number is null or not app.is_same_work(works.paragraphs, works.file_ids, newest.paragraphs, newest.file_ids))
        and (tasks.content ->> 'late' <> 'refuse' or tasks.due_at is null or clock_timestamp() <= tasks.due_at)
    );
  end;

-- As before, with that rule.
create or replace function app.show_task(p_task uuid, p_locale text, p_most integer) returns jsonb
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
    'canSubmit', app.can_submit(p_task, p_most)
  );
end $$;

-- As before, and the reply says whether the draft can be submitted.
drop function app.save_work(uuid, integer, text, jsonb, uuid[]);
create function app.save_work(p_task uuid, p_revision integer, p_plan text, p_paragraphs jsonb, p_files uuid[], p_most integer) returns jsonb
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
    return jsonb_build_object('revision', v_work.revision, 'savedAt', app.iso(v_work.saved_at), 'canSubmit', app.can_submit(p_task, p_most));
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
  return jsonb_build_object('revision', v_work.revision, 'savedAt', app.iso(v_work.saved_at), 'canSubmit', app.can_submit(p_task, p_most));
end $$;

grant execute on function app.save_work to dse_request;
