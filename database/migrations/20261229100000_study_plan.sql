-- S08: the study plan and study time. An entry of the plan is a row of the revision tasks of S06, so finishing one of
-- them is finishing the other. Only those that a student wrote as a revision task are in that list.

create function app.day_in_hong_kong(p_at timestamptz) returns date
  language sql immutable
  return (p_at at time zone 'Asia/Hong_Kong')::date;

create function app.start_of_day(p_day date) returns timestamptz
  language sql immutable
  return p_day::timestamp at time zone 'Asia/Hong_Kong';

create table app.study_plans (
  person_id uuid primary key references identity.users on delete restrict,
  version integer not null default 1 check (version > 0),
  -- In the shape of the shared contract.
  settings jsonb not null check (jsonb_typeof(settings) = 'object'),
  -- A time on the clock in Hong Kong.
  daily_at text check (daily_at ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  is_weekly boolean not null,
  -- Goes up with every change of an entry, so that a proposal knows whether it is still about the same plan.
  changes bigint not null default 0,
  -- What the plan was worked out from. Null until a proposal was accepted.
  basis text,
  reminded_on date,
  reminded_week date
);
create index on app.study_plans (daily_at) where daily_at is not null or is_weekly;
alter table app.study_plans enable row level security;

alter table app.revision_tasks
  drop constraint revision_tasks_about_check,
  drop constraint revision_tasks_check,
  add column item_id uuid references app.course_items,
  add check (about in ('mistake', 'attempt', 'lesson', 'document', 'test', 'task', 'none')),
  add check (case about
    when 'mistake' then mistake_id is not null and num_nonnulls(attempt_id, course_id, lesson_id, item_id) = 0
    when 'attempt' then attempt_id is not null and num_nonnulls(mistake_id, course_id, lesson_id, item_id) = 0
    when 'lesson' then num_nulls(course_id, lesson_id) = 0 and num_nonnulls(mistake_id, attempt_id, item_id) = 0
    when 'none' then num_nonnulls(mistake_id, attempt_id, course_id, lesson_id, item_id) = 0
    else item_id is not null and num_nonnulls(mistake_id, attempt_id, course_id, lesson_id) = 0
  end),
  -- False for one that was only ever an entry of the plan.
  add column is_revision boolean not null default true,
  add column kind text not null default 'revision' check (kind in ('study', 'revision', 'mockExam', 'exam', 'other')),
  add column subject text references app.subjects (key) on update cascade,
  add column minutes integer not null default 30 check (minutes between 5 and 480),
  add column starts_at text check (starts_at ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  add column source text not null default 'own' check (source in ('own', 'plan')),
  -- The plan never moves or removes it.
  add column is_kept boolean not null default true,
  add column reason text check (reason in ('weakTopic', 'recentMistakes', 'deadline', 'examSoon', 'nextLesson', 'balance')),
  -- What the plan put it there for, such as one part of a lesson. The plan has each only once.
  add column thing text check (char_length(thing) between 1 and 300),
  add column done_at timestamptz(3),
  add check ((source = 'plan') = (thing is not null) and (source = 'plan') = (reason is not null)),
  add check (source = 'plan' or is_kept),
  add check (is_revision or due_on is not null),
  add check (not is_revision or (source = 'own' and about not in ('document', 'test', 'task')));
-- When earlier ones were done is not known. They count from today.
update app.revision_tasks set done_at = clock_timestamp() where is_done;
alter table app.revision_tasks add check (is_done = (done_at is not null));
create index on app.revision_tasks (person_id, due_on, id);
create index on app.revision_tasks (person_id, done_at) where is_done;
create index on app.revision_tasks (item_id) where item_id is not null;
create unique index one_of_each_thing on app.revision_tasks (person_id, thing) where thing is not null;

create function app.keep_done_at() returns trigger
  language plpgsql set search_path = ''
as $$
begin
  new.done_at := case when not new.is_done then null when tg_op = 'UPDATE' and old.is_done then old.done_at else clock_timestamp() end;
  return new;
end $$;
create trigger done before insert or update on app.revision_tasks for each row execute function app.keep_done_at();

create function app.count_plan_change() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  update app.study_plans set changes = changes + 1 where person_id = coalesce(new.person_id, old.person_id);
  return null;
end $$;
create trigger counted after insert or update or delete on app.revision_tasks for each row execute function app.count_plan_change();

-- What the student took out of the plan. It is not put there again.
create table app.plan_refusals (
  person_id uuid not null references identity.users on delete restrict,
  thing text not null,
  primary key (person_id, thing)
);
alter table app.plan_refusals enable row level security;

create table app.plan_proposals (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references identity.users on delete cascade,
  kind text not null check (kind in ('plan', 'catchUp')),
  expires_at timestamptz(3) not null,
  -- The plan that it is about.
  version integer not null,
  changes bigint not null,
  basis text not null,
  -- What the student looks at, and what accepting it does.
  shown jsonb not null,
  work jsonb not null,
  accepted_at timestamptz(3)
);
create index on app.plan_proposals (person_id, expires_at);
alter table app.plan_proposals enable row level security;

-- Time with the timer. What another session covers already is not counted again.
create table app.study_sessions (
  person_id uuid not null references identity.users on delete restrict,
  id uuid not null,
  ended_at timestamptz(3) not null,
  counted tstzmultirange not null,
  seconds integer not null check (seconds between 0 and 14400),
  subject text references app.subjects (key) on update cascade,
  entry_id uuid,
  primary key (person_id, id),
  foreign key (person_id, entry_id) references app.revision_tasks on delete set null (entry_id)
);
create index on app.study_sessions (person_id, ended_at);
create index on app.study_sessions (person_id, entry_id) where entry_id is not null;
alter table app.study_sessions enable row level security;

create function app.lock_plan() returns void
  language sql security definer set search_path = ''
  begin atomic
    select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('revision:' || app.current_person(), 0));
  end;

-- ---- Reviewed data that staff enter: examination dates, and in a later migration programmes ----

-- One release for each year and kind is public. Whoever wrote in one cannot publish it.
create table app.data_releases (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1 check (version > 0),
  kind text not null check (kind in ('examDates', 'jupas')),
  year integer not null check (year between 2027 and 2040),
  number integer not null check (number > 0),
  state text not null default 'draft' check (state in ('draft', 'inReview', 'published', 'withdrawn')),
  -- `{"name", "url", "checkedOn"}`
  source jsonb,
  note text check (char_length(note) between 1 and 1000),
  -- The examination dates. Programmes have a table of their own.
  items jsonb not null default '[]' check (jsonb_typeof(items) = 'array'),
  written_by uuid[] not null,
  created_at timestamptz(3) not null default clock_timestamp(),
  updated_at timestamptz(3) not null default clock_timestamp(),
  published_at timestamptz(3),
  unique (kind, year, number),
  check (state not in ('inReview', 'published') or source is not null),
  check (state <> 'published' or published_at is not null)
);
create unique index one_published on app.data_releases (kind, year) where state = 'published';
create unique index one_in_work on app.data_releases (kind, year) where state in ('draft', 'inReview');
create index on app.data_releases (kind, created_at desc, id desc);
alter table app.data_releases enable row level security;

create view app.published_releases with (security_barrier) as
  select id, kind, year, number, source, items, published_at from app.data_releases
  where state = 'published' and (select app.current_person()) is not null;

create function app.edits_data() returns boolean
  language sql stable security definer set search_path = ''
  return app.holds('content');

-- What this person may do with a release in this state.
create function app.release_actions(p_state text, p_written_by uuid[]) returns text[]
  language sql stable security definer set search_path = ''
  return case
    when p_state = 'draft' and app.edits_data() then array['submit']
    when p_state = 'inReview' and app.holds('admin') then
      case when app.current_person() = any (p_written_by) then array['return'] else array['return', 'publish'] end
    when p_state = 'inReview' and app.edits_data() then array['return']
    when p_state = 'published' and app.holds('admin') then array['withdraw']
    else '{}'
  end;

create view app.managed_releases with (security_barrier) as
  select id, version, kind, year, number, state, source, note, items, updated_at, created_at,
    state = 'draft' and app.edits_data() as can_edit, app.release_actions(state, written_by) as actions
  from app.data_releases where (select app.holds('content') or app.holds('admin'));

-- What a kind adds to a new draft, and to what is wrong with one before it is sent for review.
create function app.copy_release(p_from uuid, p_to uuid) returns void
  language sql security definer set search_path = ''
  begin atomic
    update app.data_releases set items = earlier.items from app.data_releases earlier
      where data_releases.id = p_to and earlier.id = p_from and earlier.kind = 'examDates';
  end;
create function app.is_release_empty(p_id uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select items = '[]' from app.data_releases where id = p_id;
  end;

create function app.create_release(p_kind text, p_year integer, p_request text) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_last app.data_releases;
  v_id uuid;
begin
  if not app.edits_data() then raise exception 'not for them' using errcode = 'DS403'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('releases:' || p_kind || p_year, 0));
  if exists (select from app.data_releases where kind = p_kind and year = p_year and state in ('draft', 'inReview')) then
    raise exception 'one is in work' using errcode = 'DS409';
  end if;
  select * into v_last from app.data_releases where kind = p_kind and year = p_year and state = 'published';
  insert into app.data_releases (kind, year, number, source, written_by)
    values (p_kind, p_year, 1 + coalesce((select max(number) from app.data_releases where kind = p_kind and year = p_year), 0),
      v_last.source, array[app.current_person()])
    returning id into v_id;
  if v_last.id is not null then perform app.copy_release(v_last.id, v_id); end if;
  insert into app.audit_events (actor_id, action, record_id, record_key, request_id)
    values (app.current_person(), 'content.releaseCreated', v_id, p_kind || ':' || p_year, p_request);
  return v_id;
end $$;

-- A draft that this person may write in. Whoever does is remembered.
create function app.lock_release_draft(p_kind text, p_id uuid, p_version integer) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_release app.data_releases;
begin
  if not app.edits_data() then raise exception 'not for them' using errcode = 'DS403'; end if;
  select * into v_release from app.data_releases where id = p_id and kind = p_kind for update;
  if not found then raise exception 'no such release' using errcode = 'DS404'; end if;
  if p_version is not null and v_release.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  if v_release.state <> 'draft' then raise exception 'not a draft' using errcode = 'DS403'; end if;
  if not app.current_person() = any (v_release.written_by) then
    update app.data_releases set written_by = written_by || app.current_person() where id = p_id;
  end if;
end $$;

create function app.check_source(p_source jsonb) returns void
  language plpgsql stable security definer set search_path = ''
as $$
begin
  if (p_source ->> 'checkedOn')::date > app.today_in_hong_kong() then
    perform app.refuse_fields(jsonb_build_array(app.field('source.checkedOn', 'INVALID_FORMAT')));
  end if;
end $$;

-- `p_items` null leaves them as they are.
create function app.save_release(p_kind text, p_id uuid, p_version integer, p_source jsonb, p_items jsonb) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_source jsonb := nullif(p_source, 'null');
begin
  -- The same save again, because its reply was lost.
  if app.edits_data() and exists (
    select from app.data_releases where id = p_id and kind = p_kind and state = 'draft' and version = p_version + 1 and source is not distinct from v_source
      and (p_items is null or items = p_items) and app.current_person() = any (written_by)
  ) then return; end if;
  perform app.lock_release_draft(p_kind, p_id, p_version);
  perform app.check_source(v_source);
  perform app.refuse_fields(coalesce((
    select jsonb_agg(app.field('items.' || place - 1 || '.subject', 'INVALID_FORMAT')) from jsonb_array_elements(p_items) with ordinality as item (value, place)
    where item.value ->> 'subject' is not null and not exists (select from app.subjects where key = item.value ->> 'subject')
  ), '[]'));
  update app.data_releases set version = version + 1, source = v_source, items = coalesce(p_items, items), updated_at = clock_timestamp() where id = p_id;
end $$;

create function app.act_on_release(p_kind text, p_id uuid, p_version integer, p_action text, p_note text, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_release app.data_releases;
begin
  if not (app.edits_data() or app.holds('admin')) then raise exception 'not for them' using errcode = 'DS403'; end if;
  select * into v_release from app.data_releases where id = p_id and kind = p_kind for update;
  if not found then raise exception 'no such release' using errcode = 'DS404'; end if;
  if v_release.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  if not p_action = any (app.release_actions(v_release.state, v_release.written_by)) then raise exception 'not possible' using errcode = 'DS403'; end if;
  if p_action in ('submit', 'publish') then
    perform app.refuse_fields(
      case when v_release.source is null then jsonb_build_array(app.field('source', 'REQUIRED')) else '[]' end
      || case when app.is_release_empty(p_id) then jsonb_build_array(app.field('items', 'REQUIRED')) else '[]' end
    );
  end if;
  if p_action = 'publish' then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('releases:' || p_kind || v_release.year, 0));
    update app.data_releases set state = 'withdrawn', version = version + 1, updated_at = clock_timestamp()
      where kind = p_kind and year = v_release.year and state = 'published';
  end if;
  update app.data_releases set version = version + 1, updated_at = clock_timestamp(), note = p_note,
      state = case p_action when 'submit' then 'inReview' when 'return' then 'draft' when 'publish' then 'published' else 'withdrawn' end,
      published_at = case when p_action = 'publish' then clock_timestamp() else published_at end
    where id = p_id;
  insert into app.audit_events (actor_id, action, record_id, record_key, request_id)
    values (app.current_person(), case p_action when 'submit' then 'content.releaseSubmitted' when 'return' then 'content.releaseReturned'
      when 'publish' then 'content.releasePublished' else 'content.releaseWithdrawn' end, p_id, p_kind || ':' || v_release.year, p_request);
end $$;

-- ---- The plan ----

-- The settings, the examination dates and the deadlines, as one mark. Another mark means that the plan is out of date.
create function app.plan_basis() returns text
  language sql stable security definer set search_path = '' set jit = off
  begin atomic
    select pg_catalog.md5(concat_ws('|', plans.settings::text,
      (select number from app.data_releases where kind = 'examDates' and state = 'published' and year = (plans.settings ->> 'examYear')::integer),
      (select string_agg(tasks.id || ' ' || tasks.due_at, ',' order by tasks.id) from app.open_tasks() tasks)
    ))
    from app.study_plans plans where plans.person_id = app.current_person();
  end;

create function app.my_study_plan() returns jsonb
  language sql stable security definer set search_path = '' set jit = off
  begin atomic
    select jsonb_build_object('version', coalesce(plans.version, 0), 'settings', plans.settings, 'today', app.today_in_hong_kong(),
      'isOutdated', coalesce(plans.basis <> app.plan_basis(), false),
      'reminders', jsonb_build_object('dailyAt', plans.daily_at, 'weekly', coalesce(plans.is_weekly, false)))
    from (values (true)) one (row) left join app.study_plans plans on plans.person_id = app.current_person();
  end;

create function app.save_study_plan(p_version integer, p_settings jsonb, p_daily_at text, p_weekly boolean) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.current_person();
  v_plan app.study_plans;
begin
  perform app.lock_plan();
  perform app.refuse_fields(coalesce((
    select jsonb_agg(app.field('settings.subjects.' || place - 1 || '.subject', 'INVALID_FORMAT'))
    from jsonb_array_elements(p_settings -> 'subjects') with ordinality as named (value, place)
    where not exists (select from app.subjects where key = named.value ->> 'subject')
  ), '[]'));
  select * into v_plan from app.study_plans where person_id = v_person;
  if v_plan.version = p_version + 1 and (v_plan.settings, v_plan.daily_at, v_plan.is_weekly) is not distinct from (p_settings, p_daily_at, p_weekly) then return; end if;
  if coalesce(v_plan.version, 0) <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  insert into app.study_plans (person_id, settings, daily_at, is_weekly) values (v_person, p_settings, p_daily_at, p_weekly)
    on conflict (person_id) do update set version = study_plans.version + 1, settings = excluded.settings, daily_at = excluded.daily_at, is_weekly = excluded.is_weekly;
end $$;

-- What an entry opens. Something that is no longer open to the student is `none`.
create function app.entry_link(p_id uuid) returns jsonb
  language sql stable security definer set search_path = '' set jit = off
  begin atomic
    select case
      when is_revision then jsonb_build_object('kind', 'revisionTask', 'revisionTaskId', id)
      when about = 'lesson' and app.has_lesson(course_id, lesson_id) then jsonb_build_object('kind', about, 'courseId', course_id, 'lessonId', lesson_id)
      when about = 'document' and item_id in (select documents.id from app.my_lesson_documents documents) then jsonb_build_object('kind', about, 'documentId', item_id)
      when about = 'test' and item_id in (select tests.id from app.open_tests() tests) then jsonb_build_object('kind', about, 'testId', item_id)
      when about = 'task' and item_id in (select tasks.id from app.open_tasks() tasks) then jsonb_build_object('kind', about, 'taskId', item_id)
      else jsonb_build_object('kind', 'none')
    end
    from app.revision_tasks where person_id = app.current_person() and id = p_id;
  end;

create view app.my_plan_entries with (security_barrier) as
  select id, version, kind, title, subject, to_char(due_on, 'YYYY-MM-DD') as day, starts_at, minutes, is_done, done_at,
    not is_done and due_on < app.today_in_hong_kong() as is_missed, source, is_kept, reason, thing, is_revision,
    app.entry_link(id) as link
  from app.revision_tasks where person_id = (select app.current_person()) and due_on is not null;

create or replace view app.my_revision_tasks with (security_barrier) as
  select id, version, title, to_char(due_on, 'YYYY-MM-DD') as due_on, is_done, rank, about, mistake_id, attempt_id, course_id, lesson_id
  from app.revision_tasks where person_id = (select app.current_person()) and is_revision;

create function app.check_plan_day(p_day date) returns void
  language plpgsql stable security definer set search_path = ''
as $$
begin
  if (select count(*) from app.revision_tasks where person_id = app.current_person() and due_on = p_day) > 30 then
    raise exception 'the day is full' using errcode = 'DS403';
  end if;
end $$;

-- Returns the entry's identifier. An open revision task that is put in the plan stays itself.
create function app.create_entry(p_entry app.revision_tasks, p_link jsonb, p_most integer) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.current_person();
  v_id uuid := p_entry.id;
  v_about text := p_link ->> 'kind';
  v_course uuid := p_link ->> 'courseId';
  v_lesson uuid := p_link ->> 'lessonId';
  v_item uuid := coalesce(p_link ->> 'documentId', p_link ->> 'testId', p_link ->> 'taskId');
begin
  perform app.lock_plan();
  if exists (select from app.revision_tasks where person_id = v_person and id = v_id) then return v_id; end if;
  perform app.check_card_subject(p_entry.subject);
  if v_about = 'revisionTask' then
    update app.revision_tasks set version = version + 1, kind = p_entry.kind, title = p_entry.title, subject = p_entry.subject, due_on = p_entry.due_on,
        starts_at = p_entry.starts_at, minutes = p_entry.minutes
      where person_id = v_person and id = (p_link ->> 'revisionTaskId')::uuid and is_revision and not is_done returning id into v_id;
    if not found then raise exception 'no such task' using errcode = 'DS404'; end if;
  else
    if not (case v_about
      when 'none' then true
      when 'lesson' then app.has_lesson(v_course, v_lesson)
      when 'document' then v_item in (select id from app.my_lesson_documents)
      when 'test' then v_item in (select id from app.open_tests())
      else v_item in (select id from app.open_tasks())
    end) then
      raise exception 'not open to them' using errcode = 'DS404';
    end if;
    if (select count(*) from app.revision_tasks where person_id = v_person) >= p_most then raise exception 'too many' using errcode = 'DS403'; end if;
    insert into app.revision_tasks (person_id, id, kind, title, subject, due_on, starts_at, minutes, about, course_id, lesson_id, item_id, is_revision)
      values (v_person, v_id, p_entry.kind, p_entry.title, p_entry.subject, p_entry.due_on, p_entry.starts_at, p_entry.minutes, v_about, v_course, v_lesson, v_item, false);
  end if;
  perform app.check_plan_day(p_entry.due_on);
  return v_id;
end $$;

create function app.save_entry(p_entry app.revision_tasks) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.current_person();
  v_old app.revision_tasks;
  v_same boolean;
begin
  perform app.lock_plan();
  select * into v_old from app.revision_tasks where person_id = v_person and id = p_entry.id and due_on is not null;
  if not found then raise exception 'no such entry' using errcode = 'DS404'; end if;
  v_same := (v_old.kind, v_old.title, v_old.subject, v_old.due_on, v_old.starts_at, v_old.minutes)
    is not distinct from (p_entry.kind, p_entry.title, p_entry.subject, p_entry.due_on, p_entry.starts_at, p_entry.minutes);
  if v_old.version = p_entry.version + 1 and v_same and v_old.is_done = p_entry.is_done then return; end if;
  if v_old.version <> p_entry.version or (not p_entry.is_done and v_old.mistake_id is not null and exists (
    select from app.revision_tasks where mistake_id = v_old.mistake_id and not is_done and id <> p_entry.id
  )) then
    raise exception 'changed since, or another is open' using errcode = 'DS409';
  end if;
  if p_entry.subject is distinct from v_old.subject then perform app.check_card_subject(p_entry.subject); end if;
  update app.revision_tasks set version = version + 1, kind = p_entry.kind, title = p_entry.title, subject = p_entry.subject, due_on = p_entry.due_on,
      starts_at = p_entry.starts_at, minutes = p_entry.minutes, is_done = p_entry.is_done, is_kept = is_kept or not v_same
    where person_id = v_person and id = p_entry.id;
  if p_entry.due_on <> v_old.due_on then perform app.check_plan_day(p_entry.due_on); end if;
end $$;

-- A revision task only leaves the plan. It stays in its own list, without a date.
create function app.remove_entry(p_id uuid, p_version integer) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.current_person();
  v_old app.revision_tasks;
begin
  perform app.lock_plan();
  select * into v_old from app.revision_tasks where person_id = v_person and id = p_id and due_on is not null;
  -- Gone already.
  if not found then return; end if;
  if v_old.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  if v_old.is_revision then
    update app.revision_tasks set due_on = null, version = version + 1 where person_id = v_person and id = p_id;
  else
    delete from app.revision_tasks where person_id = v_person and id = p_id;
    if v_old.thing is not null then insert into app.plan_refusals (person_id, thing) values (v_person, v_old.thing) on conflict do nothing; end if;
  end if;
end $$;

-- As before, for what is in this list.
create or replace function app.save_revision_task(p_id uuid, p_version integer, p_title text, p_due_on date, p_done boolean) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.current_person();
  v_task app.revision_tasks;
begin
  perform app.lock_plan();
  select * into v_task from app.revision_tasks where person_id = v_person and id = p_id and is_revision for update;
  if not found then raise exception 'no such task' using errcode = 'DS404'; end if;
  if v_task.version = p_version + 1 and (v_task.title, v_task.due_on, v_task.is_done) is not distinct from (p_title, p_due_on, p_done) then return; end if;
  if v_task.version <> p_version or (not p_done and exists (
    select from app.revision_tasks where mistake_id = v_task.mistake_id and not is_done and id <> p_id
  )) then
    raise exception 'changed since, or another is open' using errcode = 'DS409';
  end if;
  update app.revision_tasks set title = p_title, due_on = p_due_on, is_done = p_done, version = version + 1 where person_id = v_person and id = p_id;
end $$;
create or replace function app.delete_revision_task(p_id uuid) returns void
  language sql security definer set search_path = ''
  begin atomic
    delete from app.revision_tasks where person_id = app.current_person() and id = p_id and is_revision;
  end;

-- The subject of each of the current person's courses, in the version that they see.
create view app.my_course_subjects with (security_barrier) as
  select mine.course_id, versions.content ->> 'subject' as subject, versions.content -> 'title' as title
  from app.my_courses mine join app.course_versions versions on versions.course_id = mine.course_id and versions.number = app.seen_version(mine.course_id)
  where mine.state = 'active';

-- What the plan may place, for the current person, in the language of their account.
create function app.plan_material() returns table (kind text, subject text, title text, minutes integer, course_id uuid, lesson_id uuid, task_id uuid, until date, amount integer, place integer)
  language sql stable security definer set search_path = '' set jit = off
  begin atomic
    with me as (
      select users.language, array(select named.value ->> 'subject' from jsonb_array_elements(plans.settings -> 'subjects') named) as subjects
      from identity.users join app.study_plans plans on plans.person_id = users.id where users.id = app.current_person()
    )
    select 'task', versions.content ->> 'subject', tasks.content -> 'title' ->> me.language, null::integer, null::uuid, null::uuid, tasks.id,
      app.day_in_hong_kong(tasks.due_at), 1, (row_number() over (order by tasks.due_at, tasks.id))::integer
    from me, app.open_tasks() tasks
    join app.course_versions versions on versions.course_id = tasks.course_id and versions.number = app.seen_version(tasks.course_id)
    where tasks.versions = 0 and tasks.due_at is not null
    union all
    select 'mistakes', counted.subject, counted.topic, null, null, null, null, null, counted.count, counted.place
    from me, (
      select mistakes.subject, mistakes.topic, count(*)::integer as count,
        (row_number() over (partition by mistakes.subject order by count(*) desc, mistakes.topic))::integer as place
      from app.open_mistakes() mistakes where not mistakes.is_resolved and mistakes.wrong_at > clock_timestamp() - interval '30 days' group by mistakes.subject, mistakes.topic
    ) counted
    where counted.place <= 3 and counted.subject = any (me.subjects)
    union all
    select 'lesson', versions.content ->> 'subject', lessons.title ->> me.language, lessons.minutes, lessons.course_id, lessons.lesson_id, null,
      app.day_in_hong_kong(lessons.ends_at), 1, lessons.place
    from me, app.my_lessons(null) lessons
    join app.course_versions versions on versions.course_id = lessons.course_id and versions.number = lessons.number
    where lessons.course_state = 'active' and lessons.state <> 'done' and versions.content ->> 'subject' = any (me.subjects)
    union all
    select 'subject', subjects.key, case me.language when 'en' then subjects.name_en else subjects.name_zh end, null, null, null, null, null, 1, 1
    from me join app.subjects on subjects.key = any (me.subjects);
  end;

create view app.my_plan_refusals with (security_barrier) as
  select thing from app.plan_refusals where person_id = (select app.current_person());

-- Call `lock_plan` before reading what it is made from.
create function app.add_proposal(p_kind text, p_version integer, p_shown jsonb, p_work jsonb, p_lasts interval) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_plan app.study_plans;
  v_id uuid;
begin
  perform app.lock_plan();
  select * into v_plan from app.study_plans where person_id = app.current_person();
  if v_plan.version is distinct from p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  delete from app.plan_proposals where person_id = app.current_person() and expires_at < clock_timestamp() - interval '1 day';
  insert into app.plan_proposals (person_id, kind, expires_at, version, changes, basis, shown, work)
    values (app.current_person(), p_kind, clock_timestamp() + p_lasts, v_plan.version, v_plan.changes, app.plan_basis(), p_shown, p_work) returning id into v_id;
  return v_id;
end $$;

create view app.my_plan_proposals with (security_barrier) as
  select id, kind, expires_at, shown from app.plan_proposals where person_id = (select app.current_person()) and expires_at > clock_timestamp();

-- All of it or nothing. A second time changes nothing.
create function app.accept_proposal(p_id uuid, p_version integer, p_most integer) returns void
  language plpgsql security definer set search_path = '' set jit = off
as $$
declare
  v_person uuid := app.current_person();
  v_found app.plan_proposals;
  v_plan app.study_plans;
begin
  perform app.lock_plan();
  select * into v_found from app.plan_proposals where id = p_id and person_id = v_person;
  if not found then raise exception 'no such proposal' using errcode = 'DS404'; end if;
  if v_found.accepted_at is not null then return; end if;
  if v_found.expires_at <= clock_timestamp() then raise exception 'it is over' using errcode = 'DS404'; end if;
  select * into v_plan from app.study_plans where person_id = v_person;
  if v_plan.version <> p_version or (v_found.version, v_found.changes) <> (v_plan.version, v_plan.changes) then
    raise exception 'changed since' using errcode = 'DS409';
  end if;
  delete from app.revision_tasks where person_id = v_person and id in (select value::uuid from jsonb_array_elements_text(v_found.work -> 'removed'));
  update app.revision_tasks tasks set due_on = moves.day, version = tasks.version + 1
    from jsonb_to_recordset(v_found.work -> 'moved') as moves (id uuid, day date) where tasks.person_id = v_person and tasks.id = moves.id;
  if (select count(*) from app.revision_tasks where person_id = v_person) + jsonb_array_length(v_found.work -> 'added') > p_most then
    raise exception 'too many' using errcode = 'DS403';
  end if;
  insert into app.revision_tasks (person_id, id, kind, title, subject, due_on, minutes, about, course_id, lesson_id, item_id, is_revision, source, is_kept, reason, thing)
    select v_person, gen_random_uuid(), added.kind, added.title, added.subject, added.day, added.minutes, added.about, added.course_id, added.lesson_id, added.task_id,
      false, 'plan', false, added.reason, added.thing
    from jsonb_to_recordset(v_found.work -> 'added') as added (
      kind text, title text, subject text, day date, minutes integer, about text, course_id uuid, lesson_id uuid, task_id uuid, reason text, thing text
    );
  update app.plan_proposals set accepted_at = clock_timestamp() where id = p_id;
  update app.study_plans set version = version + 1, basis = case v_found.kind when 'plan' then v_found.basis else basis end where person_id = v_person;
end $$;

-- ---- Study time ----

create function app.save_study_session(p_id uuid, p_entry uuid, p_subject text, p_ended_at timestamptz, p_seconds integer) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.current_person();
  v_counted tstzmultirange;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('focus:' || v_person, 0));
  if exists (select from app.study_sessions where person_id = v_person and id = p_id) then return; end if;
  -- A minute for a clock that is a little ahead.
  if p_ended_at > clock_timestamp() + interval '1 minute' or p_ended_at < clock_timestamp() - interval '1 day' then
    perform app.refuse_fields(jsonb_build_array(app.field('endedAt', 'INVALID_FORMAT')));
  end if;
  perform app.check_card_subject(p_subject);
  if p_entry is not null and not exists (select from app.revision_tasks where person_id = v_person and id = p_entry) then
    raise exception 'no such entry' using errcode = 'DS404';
  end if;
  v_counted := tstzmultirange(tstzrange(p_ended_at - p_seconds * interval '1 second', p_ended_at)) - coalesce((
    select range_agg(earlier) from app.study_sessions sessions, unnest(sessions.counted) earlier
    where sessions.person_id = v_person and sessions.ended_at between p_ended_at - interval '4 hours' and p_ended_at + interval '4 hours'
  ), '{}');
  insert into app.study_sessions (person_id, id, ended_at, counted, seconds, subject, entry_id)
    values (v_person, p_id, p_ended_at, v_counted, (
      select coalesce(round(sum(extract(epoch from upper(part) - lower(part)))), 0)::integer from unnest(v_counted) part
    ), p_subject, p_entry);
