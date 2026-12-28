-- What a student does after a test: the Mistake Book, revision tasks and flashcards. All of it is private to the student.

create table app.mistakes (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references identity.users on delete restrict,
  part_id uuid not null references app.question_parts,
  version integer not null default 1 check (version > 0),
  reason text check (reason in ('concept', 'calculation', 'careless', 'misread', 'missingEvidence', 'timing', 'incompleteReasoning')),
  note text check (char_length(note) between 1 and 2000),
  is_resolved boolean not null default false,
  created_at timestamptz(3) not null default clock_timestamp(),
  unique (person_id, part_id)
);
create index on app.mistakes (part_id);
alter table app.mistakes enable row level security;
create trigger fixed after update on app.mistakes for each row execute function app.keep_unchanged('version', 'reason', 'note', 'is_resolved');

create table app.revision_tasks (
  person_id uuid not null references identity.users on delete restrict,
  -- The page makes it. It belongs to its student, as with notes.
  id uuid not null,
  version integer not null default 1 check (version > 0),
  title text not null check (char_length(title) between 1 and 200),
  due_on date,
  is_done boolean not null default false,
  about text not null check (about in ('mistake', 'attempt', 'lesson', 'none')),
  mistake_id uuid references app.mistakes,
  attempt_id uuid references app.attempts,
  course_id uuid references app.courses,
  lesson_id uuid,
  -- Open ones by date, those without a date after them, then the done ones.
  rank integer generated always as (case when is_done then 200000000 else 0 end + coalesce(due_on - date '2000-01-01', 100000000)) stored,
  primary key (person_id, id),
  check (case about
    when 'mistake' then mistake_id is not null and num_nonnulls(attempt_id, course_id, lesson_id) = 0
    when 'attempt' then attempt_id is not null and num_nonnulls(mistake_id, course_id, lesson_id) = 0
    when 'lesson' then num_nulls(course_id, lesson_id) = 0 and num_nonnulls(mistake_id, attempt_id) = 0
    else num_nonnulls(mistake_id, attempt_id, course_id, lesson_id) = 0
  end)
);
create index on app.revision_tasks (person_id, rank, id);
create unique index one_open_task on app.revision_tasks (mistake_id) where not is_done;
create index on app.revision_tasks (mistake_id) where mistake_id is not null;
create index on app.revision_tasks (attempt_id) where attempt_id is not null;
alter table app.revision_tasks enable row level security;

create table app.flashcards (
  person_id uuid not null references identity.users on delete restrict,
  id uuid not null,
  version integer not null default 1 check (version > 0),
  front text not null check (char_length(front) between 1 and 2000),
  back text not null check (char_length(back) between 1 and 2000),
  subject text references app.subjects (key) on update cascade,
  topic text check (char_length(topic) <= 100),
  note_id uuid,
  box integer not null default 0 check (box between 0 and 7),
  due_on date not null,
  last_rating text check (last_rating in ('again', 'hard', 'good', 'easy')),
  created_at timestamptz(3) not null default clock_timestamp(),
  primary key (person_id, id),
  foreign key (person_id, note_id) references app.notes on delete set null (note_id)
);
create index on app.flashcards (person_id, due_on, id);
create index on app.flashcards (person_id, created_at desc, id desc);
create index on app.flashcards (person_id, note_id) where note_id is not null;
alter table app.flashcards enable row level security;
create trigger fixed after update on app.flashcards for each row execute function
  app.keep_unchanged('version', 'front', 'back', 'subject', 'topic', 'note_id', 'box', 'due_on', 'last_rating');

create function app.today_in_hong_kong() returns date
  language sql stable
  return (clock_timestamp() at time zone 'Asia/Hong_Kong')::date;

-- ---- The Mistake Book ----

-- Every submitted try of one part, by one student. For functions only.
create function app.tries_of(p_person uuid, p_part uuid) returns table (attempt_id uuid, at timestamptz, is_right boolean, course_id uuid)
  language sql stable security definer set search_path = '' set jit = off
  begin atomic
    select attempts.id, attempts.submitted_at, answers.outcome = 'right', questions.course_id
    from app.attempt_answers answers
    join app.attempts on attempts.id = answers.attempt_id
    join app.question_parts parts on parts.id = answers.part_id
    join app.attempt_questions questions on questions.attempt_id = attempts.id and questions.question_id = parts.question_id
    where answers.part_id = p_part and attempts.person_id = p_person and attempts.submitted_at is not null
      and answers.outcome in ('right', 'wrong', 'unanswered');
  end;

