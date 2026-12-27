-- Attempts, answers, marks and results. An answer key leaves the database only for an attempt that was submitted:
-- a paper is built from the parts that a student may see, never by taking something away.
-- No timer ends an attempt. Whoever looks at one after its end submits it first, under a lock, once.

create table app.attempts (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references identity.users on delete restrict,
  source text not null check (source in ('test', 'practice', 'mistakes')),
  test_id uuid,
  test_number integer,
  title jsonb not null,
  marked_by text not null check (marked_by in ('self', 'staff')),
  extra_percent integer not null check (extra_percent in (0, 25, 50)),
  started_at timestamptz(3) not null default clock_timestamp(),
  -- Null for no limit.
  ends_at timestamptz(3) check (ends_at > started_at),
  submitted_at timestamptz(3),
  ended_by_time boolean not null default false,
  -- Of the parts that the server or staff mark, and of those that the student marks. Fixed at the start.
  out_of integer not null check (out_of >= 0),
  self_out_of integer not null check (self_out_of >= 0),
  marks numeric(8, 2),
  -- The marks before an answer key was corrected, the last time that it changed them.
  marks_before numeric(8, 2),
  corrected_at timestamptz(3),
  foreign key (test_id, test_number) references app.item_versions (item_id, number),
  check ((source = 'test') = (test_id is not null) and (test_id is null) = (test_number is null)),
  check ((submitted_at is null) = (marks is null) and (marks_before is null) = (corrected_at is null)),
  check (submitted_at is not null or not ended_by_time)
);
create index on app.attempts (person_id, started_at desc, id desc);
create unique index one_open_attempt on app.attempts (person_id, test_id) where submitted_at is null;
create index on app.attempts (person_id, ends_at) where submitted_at is null;
create index on app.attempts (test_id, person_id);
alter table app.attempts enable row level security;
create trigger fixed after update on app.attempts for each row execute function
  app.keep_unchanged('submitted_at', 'ended_by_time', 'marks', 'marks_before', 'corrected_at');

create function app.check_attempt_step() returns trigger
  language plpgsql set search_path = ''
as $$
begin
  if old.submitted_at is not null and (new.submitted_at, new.ended_by_time) is distinct from (old.submitted_at, old.ended_by_time) then
    raise exception 'submitted once' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger step before update on app.attempts for each row execute function app.check_attempt_step();

-- The paper, fixed at the start.
create table app.attempt_questions (
  attempt_id uuid not null references app.attempts on delete cascade,
  position integer not null check (position > 0),
  question_id uuid not null,
  number integer not null,
  -- Where the student found it. The attempt opens only while all of its courses do.
  course_id uuid not null references app.courses,
  test_id uuid references app.course_items,
  primary key (attempt_id, position),
  unique (attempt_id, question_id),
  foreign key (question_id, number) references app.question_versions
);
create index on app.attempt_questions (question_id, number);
create index on app.attempt_questions (course_id);
alter table app.attempt_questions enable row level security;
create trigger fixed after update on app.attempt_questions for each row execute function app.keep_unchanged();

create table app.attempt_answers (
  attempt_id uuid not null references app.attempts on delete cascade,
  part_id uuid not null references app.question_parts,
  answer jsonb,
  is_flagged boolean not null default false,
  revision integer not null default 0 check (revision >= 0),
  -- For the student's own information.
  seconds integer not null default 0 check (seconds >= 0),
  saved_at timestamptz(3) not null default clock_timestamp(),
  -- From here on, set when the attempt is submitted.
  outcome text check (outcome in ('right', 'wrong', 'unanswered', 'waiting', 'marked', 'notMarked')),
  marks numeric(6, 2) check (marks >= 0),
  self_marks numeric(6, 2) check (self_marks >= 0),
  -- The version whose answer key was used.
  marked_with integer,
  primary key (attempt_id, part_id)
);
create index on app.attempt_answers (part_id);
alter table app.attempt_answers enable row level security;

create function app.check_answer_step() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  if (new.answer, new.is_flagged, new.revision, new.seconds) is distinct from (old.answer, old.is_flagged, old.revision, old.seconds)
    and (select submitted_at is not null from app.attempts where id = old.attempt_id) then
    raise exception 'a submitted answer does not change' using errcode = '23514';
  end if;
  if (new.attempt_id, new.part_id) <> (old.attempt_id, old.part_id) then raise exception 'another part' using errcode = '23514'; end if;
  return new;
end $$;
create trigger step before update on app.attempt_answers for each row execute function app.check_answer_step();

-- ---- Small questions ----

-- Before this moment nothing ends by itself, so that an answer on its way still counts. Nobody has confirmed the 10 seconds.
create function app.is_over(p_ends_at timestamptz) returns boolean
  language sql stable
  return coalesce(clock_timestamp() >= p_ends_at + interval '10 seconds', false);