end $$;

-- ---- Reminders on the site ----

create function app.is_detail(p_detail jsonb, variadic p_keys text[]) returns boolean
  language sql immutable
  return coalesce(p_detail ?& p_keys and p_detail - p_keys = '{}', false);

-- `detail` is what the notification says or opens, for every kind from S08 on, also those of later migrations.
alter table app.notifications
  drop constraint notifications_kind_check,
  add column detail jsonb,
  add constraint notifications_kind_check check (
    case kind
      when 'ticketReply' then ticket_id is not null and num_nonnulls(order_id, course_id, document_id, attempt_id, detail) = 0
      when 'enrolmentOpen' then course_id is not null and num_nonnulls(order_id, ticket_id, document_id, attempt_id, detail) = 0
      when 'documentUpdated' then num_nulls(document_id, document_number) = 0 and num_nonnulls(order_id, ticket_id, course_id, attempt_id, detail) = 0
      when 'resultCorrected' then attempt_id is not null and num_nonnulls(order_id, ticket_id, course_id, document_id, detail) = 0
      when 'planToday' then app.is_detail(detail, 'day')
      when 'planWeek' then app.is_detail(detail, 'day')
      when 'certificateReady' then app.is_detail(detail, 'certificateId', 'title')
      when 'threadReply' then app.is_detail(detail, 'threadId')
      when 'postDecided' then app.is_detail(detail, 'decisionId')
      when 'announcement' then app.is_detail(detail, 'announcementId')
      when 'policyChange' then app.is_detail(detail, 'policy', 'startsOn')
      when 'dataRequestAnswered' then app.is_detail(detail, 'requestId')
      when 'feedbackAnswered' then app.is_detail(detail, 'feedbackId')
      when 'accessChanged' then app.is_detail(detail, 'change', 'title')
      else kind in ('orderPaid', 'orderUnderReview', 'orderExpired', 'refundPaid', 'refundRefused')
        and order_id is not null and num_nonnulls(ticket_id, course_id, document_id, attempt_id, detail) = 0
    end
  ),
  add check (detail is null or num_nonnulls(order_id, ticket_id, course_id, document_id, attempt_id) = 0);