-- Adds each part that is wrong now, and removes one that is right in every try, which only a correction can cause.
create or replace function app.after_marking(p_attempt uuid) returns void
  language plpgsql security definer set search_path = '' set jit = off
as $$
declare
  v_person uuid := (select person_id from app.attempts where id = p_attempt);
  v_mistake app.mistakes;
begin
  -- In one order, so that two attempts with the same questions cannot wait for each other.
  insert into app.mistakes (person_id, part_id)
    select v_person, answers.part_id from app.attempt_answers answers
      join app.parts_of_attempt(p_attempt) parts on parts.part_id = answers.part_id
      where answers.attempt_id = p_attempt and answers.outcome in ('wrong', 'unanswered') and parts.part ->> 'kind' <> 'written'
      order by answers.part_id
    on conflict do nothing;
  for v_mistake in
    select mistakes.* from app.mistakes join app.attempt_answers answers on answers.part_id = mistakes.part_id
    where answers.attempt_id = p_attempt and mistakes.person_id = v_person and answers.outcome = 'right' order by mistakes.part_id for update of mistakes
  loop
    continue when exists (select from app.tries_of(v_person, v_mistake.part_id) where not is_right);
    -- The student's own words stay, also when the notebook is full.
    if v_mistake.note is not null then
      insert into app.notes (person_id, id, kind, text, colour, place) values (v_person, gen_random_uuid(), 'note', v_mistake.note, 'yellow', 'none');
    end if;
    update app.revision_tasks set about = 'none', mistake_id = null, version = version + 1 where mistake_id = v_mistake.id;
    delete from app.mistakes where id = v_mistake.id;
  end loop;
end $$;

-- As before. A mistake that was resolved opens again when it is made again.
create or replace function app.finish_attempt(p_attempt uuid, p_by_time boolean) returns void
  language plpgsql security definer set search_path = '' set jit = off
as $$
declare
  v_marks numeric := app.mark_answers(p_attempt, (select marked_by from app.attempts where id = p_attempt));
begin
  update app.attempts
    set submitted_at = case when p_by_time then ends_at else clock_timestamp() end, ended_by_time = p_by_time, marks = v_marks
    where id = p_attempt;
  perform app.after_marking(p_attempt);
  update app.mistakes set is_resolved = false, version = version + 1
    from app.attempt_answers answers
    where answers.attempt_id = p_attempt and answers.part_id = mistakes.part_id and answers.outcome in ('wrong', 'unanswered')
      and mistakes.is_resolved and mistakes.person_id = (select person_id from app.attempts where id = p_attempt);
end $$;

-- The current person's mistakes in courses that are open to them, each with its newest wrong try there.
create function app.open_mistakes() returns table (
  id uuid, version integer, part_id uuid, question_id uuid, reason text, note text, is_resolved boolean,
  attempt_id uuid, wrong_at timestamptz, number integer, course_id uuid, test_id uuid, subject text, topic text
)
  language sql stable security definer set search_path = '' set jit = off
  begin atomic
    with open_courses as materialized (select mine.course_id from app.my_courses mine where mine.state = 'active')
    select mistakes.id, mistakes.version, mistakes.part_id, parts.question_id, mistakes.reason, mistakes.note, mistakes.is_resolved,
      wrong.attempt_id, wrong.submitted_at, wrong.number, wrong.course_id, wrong.test_id, versions.content ->> 'subject', versions.content ->> 'topic'
    from app.mistakes
    join app.question_parts parts on parts.id = mistakes.part_id
    cross join lateral (
      select attempts.id as attempt_id, attempts.submitted_at, questions.number, questions.course_id, questions.test_id
      from app.attempt_answers answers
      join app.attempts on attempts.id = answers.attempt_id
      join app.attempt_questions questions on questions.attempt_id = attempts.id and questions.question_id = parts.question_id
      where answers.part_id = mistakes.part_id and attempts.person_id = mistakes.person_id and answers.outcome in ('wrong', 'unanswered')
        and questions.course_id in (select open_courses.course_id from open_courses)
      order by attempts.submitted_at desc, attempts.id desc limit 1
    ) wrong
    join app.question_versions versions on versions.question_id = parts.question_id and versions.number = wrong.number
    where mistakes.person_id = app.current_person();
  end;