create function app.iso(p_at timestamptz) returns text
  language sql immutable
  return to_char(p_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');

create function app.words_in(p_piece jsonb, p_language text) returns jsonb
  language sql immutable
  return case when app.has_words(p_piece, p_language) then p_piece -> p_language else '[]' end;

-- The page's language if the question has it, and otherwise the other one.
create function app.language_for(p_content jsonb, p_locale text) returns text
  language sql immutable
  return case when p_locale = any (app.languages_of(p_content)) then p_locale else (app.languages_of(p_content))[1] end;

-- What a student typed, as a number, or null. It reads full-width digits, commas between thousands, and each kind of minus.
create function app.read_number(p_typed text) returns numeric
  language plpgsql immutable set search_path = ''
as $$
declare
  v_text text := regexp_replace(translate(normalize(p_typed, NFKC), '−–—﹣', '----'), '\s', '', 'g');
begin
  if v_text ~ '^[+-]?\d{1,3}(,\d{3})+(\.\d*)?$' then v_text := replace(v_text, ',', ''); end if;
  if v_text !~ '^[+-]?(\d+\.?\d*|\.\d+)$' then return null; end if;
  return v_text::numeric;
end $$;

-- May the current person open everything in this attempt?
create function app.can_open_attempt(p_attempt uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select bool_and(app.has_course_access(courses.course_id))
    from (select distinct course_id from app.attempt_questions where attempt_id = p_attempt) courses;
  end;

-- ---- The paper ----

-- Every part of an attempt with its answer key: the one that repaired it, if any. For functions only.
create function app.parts_of_attempt(p_attempt uuid) returns table (
  question_place integer, question_id uuid, number integer, course_id uuid, test_id uuid, content jsonb,
  place integer, part_id uuid, part jsonb, answer_key jsonb, key_number integer
)
  language sql stable security definer set search_path = '' set jit = off
  begin atomic
    select questions.position, questions.question_id, questions.number, questions.course_id, questions.test_id, versions.content,
      part.place::integer, (part.value ->> 'id')::uuid, part.value, answers.content -> 'parts' -> (part.place - 1)::integer, answers.number
    from app.attempt_questions questions
    join app.question_versions versions on versions.question_id = questions.question_id and versions.number = questions.number
    join app.question_versions answers on answers.question_id = questions.question_id and answers.number = coalesce(versions.corrected_by, versions.number)
    cross join lateral jsonb_array_elements(versions.content -> 'parts') with ordinality as part (value, place)
    where questions.attempt_id = p_attempt;
  end;

-- One part as a student sees it before the result. It names each thing that goes in. Of the answer key it tells only
-- whether there is more than one right option.
create function app.paper_part(p_part jsonb, p_key jsonb, p_language text) returns jsonb
  language sql immutable
  begin atomic
    select jsonb_build_object('id', p_part -> 'id', 'kind', p_part -> 'kind', 'marks', p_part -> 'marks', 'prompt', app.words_in(p_part -> 'prompt', p_language))
      || case p_part ->> 'kind'
        when 'choice' then jsonb_build_object(
          'options', (
            select jsonb_agg(jsonb_build_object('id', value -> 'id', 'content', app.words_in(value -> 'content', p_language)) order by place)
            from jsonb_array_elements(p_part -> 'options') with ordinality as option (value, place)
          ),
          'chooseMany', jsonb_array_length(p_key -> 'correctIds') > 1
        )
        when 'number' then jsonb_build_object('unit', p_part -> 'unit')
        else jsonb_build_object('canAttach', p_part -> 'canAttach')
      end;
  end;

-- ---- Marking ----

create function app.is_answered(p_answer jsonb) returns boolean
  language sql immutable
  return coalesce(case p_answer ->> 'kind'
    when 'choice' then jsonb_array_length(p_answer -> 'optionIds') > 0
    when 'number' then true
    when 'written' then p_answer ->> 'text' ~ '\S' or jsonb_array_length(p_answer -> 'fileIds') > 0
  end, false);

-- For `choice`, exactly the right options. For `number`, a difference up to the tolerance, in exact numbers.
create function app.is_right(p_key jsonb, p_answer jsonb) returns boolean
  language sql immutable
  return case p_key ->> 'kind'
    when 'choice' then p_answer -> 'optionIds' @> (p_key -> 'correctIds') and p_key -> 'correctIds' @> (p_answer -> 'optionIds')
    when 'number' then abs(app.read_number(p_answer ->> 'typed') - (p_key ->> 'answer')::numeric) <= (p_key ->> 'tolerance')::numeric
  end;

-- Marks every part of an attempt with the answer keys of now, and returns the sum. The caller holds the attempt's lock.
create function app.mark_answers(p_attempt uuid, p_marked_by text) returns numeric
  language plpgsql security definer set search_path = '' set jit = off
as $$
begin
  -- A correction at the same moment waits for this, or this for the correction.
  perform from app.question_versions versions join app.attempt_questions questions
      on questions.question_id = versions.question_id and questions.number = versions.number
    where questions.attempt_id = p_attempt order by versions.question_id, versions.number for share of versions;
  insert into app.attempt_answers as answers (attempt_id, part_id, outcome, marks, marked_with)
    select p_attempt, parts.part_id, marked.outcome, case when marked.outcome = 'right' then (parts.part ->> 'marks')::numeric
        when marked.outcome in ('wrong', 'unanswered') and parts.part ->> 'kind' <> 'written' then 0 end, parts.key_number
      from app.parts_of_attempt(p_attempt) parts
      left join app.attempt_answers known on known.attempt_id = p_attempt and known.part_id = parts.part_id
      cross join lateral (select case
        when not app.is_answered(known.answer) then 'unanswered'
        when parts.part ->> 'kind' = 'written' then case p_marked_by when 'staff' then 'waiting' else 'notMarked' end
        when app.is_right(parts.answer_key, known.answer) then 'right'
        else 'wrong'
      end as outcome) marked
    on conflict (attempt_id, part_id) do update
      set outcome = excluded.outcome, marks = excluded.marks, marked_with = excluded.marked_with
      -- What a person decided stays.
      where answers.outcome is distinct from 'marked';
  return (select coalesce(sum(marks), 0) from app.attempt_answers where attempt_id = p_attempt);
end $$;

-- What else follows from the marks of an attempt. The Mistake Book fills it.
create function app.after_marking(p_attempt uuid) returns void
  language sql security definer set search_path = ''
  begin atomic
    select null::void;
  end;

-- Submits an attempt that is locked and still open.
create function app.finish_attempt(p_attempt uuid, p_by_time boolean) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_marks numeric := app.mark_answers(p_attempt, (select marked_by from app.attempts where id = p_attempt));
begin
  update app.attempts
    set submitted_at = case when p_by_time then ends_at else clock_timestamp() end, ended_by_time = p_by_time, marks = v_marks
    where id = p_attempt;
  perform app.after_marking(p_attempt);
end $$;

-- Submits every attempt of the current person whose time is over. Everything that shows attempts asks this first.
create function app.end_attempts() returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_attempt uuid;
begin
  for v_attempt in
    select id from app.attempts where person_id = app.current_person() and submitted_at is null and app.is_over(ends_at) order by id
  loop
    perform from app.attempts where id = v_attempt and submitted_at is null for update;
    if found then perform app.finish_attempt(v_attempt, true); end if;
  end loop;
end $$;

-- ---- Starting ----

-- `p_questions` is `[{"id", "number", "courseId", "testId"}]`, in the order of the paper.
create function app.add_attempt(
  p_source text, p_test uuid, p_number integer, p_title jsonb, p_marked_by text, p_minutes integer, p_extra integer, p_questions jsonb
) returns uuid
  language plpgsql security definer set search_path = '' set jit = off
as $$
declare
  v_id uuid;
  v_now timestamptz(3) := clock_timestamp();
begin
  insert into app.attempts (person_id, source, test_id, test_number, title, marked_by, extra_percent, started_at, ends_at, out_of, self_out_of)
    select app.current_person(), p_source, p_test, p_number, p_title, p_marked_by, case when p_minutes is null then 0 else p_extra end,
      v_now, v_now + p_minutes * (100 + p_extra) * interval '0.6 seconds',
      coalesce(sum(parts.marks) filter (where not parts.is_self), 0), coalesce(sum(parts.marks) filter (where parts.is_self), 0)
    from (
      select (part.value ->> 'marks')::integer as marks, part.value ->> 'kind' = 'written' and p_marked_by = 'self' as is_self
      from jsonb_array_elements(p_questions) named
      join app.question_versions versions on versions.question_id = (named.value ->> 'id')::uuid and versions.number = (named.value ->> 'number')::integer
      cross join lateral jsonb_array_elements(versions.content -> 'parts') part
    ) parts
    returning id into v_id;
  insert into app.attempt_questions (attempt_id, position, question_id, number, course_id, test_id)
    select v_id, named.place, (named.value ->> 'id')::uuid, (named.value ->> 'number')::integer, (named.value ->> 'courseId')::uuid, (named.value ->> 'testId')::uuid
    from jsonb_array_elements(p_questions) with ordinality as named (value, place);
  return v_id;
end $$;

-- The tests that the current person can start now, in the version that their course names.
create function app.open_tests() returns table (course_id uuid, course_title jsonb, id uuid, number integer, content jsonb, finished_at timestamptz)
  language sql stable security definer set search_path = '' set jit = off
  begin atomic
    select distinct materials.course_id, courses.content -> 'title', materials.item_id, materials.item_number, versions.content, versions.finished_at
    from app.course_materials materials
    join app.course_versions courses on courses.course_id = materials.course_id and courses.number = materials.number
    join app.item_versions versions on versions.item_id = materials.item_id and versions.number = materials.item_number
    where materials.kind = 'test' and materials.number = app.seen_version(materials.course_id)
      and materials.course_id in (select mine.course_id from app.my_courses mine where mine.state = 'active');
  end;

create function app.start_test(p_test uuid, p_extra integer) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.current_person();
  v_test record;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('attempts:' || v_person, 0));
  perform app.end_attempts();
  select * into v_test from app.open_tests() where id = p_test;
  if not found then raise exception 'no such test' using errcode = 'DS404'; end if;
  if exists (select from app.attempts where person_id = v_person and test_id = p_test and submitted_at is null) then
    raise exception 'one is open' using errcode = 'DS409';
  end if;
  if (select count(*) from app.attempts where person_id = v_person and test_id = p_test) >= (v_test.content ->> 'attempts')::integer then
    raise exception 'none are left' using errcode = 'DS403';
  end if;
  return app.add_attempt('test', p_test, v_test.number, v_test.content -> 'title', v_test.content ->> 'writtenMarkedBy',
    (v_test.content ->> 'minutes')::integer, p_extra, (
      select jsonb_agg(jsonb_build_object('id', question_id, 'number', question_number, 'courseId', v_test.course_id, 'testId', p_test)
        order by case when (v_test.content ->> 'shuffle')::boolean then random() else position end)
      from app.test_questions where test_id = p_test and test_number = v_test.number
    ));
end $$;

-- The questions of the practice tests in the current person's open courses, each once, in its newest version there.
create function app.practice_questions() returns table (id uuid, number integer, course_id uuid, test_id uuid, subject text, topic text, difficulty text)
  language sql stable security definer set search_path = '' set jit = off
  begin atomic
    select distinct on (named.question_id) named.question_id, named.question_number, tests.course_id, tests.id,
      versions.content ->> 'subject', versions.content ->> 'topic', versions.content ->> 'difficulty'
    from app.open_tests() tests
    join app.test_questions named on named.test_id = tests.id and named.test_number = tests.number
    join app.question_versions versions on versions.question_id = named.question_id and versions.number = named.question_number
    where tests.content ->> 'kind' = 'practice'
    order by named.question_id, named.question_number desc, tests.course_id, tests.id;
  end;

create view app.my_practice_topics with (security_barrier) as
  select questions.subject, subjects.name_en, subjects.name_zh, questions.topic, count(*)::integer as questions
  from app.practice_questions() questions join app.subjects on subjects.key = questions.subject
  group by questions.subject, subjects.name_en, subjects.name_zh, questions.topic;

-- No topic means all of them, and no difficulty means any.
create function app.start_practice(p_subject text, p_topics text[], p_difficulty text, p_count integer) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_questions jsonb := (
    select jsonb_agg(jsonb_build_object('id', id, 'number', number, 'courseId', course_id, 'testId', test_id)) from (
      select * from app.practice_questions()
      where subject = p_subject and (p_topics = '{}' or topic = any (p_topics)) and (p_difficulty is null or difficulty = p_difficulty)
      order by random() limit p_count
    ) chosen
  );
begin
  if v_questions is null then raise exception 'no such questions' using errcode = 'DS404'; end if;
  return app.add_attempt('practice', null, null, (
    select jsonb_build_object('en', 'Practice: ' || name_en, 'zh-HK', '練習：' || name_zh) from app.subjects where key = p_subject
  ), 'self', null, 0, v_questions);
end $$;

-- ---- An open attempt ----

-- The attempt of the current person, locked. Not found unless they can open all of it.
create function app.lock_attempt(p_attempt uuid) returns app.attempts
  language plpgsql security definer set search_path = ''
as $$
declare
  v_attempt app.attempts;
begin
  select * into v_attempt from app.attempts where id = p_attempt and person_id = app.current_person() for update;
  if not found or not app.can_open_attempt(p_attempt) then raise exception 'no such attempt' using errcode = 'DS404'; end if;
  return v_attempt;
end $$;

-- The paper with the student's answers, and nothing else.
create function app.attempt_paper(p_attempt uuid, p_locale text) returns jsonb
  language plpgsql stable security definer set search_path = '' set jit = off
as $$
declare
  v_attempt app.attempts;
begin
  select * into v_attempt from app.attempts where id = p_attempt and person_id = app.current_person();
  if not found or not app.can_open_attempt(p_attempt) then raise exception 'no such attempt' using errcode = 'DS404'; end if;
  if v_attempt.submitted_at is not null then raise exception 'submitted' using errcode = 'DS409'; end if;
  return jsonb_build_object(
    'id', p_attempt, 'title', v_attempt.title -> p_locale, 'state', 'open', 'startedAt', app.iso(v_attempt.started_at),
    'now', app.iso(clock_timestamp()), 'endsAt', app.iso(v_attempt.ends_at), 'extraPercent', v_attempt.extra_percent,
    'instructions', (
      select coalesce(content -> 'instructions' ->> p_locale, content -> 'instructions' ->> 'en', content -> 'instructions' ->> 'zh-HK')
      from app.item_versions where item_id = v_attempt.test_id and number = v_attempt.test_number
    ),
    'questions', (
      select jsonb_agg(questions.paper order by questions.place) from (
        select parts.question_place as place, jsonb_build_object(
          'id', parts.question_id, 'language', language.name, 'stem', app.words_in(parts.content -> 'stem', language.name),
          'parts', jsonb_agg(jsonb_build_object(
            'part', app.paper_part(parts.part, parts.answer_key, language.name), 'answer', answers.answer,
            'isFlagged', coalesce(answers.is_flagged, false), 'revision', coalesce(answers.revision, 0)
          ) order by parts.place)
        ) as paper
        from app.parts_of_attempt(p_attempt) parts
        cross join lateral (select app.language_for(parts.content, p_locale) as name) language
        left join app.attempt_answers answers on answers.attempt_id = p_attempt and answers.part_id = parts.part_id
        group by parts.question_place, parts.question_id, parts.content, language.name
      ) questions
    )
  );
end $$;

create function app.save_answer(p_attempt uuid, p_part uuid, p_revision integer, p_answer jsonb, p_flagged boolean, p_seconds integer) returns jsonb
  language plpgsql security definer set search_path = ''
as $$
declare
  v_attempt app.attempts := app.lock_attempt(p_attempt);
  v_part jsonb;
  v_answer app.attempt_answers;
  v_files jsonb;
  v_refused uuid[];
begin
  select part into v_part from app.parts_of_attempt(p_attempt) where part_id = p_part;
  if not found then raise exception 'no such part' using errcode = 'DS404'; end if;
  -- After the end this is always the reply, whoever submitted it and when.
  if app.is_over(v_attempt.ends_at) then raise exception 'the time is over' using errcode = 'DS403'; end if;
  if v_attempt.submitted_at is not null then raise exception 'submitted' using errcode = 'DS409'; end if;

  select * into v_answer from app.attempt_answers where attempt_id = p_attempt and part_id = p_part;
  -- The same save once more, because its reply was lost.
  if found and v_answer.revision = p_revision + 1 and (v_answer.answer, v_answer.is_flagged) is not distinct from (p_answer, p_flagged) then
    return jsonb_build_object('partId', p_part, 'answer', v_answer.answer, 'isFlagged', v_answer.is_flagged, 'revision', v_answer.revision,
      'savedAt', app.iso(v_answer.saved_at));
  end if;
  if coalesce(v_answer.revision, 0) <> p_revision then raise exception 'changed since' using errcode = 'DS409'; end if;

  if p_answer is not null then
    if p_answer ->> 'kind' <> v_part ->> 'kind' then perform app.refuse_fields(jsonb_build_array(app.field('answer.kind', 'INVALID_FORMAT'))); end if;
    if p_answer ->> 'kind' = 'choice' and exists (
      select from jsonb_array_elements_text(p_answer -> 'optionIds') chosen (id)
      where not exists (select from jsonb_array_elements(v_part -> 'options') option where option.value ->> 'id' = chosen.id)
    ) then
      perform app.refuse_fields(jsonb_build_array(app.field('answer.optionIds', 'INVALID_FORMAT')));
    end if;
    if p_answer ->> 'kind' = 'number' and app.read_number(p_answer ->> 'typed') is null then
      perform app.refuse_fields(jsonb_build_array(app.field('answer.typed', 'INVALID_FORMAT')));
    end if;
    if p_answer ->> 'kind' = 'written' and p_answer -> 'fileIds' <> '[]' and not (v_part ->> 'canAttach')::boolean then
      perform app.refuse_fields(jsonb_build_array(app.field('answer.fileIds', 'INVALID_FORMAT')));
    end if;
  end if;

  insert into app.attempt_answers as answers (attempt_id, part_id, answer, is_flagged, revision, seconds)
    values (p_attempt, p_part, p_answer, p_flagged, 1, p_seconds)
    on conflict (attempt_id, part_id) do update set answer = excluded.answer, is_flagged = excluded.is_flagged,
      revision = answers.revision + 1, seconds = least(answers.seconds::bigint + p_seconds, 1000000)::integer, saved_at = excluded.saved_at
    returning * into v_answer;

  if v_part ->> 'kind' = 'written' and (v_part ->> 'canAttach')::boolean then
    select coalesce(jsonb_agg(distinct jsonb_build_object('id', files.id, 'purpose', 'studentWork')), '[]') into v_files
      from app.attempt_answers answers cross join lateral jsonb_array_elements_text(answers.answer -> 'fileIds') files (id)
      where answers.attempt_id = p_attempt and answers.answer ->> 'kind' = 'written';
    v_refused := app.use_files('attempt', p_attempt, 0, v_files);
    if v_refused <> '{}' then perform app.refuse_fields(jsonb_build_array(app.field('answer.fileIds', 'INVALID_FORMAT'))); end if;
  end if;
  return jsonb_build_object('partId', p_part, 'answer', v_answer.answer, 'isFlagged', v_answer.is_flagged, 'revision', v_answer.revision,
    'savedAt', app.iso(v_answer.saved_at));
end $$;

-- Once. A second request finds it submitted, and the result is the same.
create function app.submit_attempt(p_attempt uuid) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_attempt app.attempts := app.lock_attempt(p_attempt);
begin
  if v_attempt.submitted_at is null then perform app.finish_attempt(p_attempt, app.is_over(v_attempt.ends_at)); end if;
end $$;

-- ---- A result ----

-- One part with everything a student may see after submitting.
create function app.result_part(p_part jsonb, p_key jsonb, p_language text, p_answer app.attempt_answers) returns jsonb
  language sql immutable
  begin atomic
    select jsonb_build_object(
      'id', p_part -> 'id', 'part', app.paper_part(p_part, p_key, p_language), 'answer', p_answer.answer,
      'outcome', case when p_answer.self_marks is not null then 'selfMarked' else p_answer.outcome end,
      'marks', coalesce(p_answer.self_marks, p_answer.marks),
      'right', case p_part ->> 'kind'
        when 'choice' then jsonb_build_object('optionIds', p_key -> 'correctIds', 'value', null)
        when 'number' then jsonb_build_object('optionIds', '[]'::jsonb, 'value', p_key -> 'answer')
      end,
      'explanation', app.words_in(p_key -> 'explanation', p_language),
      'guide', case when p_part ->> 'kind' = 'written' then app.words_in(p_key -> 'guide', p_language) end,
      'comment', null, 'seconds', p_answer.seconds
    );
  end;

-- The first lesson of the course, as the student sees it now, that has this test.
create function app.lesson_of_test(p_course uuid, p_test uuid, p_locale text) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    select jsonb_build_object('courseId', p_course, 'lessonId', lessons.id, 'title', lessons.title -> p_locale)
    from app.course_materials materials
    join app.course_versions versions on versions.course_id = materials.course_id and versions.number = materials.number
    cross join lateral app.lessons_of(versions.content) lessons
    where materials.course_id = p_course and materials.item_id = p_test and materials.number = app.seen_version(p_course) and lessons.id = materials.lesson_id
    order by materials.lesson_position limit 1;
  end;

create function app.attempt_result(p_attempt uuid, p_locale text) returns jsonb
  language plpgsql stable security definer set search_path = '' set jit = off
as $$
declare
  v_attempt app.attempts;
  v_test record;
begin
  select * into v_attempt from app.attempts where id = p_attempt and person_id = app.current_person();
  if not found or not app.can_open_attempt(p_attempt) then raise exception 'no such attempt' using errcode = 'DS404'; end if;
  if v_attempt.submitted_at is null then raise exception 'still open' using errcode = 'DS409'; end if;
  select * into v_test from app.open_tests() where id = v_attempt.test_id;
  return (
    with parts as (
      select found.*, language.name as language, answers.marks, answers.outcome,
        found.part ->> 'kind' = 'written' and v_attempt.marked_by = 'self' as is_self, answers.self_marks,
        app.result_part(found.part, found.answer_key, language.name, answers) as result
      from app.parts_of_attempt(p_attempt) found
      join app.attempt_answers answers on answers.attempt_id = p_attempt and answers.part_id = found.part_id
      cross join lateral (select app.language_for(found.content, p_locale) as name) language
    )
    select jsonb_build_object(
      'attemptId', p_attempt, 'testId', v_attempt.test_id, 'title', v_attempt.title -> p_locale,
      'state', case when bool_or(parts.outcome = 'waiting') then 'provisional' else 'final' end,
      'submittedAt', app.iso(v_attempt.submitted_at), 'endedByTime', v_attempt.ended_by_time, 'extraPercent', v_attempt.extra_percent,
      'marks', v_attempt.marks, 'outOf', v_attempt.out_of,
      'selfMarks', coalesce(sum(parts.self_marks), 0), 'selfOutOf', v_attempt.self_out_of,
      'correction', case when v_attempt.corrected_at is not null then
        jsonb_build_object('at', app.iso(v_attempt.corrected_at), 'marksBefore', v_attempt.marks_before) end,
      'topics', (
        select coalesce(jsonb_agg(jsonb_build_object('topic', topics.topic, 'marks', topics.marks, 'outOf', topics.out_of) order by topics.place), '[]')
        from (
          select content ->> 'topic' as topic, coalesce(sum(marks), 0) as marks, sum((part ->> 'marks')::integer) as out_of, min(question_place) as place
          from parts where not is_self group by 1
        ) topics
      ),
      'questions', (
        select jsonb_agg(questions.result order by questions.place) from (
          select question_place as place, jsonb_build_object(
            'id', question_id, 'language', language, 'topic', content -> 'topic', 'stem', app.words_in(content -> 'stem', language),
            'lesson', app.lesson_of_test(course_id, test_id, p_locale), 'parts', jsonb_agg(result order by place)
          ) as result
          from parts group by question_place, question_id, language, content, course_id, test_id
        ) questions
      ),
      'canRetry', v_test.id is not null and not exists (
        select from app.attempts where person_id = v_attempt.person_id and test_id = v_attempt.test_id and submitted_at is null
      ) and (v_test.content ->> 'attempts' is null or (v_test.content ->> 'attempts')::integer > (
        select count(*) from app.attempts where person_id = v_attempt.person_id and test_id = v_attempt.test_id
      ))
    ) from parts
  );
end $$;

-- The student's own marks for a written answer, against the marking scheme. They are counted apart.
create function app.mark_own_answer(p_attempt uuid, p_part uuid, p_marks numeric) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_attempt app.attempts := app.lock_attempt(p_attempt);
  v_part jsonb;
begin
  select part into v_part from app.parts_of_attempt(p_attempt) where part_id = p_part;
  if not found then raise exception 'no such part' using errcode = 'DS404'; end if;
  if v_attempt.submitted_at is null or v_attempt.marked_by <> 'self' or v_part ->> 'kind' <> 'written' then
    raise exception 'not marked by the student' using errcode = 'DS403';
  end if;
  if p_marks > (v_part ->> 'marks')::numeric then perform app.refuse_fields(jsonb_build_array(app.field('marks', 'INVALID_FORMAT'))); end if;
  update app.attempt_answers set self_marks = p_marks where attempt_id = p_attempt and part_id = p_part;
end $$;

-- ---- Lists ----

create view app.my_attempts with (security_barrier) as
  select id, test_id, title, started_at, ends_at, submitted_at, marks, out_of,
    case when submitted_at is null then 'open'
      when exists (select from app.attempt_answers where attempt_id = attempts.id and outcome = 'waiting') then 'provisional' else 'final' end as state
  from app.attempts where person_id = (select app.current_person());

create view app.my_tests with (security_barrier) as
  select tests.id, tests.course_id, tests.course_title, tests.content -> 'title' as title, tests.content ->> 'kind' as kind,
    (tests.content ->> 'minutes')::integer as minutes, jsonb_array_length(tests.content -> 'questions') as questions, tests.finished_at,
    app.marks_of_test(tests.content) as marks,
    -- Null without a limit, which `greatest` alone would turn into 0.
    case when tests.content ->> 'attempts' is not null then
      greatest(0, (tests.content ->> 'attempts')::integer - (select count(*)::integer from app.my_attempts mine where mine.test_id = tests.id))
    end as attempts_left,
    (select mine.id from app.my_attempts mine where mine.test_id = tests.id and mine.submitted_at is null) as open_attempt_id,
    (select mine.id from app.my_attempts mine where mine.test_id = tests.id and mine.submitted_at is not null order by mine.submitted_at desc, mine.id limit 1) as last_attempt_id
  from app.open_tests() tests;

create view app.my_lesson_tests with (security_barrier) as
  select materials.course_id, materials.lesson_id, materials.position, tests.id, tests.title, tests.minutes, tests.last_attempt_id
  from app.course_materials materials join app.my_tests tests on tests.id = materials.item_id and tests.course_id = materials.course_id
  where materials.kind = 'test' and materials.number = app.seen_version(materials.course_id);

-- ---- What was promised to earlier slices ----

create or replace function app.is_used_question(p_question uuid, p_number integer) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select exists (select from app.attempt_questions where question_id = p_question and number = p_number);
  end;

create or replace function app.work_used(p_person uuid, p_course uuid, p_since timestamptz) returns table (tests integer, works integer, last_at timestamptz)
  language sql stable security definer set search_path = ''
  begin atomic
    select count(*)::integer, 0, max(coalesce(submitted_at, started_at)) from app.attempts
    where person_id = p_person and started_at >= p_since
      and exists (select from app.attempt_questions where attempt_id = attempts.id and course_id = p_course);
  end;

-- The pictures of a question, for a student with an attempt that has it. Those of the answers only after submitting.
create function app.sees_question_file(p_file uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select exists (
      select from app.file_uses uses
      join app.question_versions versions on versions.question_id = uses.owner_id and uses.number in (versions.number, versions.corrected_by)
      join app.attempt_questions questions on questions.question_id = versions.question_id and questions.number = versions.number
      join app.attempts on attempts.id = questions.attempt_id
      where uses.file_id = p_file and uses.kind = 'question' and attempts.person_id = app.current_person()
        and (attempts.submitted_at is not null or not uses.is_answer) and app.can_open_attempt(attempts.id)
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
        where uses.file_id = p_file and uses.kind = 'document'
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
    ) reasons;
  end;

-- ---- After a correction ----

alter table app.notifications
  drop constraint notifications_kind_check,
  add column attempt_id uuid references app.attempts on delete cascade,
  add constraint notifications_kind_check check (
    case kind
      when 'ticketReply' then ticket_id is not null and num_nonnulls(order_id, course_id, document_id, attempt_id) = 0
      when 'enrolmentOpen' then course_id is not null and num_nonnulls(order_id, ticket_id, document_id, attempt_id) = 0
      when 'documentUpdated' then num_nulls(document_id, document_number) = 0 and num_nonnulls(order_id, ticket_id, course_id, attempt_id) = 0
      when 'resultCorrected' then attempt_id is not null and num_nonnulls(order_id, ticket_id, course_id, document_id) = 0
      else kind in ('orderPaid', 'orderUnderReview', 'orderExpired', 'refundPaid', 'refundRefused')
        and order_id is not null and num_nonnulls(ticket_id, course_id, document_id, attempt_id) = 0
    end
  );
create index on app.notifications (attempt_id) where attempt_id is not null;

-- Marks up to `p_most` submitted attempts again, for the oldest correction that is not done. Returns false when there is nothing left.
create function app.mark_again(p_most integer) returns boolean
  language plpgsql security definer set search_path = '' set jit = off
as $$
declare
  v_correction app.question_corrections;
  v_attempt app.attempts;
  v_marks numeric;
  v_count integer := 0;
begin
  select * into v_correction from app.question_corrections where done_at is null order by created_at, question_id, number limit 1 for update skip locked;
  if not found then return false; end if;
  for v_attempt in
    select attempts.* from app.attempts
    where submitted_at is not null and exists (
      select from app.attempt_questions questions
      join app.question_versions versions on versions.question_id = questions.question_id and versions.number = questions.number
      join app.question_parts parts on parts.question_id = questions.question_id
      join app.attempt_answers answers on answers.attempt_id = questions.attempt_id and answers.part_id = parts.id
      where questions.attempt_id = attempts.id and questions.question_id = v_correction.question_id
        and versions.corrected_by >= v_correction.number and answers.marked_with < v_correction.number
    )
    order by id limit p_most for update
  loop
    v_count := v_count + 1;
    v_marks := app.mark_answers(v_attempt.id, v_attempt.marked_by);
    if v_marks <> v_attempt.marks then
      update app.attempts set marks = v_marks, marks_before = v_attempt.marks, corrected_at = clock_timestamp() where id = v_attempt.id;
      insert into app.notifications (person_id, kind, attempt_id, cause_id)
        values (v_attempt.person_id, 'resultCorrected', v_attempt.id,
          pg_catalog.md5(v_attempt.id || ':' || v_correction.question_id || ':' || v_correction.number)::uuid)
        on conflict do nothing;
    end if;
    perform app.after_marking(v_attempt.id);
  end loop;
  if v_count < p_most then
    update app.question_corrections set done_at = clock_timestamp() where question_id = v_correction.question_id and number = v_correction.number;
  end if;
  return true;
end $$;

create or replace view app.my_notifications with (security_barrier) as
  select notices.id, notices.created_at, notices.read_at, notices.kind, notices.order_id, orders.number as order_number,
    notices.ticket_id, tickets.number as ticket_number, courses.slug,
    case
      when notices.document_id is not null then (
        select content -> 'title' from app.item_versions where item_id = notices.document_id and number = notices.document_number
      )
      when notices.attempt_id is not null then attempts.title
      -- The name that visitors saw last, also when the course is hidden now.
      else (
        select versions.content -> 'title' from app.course_versions versions
        where versions.course_id = notices.course_id and versions.state = 'published' and versions.public_from <= now()
        order by versions.number desc limit 1
      )
    end as title,
    notices.document_id, notices.attempt_id
  from app.notifications notices
  left join app.orders on orders.id = notices.order_id
  left join app.tickets on tickets.id = notices.ticket_id
  left join app.courses on courses.id = notices.course_id
  left join app.attempts on attempts.id = notices.attempt_id
  where notices.person_id = (select app.current_person());

-- As before, and also while a correction is not done.
create or replace function app.plan_wake(p_least interval, p_compare interval) returns integer
  language sql security definer set search_path = ''
  begin atomic
    update app.job_clock set wake_at = next.at
      from (
        select greatest(min(due.at), clock_timestamp() + p_least) as at from (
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
        ) due (at) having count(*) > 0
      ) next
      where wake_at is null or wake_at <= clock_timestamp() or wake_at > next.at
      returning ceil(extract(epoch from wake_at - clock_timestamp()))::integer;
  end;

grant execute on function app.end_attempts, app.start_test, app.start_practice, app.attempt_paper, app.save_answer, app.submit_attempt,
  app.attempt_result, app.mark_own_answer, app.can_open_attempt to dse_request;
-- For the views. Each gives only what the current person's own courses have.
grant execute on function app.open_tests, app.practice_questions to dse_request;
grant select on app.my_attempts, app.my_tests, app.my_lesson_tests, app.my_practice_topics to dse_request;
grant execute on function app.mark_again to dse_jobs;