create or replace view app.my_notifications with (security_barrier) as
  select notices.id, notices.created_at, notices.read_at, notices.kind, notices.order_id, orders.number as order_number,
    notices.ticket_id, tickets.number as ticket_number, courses.slug,
    case
      when notices.document_id is not null then (
        select content -> 'title' from app.item_versions where item_id = notices.document_id and number = notices.document_number
      )
      when notices.attempt_id is not null then attempts.title
      when notices.detail is not null then notices.detail -> 'title'
      -- The name that visitors saw last, also when the course is hidden now.
      else (
        select versions.content -> 'title' from app.course_versions versions
        where versions.course_id = notices.course_id and versions.state = 'published' and versions.public_from <= now()
        order by versions.number desc limit 1
      )
    end as title,
    notices.document_id, notices.attempt_id, notices.detail
  from app.notifications notices
  left join app.orders on orders.id = notices.order_id
  left join app.tickets on tickets.id = notices.ticket_id
  left join app.courses on courses.id = notices.course_id
  left join app.attempts on attempts.id = notices.attempt_id
  where notices.person_id = (select app.current_person());

-- Once a day from the chosen time on, when something is planned, and on Mondays about the week before. For one person or everyone.
create function app.remind_of(p_person uuid) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_today date := app.today_in_hong_kong();
  v_monday date := date_trunc('week', v_today::timestamp)::date;
  v_clock text := to_char(clock_timestamp() at time zone 'Asia/Hong_Kong', 'HH24:MI');