-- Those of these mistakes that are open to the current person, as a page shows them.
create function app.show_mistakes(p_ids uuid[], p_locale text) returns table (id uuid, mistake jsonb)
  language sql stable security definer set search_path = '' set jit = off
  begin atomic
    select mistakes.id, jsonb_build_object(
      'id', mistakes.id, 'version', mistakes.version, 'subject', mistakes.subject, 'topic', mistakes.topic,
      'question', jsonb_build_object('language', language.name, 'stem', app.words_in(parts.content -> 'stem', language.name),
        'part', app.result_part(parts.part, parts.answer_key, language.name, answers)),
      'reason', mistakes.reason, 'note', mistakes.note, 'isResolved', mistakes.is_resolved,
      'tries', tries.newest, 'timesWrong', tries.wrong
    )
    from app.open_mistakes() mistakes
    join lateral app.parts_of_attempt(mistakes.attempt_id) parts on parts.part_id = mistakes.part_id
    join app.attempt_answers answers on answers.attempt_id = mistakes.attempt_id and answers.part_id = mistakes.part_id
    cross join lateral (select app.language_for(parts.content, p_locale) as name) language
    cross join lateral (
      select jsonb_agg(jsonb_build_object('attemptId', counted.attempt_id, 'at', app.iso(counted.at), 'isRight', counted.is_right) order by counted.place)
          filter (where counted.place <= 20) as newest,
        (count(*) filter (where not counted.is_right))::integer as wrong
      from (
        select every.*, row_number() over (order by every.at desc, every.attempt_id desc) as place from app.tries_of(app.current_person(), mistakes.part_id) every
        -- From the first time that it went wrong.
        where every.at >= (select min(earlier.at) from app.tries_of(app.current_person(), mistakes.part_id) earlier where not earlier.is_right)
      ) counted
    ) tries
    where mistakes.id = any (p_ids);
  end;

create function app.save_mistake(p_id uuid, p_version integer, p_reason text, p_note text, p_resolved boolean) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_mistake app.mistakes;
begin
  select * into v_mistake from app.mistakes where id = p_id and person_id = app.current_person() for update;
  if not found or not exists (select from app.open_mistakes() where id = p_id) then raise exception 'no such mistake' using errcode = 'DS404'; end if;
  -- The same save once more, because its reply was lost.
  if v_mistake.version = p_version + 1 and (v_mistake.reason, v_mistake.note, v_mistake.is_resolved) is not distinct from (p_reason, p_note, p_resolved) then
    return;
  end if;
  if v_mistake.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  update app.mistakes set reason = p_reason, note = p_note, is_resolved = p_resolved, version = version + 1 where id = p_id;
end $$;

-- An attempt with the whole question of each mistake, in the version that the student's course names now, and otherwise
-- in the one they answered.
create function app.start_mistakes(p_ids uuid[]) returns uuid
  language plpgsql security definer set search_path = '' set jit = off
as $$
declare
  v_found integer;
  v_questions jsonb;
begin
  with chosen as materialized (
    select mistakes.*, asked.place from unnest(p_ids) with ordinality as asked (id, place) join app.open_mistakes() mistakes on mistakes.id = asked.id
  ), named as materialized (
    select distinct on (questions.question_id) questions.question_id, questions.question_number as number, tests.course_id, tests.id as test_id
    from app.open_tests() tests join app.test_questions questions on questions.test_id = tests.id and questions.test_number = tests.number
    where questions.question_id in (select question_id from chosen)
    order by questions.question_id, questions.question_number desc, tests.course_id, tests.id
  ), each as (
    select distinct on (chosen.question_id) chosen.place, chosen.question_id, coalesce(named.number, chosen.number) as number,
      coalesce(named.course_id, chosen.course_id) as course_id, case when named.number is null then chosen.test_id else named.test_id end as test_id
    from chosen left join named on named.question_id = chosen.question_id order by chosen.question_id, chosen.place
  )
  select (select count(*) from chosen), (select jsonb_agg(jsonb_build_object('id', question_id, 'number', number, 'courseId', course_id, 'testId', test_id) order by place) from each)
    into v_found, v_questions;
  if v_found <> cardinality(p_ids) or v_questions is null then raise exception 'no such mistake' using errcode = 'DS404'; end if;
  return app.add_attempt('mistakes', null, null, '{"en": "Trying mistakes again", "zh-HK": "再做錯題"}', 'self', null, 0, v_questions);
end $$;

-- ---- Revision tasks ----

create view app.my_revision_tasks with (security_barrier) as
  select id, version, title, to_char(due_on, 'YYYY-MM-DD') as due_on, is_done, rank, about, mistake_id, attempt_id, course_id, lesson_id
  from app.revision_tasks where person_id = (select app.current_person());

-- Returns the task's identifier, which is another one when the mistake has an open task already.
create function app.create_revision_task(p_id uuid, p_title text, p_due_on date, p_about jsonb, p_most integer) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.current_person();
  v_task app.revision_tasks;
  v_known uuid;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('revision:' || v_person, 0));
  v_task.about := p_about ->> 'kind';
  v_task.mistake_id := p_about ->> 'mistakeId';
  v_task.attempt_id := p_about ->> 'attemptId';
  v_task.course_id := p_about ->> 'courseId';
  v_task.lesson_id := p_about ->> 'lessonId';
  if exists (select from app.revision_tasks where person_id = v_person and id = p_id) then return p_id; end if;
  if v_task.about = 'mistake' then
    -- Locked, so that a correction cannot remove it meanwhile.
    perform from app.mistakes where id = v_task.mistake_id and person_id = v_person for share;
    if not exists (select from app.open_mistakes() where id = v_task.mistake_id) then raise exception 'no such mistake' using errcode = 'DS404'; end if;
    select id into v_known from app.revision_tasks where person_id = v_person and mistake_id = v_task.mistake_id and not is_done;
    if found then return v_known; end if;
  elsif v_task.about = 'attempt' then
    if not exists (select from app.attempts where id = v_task.attempt_id and person_id = v_person) or not app.can_open_attempt(v_task.attempt_id) then
      raise exception 'no such attempt' using errcode = 'DS404';
    end if;
  elsif v_task.about = 'lesson' and not app.has_lesson(v_task.course_id, v_task.lesson_id) then
    raise exception 'no such lesson' using errcode = 'DS404';
  end if;
  if (select count(*) from app.revision_tasks where person_id = v_person) >= p_most then raise exception 'too many' using errcode = 'DS403'; end if;
  insert into app.revision_tasks (person_id, id, title, due_on, about, mistake_id, attempt_id, course_id, lesson_id)
    values (v_person, p_id, p_title, p_due_on, v_task.about, v_task.mistake_id, v_task.attempt_id, v_task.course_id, v_task.lesson_id);
  return p_id;
end $$;

create function app.save_revision_task(p_id uuid, p_version integer, p_title text, p_due_on date, p_done boolean) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.current_person();
  v_task app.revision_tasks;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('revision:' || v_person, 0));
  select * into v_task from app.revision_tasks where person_id = v_person and id = p_id for update;
  if not found then raise exception 'no such task' using errcode = 'DS404'; end if;
  if v_task.version = p_version + 1 and (v_task.title, v_task.due_on, v_task.is_done) is not distinct from (p_title, p_due_on, p_done) then return; end if;
  if v_task.version <> p_version or (not p_done and exists (
    select from app.revision_tasks where mistake_id = v_task.mistake_id and not is_done and id <> p_id
  )) then
    raise exception 'changed since, or another is open' using errcode = 'DS409';
  end if;
  update app.revision_tasks set title = p_title, due_on = p_due_on, is_done = p_done, version = version + 1 where person_id = v_person and id = p_id;
end $$;

create function app.delete_revision_task(p_id uuid) returns void
  language sql security definer set search_path = ''
  begin atomic
    delete from app.revision_tasks where person_id = app.current_person() and id = p_id;
  end;

-- ---- Flashcards ----