begin
  with waiting as (
    select plans.person_id from app.study_plans plans
    where (p_person is null or plans.person_id = p_person) and plans.daily_at <= v_clock and plans.reminded_on is distinct from v_today
      and exists (select from app.revision_tasks tasks where tasks.person_id = plans.person_id and tasks.due_on = v_today and not tasks.is_done)
    order by plans.person_id for update skip locked
  ), told as (
    update app.study_plans plans set reminded_on = v_today from waiting where plans.person_id = waiting.person_id
  )
  insert into app.notifications (person_id, kind, detail, cause_id)
    select person_id, 'planToday', jsonb_build_object('day', v_today), pg_catalog.md5('planToday:' || v_today)::uuid from waiting on conflict do nothing;
  if v_today <> v_monday then return; end if;
  with waiting as (
    select plans.person_id from app.study_plans plans
    where (p_person is null or plans.person_id = p_person) and plans.is_weekly and coalesce(plans.daily_at, '09:00') <= v_clock
      and plans.reminded_week is distinct from v_monday
      and exists (select from app.revision_tasks tasks where tasks.person_id = plans.person_id and tasks.due_on between v_monday - 7 and v_monday - 1)
    order by plans.person_id for update skip locked
  ), told as (
    update app.study_plans plans set reminded_week = v_monday from waiting where plans.person_id = waiting.person_id
  )
  insert into app.notifications (person_id, kind, detail, cause_id)
    select person_id, 'planWeek', jsonb_build_object('day', v_monday - 7), pg_catalog.md5('planWeek:' || v_monday)::uuid from waiting on conflict do nothing;
end $$;
create function app.remind_me() returns void
  language sql security definer set search_path = ''
  begin atomic
    select app.remind_of(app.current_person()) where app.current_person() is not null;
  end;
create function app.remind_plans() returns void
  language sql security definer set search_path = ''
  begin atomic
    select app.remind_of(null);
  end;

-- Every moment at which something is due. A later migration that adds a kind of work replaces only this one.
create function app.due_moments(p_compare interval) returns table (at timestamptz)
  language sql stable security definer set search_path = ''
  begin atomic
    select due_at from app.outbox where done_at is null and set_aside_at is null
    union all
    select created_at from app.question_corrections where done_at is null
    union all
    select coalesce(compared_at, clock_timestamp()) + p_compare from app.job_clock
    where exists (select from app.payments where created_at > coalesce(job_clock.compared_at, '-infinity') - p_compare)
      or exists (select from app.refund_tries where state = 'open')
    union all
    select planned.at from (
      select public_from from app.course_versions where state = 'published' and public_from > clock_timestamp()
      union all
      select versions.public_from from app.content_versions versions join app.content_items items on items.id = versions.item_id
      where versions.state = 'published' and versions.public_from > clock_timestamp()
        and (items.kind = 'batches' or (items.kind = 'pages' and items.slug = 'refunds'))
    ) planned (at)
    where exists (select from app.saved_courses where list = 'waitlist')
    union all
    select public_from from app.course_versions versions
    where state = 'published' and public_from > clock_timestamp()
      and exists (select from app.course_materials materials where materials.course_id = versions.course_id and materials.number = versions.number)
    union all
    -- The next time that the clock shows each chosen time. Weekly ones are looked at every day, which costs nothing.
    select times.at + case when times.at <= clock_timestamp() then interval '1 day' else interval '0' end
    from (
      select distinct (app.today_in_hong_kong() + coalesce(daily_at, '09:00')::time) at time zone 'Asia/Hong_Kong'
      from app.study_plans where daily_at is not null or is_weekly
    ) times (at);
  end;

create or replace function app.plan_wake(p_least interval, p_compare interval) returns integer
  language sql security definer set search_path = ''
  begin atomic
    update app.job_clock set wake_at = next.at
      from (
        select greatest(min(due.at), clock_timestamp() + p_least) as at from app.due_moments(p_compare) due having count(*) > 0
      ) next
      where wake_at is null or wake_at <= clock_timestamp() or wake_at > next.at
      returning ceil(extract(epoch from wake_at - clock_timestamp()))::integer;
  end;

grant select on app.published_releases, app.managed_releases, app.my_plan_entries, app.my_plan_refusals, app.my_plan_proposals, app.my_course_subjects to dse_request;
grant execute on function app.entry_link, app.edits_data, app.release_actions, app.lock_plan, app.create_release, app.save_release, app.act_on_release, app.my_study_plan, app.save_study_plan, app.create_entry, app.save_entry,
  app.remove_entry, app.plan_material, app.add_proposal, app.accept_proposal, app.save_study_session, app.remind_me, app.day_in_hong_kong, app.start_of_day to dse_request;
grant execute on function app.remind_plans to dse_jobs;