create view app.my_flashcards with (security_barrier) as
  select id, version, front, back, subject, topic, note_id, box, to_char(due_on, 'YYYY-MM-DD') as due_on, last_rating, created_at,
    due_on <= app.today_in_hong_kong() as is_due, due_on - date '2000-01-01' as rank,
    lower(concat_ws(' ', front, back, topic)) as search_text
  from app.flashcards where person_id = (select app.current_person());

create function app.check_card_subject(p_subject text) returns void
  language plpgsql stable security definer set search_path = ''
as $$
begin
  if p_subject is not null and not exists (select from app.subjects where key = p_subject) then
    perform app.refuse_fields(jsonb_build_array(app.field('subject', 'INVALID_FORMAT')));
  end if;
end $$;

create function app.create_flashcard(p_id uuid, p_front text, p_back text, p_subject text, p_topic text, p_note uuid, p_most integer) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.current_person();
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('flashcards:' || v_person, 0));
  if exists (select from app.flashcards where person_id = v_person and id = p_id) then
    -- Changed or rated since, or the same. Otherwise two cards have one identifier, and neither may be lost quietly.
    if exists (select from app.flashcards where person_id = v_person and id = p_id
      and (version > 1 or (front, back, subject, topic) is not distinct from (p_front, p_back, p_subject, p_topic))) then return; end if;
    raise exception 'another card has this identifier' using errcode = 'DS409';
  end if;
  if p_note is not null and not exists (select from app.notes where person_id = v_person and id = p_note) then
    raise exception 'no such note' using errcode = 'DS404';
  end if;
  perform app.check_card_subject(p_subject);
  if (select count(*) from app.flashcards where person_id = v_person) >= p_most then raise exception 'too many' using errcode = 'DS403'; end if;
  insert into app.flashcards (person_id, id, front, back, subject, topic, note_id, due_on)
    values (v_person, p_id, p_front, p_back, p_subject, p_topic, p_note, app.today_in_hong_kong());
end $$;

create function app.save_flashcard(p_id uuid, p_version integer, p_front text, p_back text, p_subject text, p_topic text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_card app.flashcards;
begin
  select * into v_card from app.flashcards where person_id = app.current_person() and id = p_id for update;
  if not found then raise exception 'no such card' using errcode = 'DS404'; end if;
  if v_card.version = p_version + 1 and (v_card.front, v_card.back, v_card.subject, v_card.topic) is not distinct from (p_front, p_back, p_subject, p_topic) then
    return;
  end if;
  if v_card.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  perform app.check_card_subject(p_subject);
  update app.flashcards set front = p_front, back = p_back, subject = p_subject, topic = p_topic, version = version + 1
    where person_id = v_card.person_id and id = p_id;
end $$;

-- `p_days` are the days until a card returns, by its box from 0.
create function app.rate_flashcard(p_id uuid, p_version integer, p_rating text, p_days integer[]) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_card app.flashcards;
  v_box integer;
begin
  select * into v_card from app.flashcards where person_id = app.current_person() and id = p_id for update;
  if not found then raise exception 'no such card' using errcode = 'DS404'; end if;
  if v_card.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  v_box := case p_rating when 'again' then 0 when 'hard' then greatest(v_card.box, 1)
    when 'good' then least(v_card.box + 1, cardinality(p_days) - 1) when 'easy' then least(v_card.box + 2, cardinality(p_days) - 1) end;
  update app.flashcards set box = v_box, due_on = app.today_in_hong_kong() + p_days[v_box + 1], last_rating = p_rating, version = version + 1
    where person_id = v_card.person_id and id = p_id;
end $$;

create function app.delete_flashcard(p_id uuid) returns void
  language sql security definer set search_path = ''
  begin atomic
    delete from app.flashcards where person_id = app.current_person() and id = p_id;
  end;

grant execute on function app.show_mistakes, app.save_mistake, app.start_mistakes, app.create_revision_task, app.save_revision_task,
  app.delete_revision_task, app.create_flashcard, app.save_flashcard, app.rate_flashcard, app.delete_flashcard to dse_request;
-- For the lists. It gives only what belongs to the current person.
grant execute on function app.open_mistakes, app.today_in_hong_kong to dse_request;
grant select on app.my_revision_tasks, app.my_flashcards to dse_request;
