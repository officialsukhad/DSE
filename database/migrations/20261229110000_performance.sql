-- S08: what a student has done, counted from their records, what their tutor sees of it, and certificates.

alter table app.mistakes add column resolved_at timestamptz(3);
-- When earlier ones were resolved is not known. They count from today.
drop trigger fixed on app.mistakes;
update app.mistakes set resolved_at = clock_timestamp() where is_resolved;
alter table app.mistakes add check (is_resolved = (resolved_at is not null));
create trigger fixed after update on app.mistakes for each row execute function
  app.keep_unchanged('version', 'reason', 'note', 'is_resolved', 'resolved_at');
create function app.keep_resolved_at() returns trigger
  language plpgsql set search_path = ''
as $$
begin
  new.resolved_at := case when not new.is_resolved then null when old.is_resolved then old.resolved_at else clock_timestamp() end;
  return new;
end $$;
create trigger resolved before update on app.mistakes for each row execute function app.keep_resolved_at();

create index on app.lesson_progress (person_id, done_at) where done_at is not null;
create index on app.attempts (person_id, submitted_at) where submitted_at is not null;
create index on app.mistakes (person_id, created_at);

-- Seconds of a video that were watched for the first time, on the day when that was.
create table app.watched_days (
  person_id uuid not null references identity.users on delete restrict,
  video_id uuid not null references app.videos,
  day date not null,
  course_id uuid not null references app.courses,
  seconds integer not null check (seconds >= 0),
  primary key (person_id, video_id, day)
);
create index on app.watched_days (person_id, day);
create index on app.watched_days (course_id);
alter table app.watched_days enable row level security;
-- Until now the day was not kept. It counts on the day when the player was last heard from.
insert into app.watched_days (person_id, video_id, day, course_id, seconds)
  select watching.person_id, watching.video_id, app.day_in_hong_kong(newest.last_at), newest.course_id, app.seconds_in(watching.watched)
  from app.video_watching watching
  cross join lateral (
    select last_at, course_id from app.playbacks where person_id = watching.person_id and video_id = watching.video_id order by last_at desc, id limit 1
  ) newest
  where not isempty(watching.watched);

-- As before, and it keeps the day.
create or replace function app.report_playback(p_id uuid, p_sequence integer, p_position integer, p_parts jsonb) returns jsonb
  language plpgsql security definer set search_path = ''
as $$
declare
  v_playing app.playbacks;
  v_seconds integer;
  v_left integer;
  v_part int4range;
  v_new int4multirange := '{}';
  v_total int4multirange;
begin
  select * into v_playing from app.playbacks where id = p_id and person_id = app.current_person() for update;
  if not found or not exists (
    select from app.course_materials
    where course_id = v_playing.course_id and lesson_id = v_playing.lesson_id and item_id = v_playing.video_id
      and number = app.seen_version(course_id) and app.has_course_access(course_id)
  ) then
    raise exception 'no such playback' using errcode = 'DS404';
  end if;
  select seconds into v_seconds from app.videos where id = v_playing.video_id;
  insert into app.video_watching (person_id, video_id) values (v_playing.person_id, v_playing.video_id) on conflict do nothing;
  if v_playing.ended_at is null and p_sequence > v_playing.sequence then
    v_left := greatest(0, floor(extract(epoch from clock_timestamp() - v_playing.started_at) * 2)::integer - v_playing.played);
    for v_part in
      select unnest(coalesce(range_agg(int4range((value ->> 0)::integer, (value ->> 1)::integer)), '{}') * int4multirange(int4range(0, v_seconds)))
        from jsonb_array_elements(p_parts)
    loop
      exit when v_left = 0;
      v_part := int4range(lower(v_part), least(upper(v_part), lower(v_part) + v_left));
      v_new := v_new + int4multirange(v_part);
      v_left := v_left - (upper(v_part) - lower(v_part));
    end loop;
    update app.playbacks
      set sequence = p_sequence, last_at = clock_timestamp(), played = played + app.seconds_in(v_new), watched = watched + v_new
      where id = p_id;
    -- Only what was never watched before counts for the day.
    insert into app.watched_days as days (person_id, video_id, day, course_id, seconds)
      select v_playing.person_id, v_playing.video_id, app.today_in_hong_kong(), v_playing.course_id, app.seconds_in(v_new - watching.watched)
      from app.video_watching watching where watching.person_id = v_playing.person_id and watching.video_id = v_playing.video_id and not v_new <@ watching.watched
      on conflict (person_id, video_id, day) do update set seconds = days.seconds + excluded.seconds;
    update app.video_watching
      set watched = watched + v_new,
        -- An older tab or device never moves the place.
        resume_at = case when v_playing.rank = (
          select max(rank) from app.playbacks where person_id = v_playing.person_id and video_id = v_playing.video_id
        ) then least(p_position, v_seconds) else resume_at end
      where person_id = v_playing.person_id and video_id = v_playing.video_id;
  end if;
  select watched into v_total from app.video_watching where person_id = v_playing.person_id and video_id = v_playing.video_id;
  if app.seconds_in(v_total)::bigint * 10 >= v_seconds::bigint * 9 then
    update app.lesson_progress set done_at = clock_timestamp()
      where person_id = v_playing.person_id and lesson_id = v_playing.lesson_id and done_at is null and not is_kept_open;
  end if;
  return jsonb_build_object('watchedPercent', app.percent_of(app.seconds_in(v_total), v_seconds), 'state', (
    select case when done_at is null then 'started' else 'done' end from app.lesson_progress
    where person_id = v_playing.person_id and lesson_id = v_playing.lesson_id
  ));
end $$;

-- ---- What every figure is counted from ----

-- Parts that the server or staff marked, in final results. A result with a part that still waits for a tutor is not final,
-- and parts that the student marked are left out. S10 adds the daily game here. Null for everyone, or for every course.
create function app.marked_parts(p_person uuid, p_course uuid, p_from timestamptz, p_to timestamptz) returns table (
  person_id uuid, course_id uuid, test_id uuid, subject text, topic text, marks numeric, out_of numeric, is_answered boolean, seconds integer, at timestamptz
)
  language sql stable security definer set search_path = '' set jit = off
  begin atomic
    select attempts.person_id, questions.course_id, questions.test_id, versions.content ->> 'subject', versions.content ->> 'topic', answers.marks,
      (part.value ->> 'marks')::numeric, answers.outcome <> 'unanswered', answers.seconds, attempts.submitted_at
    from app.attempts
    join app.attempt_questions questions on questions.attempt_id = attempts.id
    join app.question_versions versions on versions.question_id = questions.question_id and versions.number = questions.number
    cross join lateral jsonb_array_elements(versions.content -> 'parts') part
    join app.attempt_answers answers on answers.attempt_id = attempts.id and answers.part_id = (part.value ->> 'id')::uuid
    where (p_person is null or attempts.person_id = p_person) and (p_course is null or questions.course_id = p_course)
      and attempts.submitted_at >= p_from and attempts.submitted_at < p_to
      and answers.marks is not null and answers.outcome in ('right', 'wrong', 'unanswered', 'marked')
      and not exists (select from app.attempt_answers waiting where waiting.attempt_id = attempts.id and waiting.outcome = 'waiting');
  end;

-- Too little to say anything is never a figure.
create function app.share(p_marks numeric, p_out_of numeric, p_count bigint, p_needed integer) returns jsonb
  language sql immutable
  return case when p_count >= p_needed and p_out_of > 0
    then jsonb_build_object('state', 'ready', 'percent', round(100 * p_marks / p_out_of, 1), 'of', p_count)
    else jsonb_build_object('state', 'insufficient', 'of', p_count, 'needed', p_needed) end;

create function app.subject_of_part(p_part uuid) returns text
  language sql stable security definer set search_path = ''
  begin atomic
    select versions.content ->> 'subject' from app.question_parts parts join app.question_versions versions on versions.question_id = parts.question_id
    where parts.id = p_part order by versions.number desc limit 1;
  end;

-- The days on which someone learned something. In one course, or in all.
create function app.active_days(p_person uuid, p_course uuid, p_from date, p_to date) returns table (person_id uuid, day date)
  language sql stable security definer set search_path = '' set jit = off
  begin atomic
    select distinct used.person_id, app.day_in_hong_kong(used.at) from (
      select person_id, opened_at from app.lesson_progress where p_course is null or course_id = p_course
      union all select person_id, last_at from app.playbacks where p_course is null or course_id = p_course
      union all select attempts.person_id, answers.saved_at from app.attempts join app.attempt_answers answers on answers.attempt_id = attempts.id
        where answers.answer is not null and (p_course is null or exists (
          select from app.attempt_questions questions where questions.attempt_id = attempts.id and questions.course_id = p_course
        ))
      union all select works.person_id, versions.submitted_at from app.work_versions versions join app.works on works.id = versions.work_id
        join app.course_items items on items.id = works.task_id where p_course is null or items.course_id = p_course
      union all select person_id, ended_at from app.study_sessions where seconds > 0 and p_course is null
    ) used (person_id, at)
    where (p_person is null or used.person_id = p_person) and used.at >= (select app.start_of_day(p_from)) and used.at < (select app.start_of_day(p_to + 1));
  end;

-- ---- A student's own figures ----

create function app.my_figures(p_from date, p_to date, p_subject text) returns jsonb
  language sql stable security definer set search_path = '' set jit = off
  begin atomic
    with period as (select app.current_person() as me, app.start_of_day(p_from) as starts, app.start_of_day(p_to + 1) as ends),
    parts as materialized (
      select marked.* from period, app.marked_parts(period.me, null, period.starts, period.ends) marked where p_subject is null or marked.subject = p_subject
    ),
    courses as materialized (
      select courses.id from app.courses
      where p_subject is null or exists (
        select from app.course_versions versions where versions.course_id = courses.id and versions.number = app.seen_version(courses.id) and versions.content ->> 'subject' = p_subject
      )
    )
    select jsonb_build_object(
      'watchedSeconds', (select coalesce(sum(seconds), 0) from app.watched_days where person_id = me and day between p_from and p_to and course_id in (select id from courses)),
      'timedSeconds', (select coalesce(sum(seconds), 0) from app.study_sessions where person_id = me and ended_at >= starts and ended_at < ends and (p_subject is null or subject = p_subject)),
      'goalMinutes', (
        select nullif(round((plans.settings ->> 'weeklyGoalMinutes')::numeric * (p_to - p_from + 1) / 7), 0) from app.study_plans plans where plans.person_id = me and p_subject is null
      ),
      'accuracy', (select app.share(sum(marks), sum(out_of), count(*), 10) from parts),
      'secondsPerAnswer', (select case when count(*) >= 10 then nullif(round((percentile_cont(0.5) within group (order by seconds))::numeric, 1), 0) end from parts where is_answered),
      'activeDays', (select count(*) from app.active_days(me, null, p_from, p_to)),
      'lessonsDone', (select count(*) from app.lesson_progress where person_id = me and done_at >= starts and done_at < ends and course_id in (select id from courses)),
      'testsDone', (
        select count(*) from app.attempts where person_id = me and source = 'test' and submitted_at >= starts and submitted_at < ends
          and (p_subject is null or exists (select from app.attempt_questions asked where asked.attempt_id = attempts.id and asked.course_id in (select id from courses)))
      ),
      'tasksSubmitted', (
        select count(*) from app.work_versions versions join app.works on works.id = versions.work_id join app.course_items items on items.id = works.task_id
        where works.person_id = me and versions.number = 1 and versions.submitted_at >= starts and versions.submitted_at < ends and items.course_id in (select id from courses)
      ),
      'mistakesAdded', (
        select count(*) from app.mistakes where person_id = me and created_at >= starts and created_at < ends and (p_subject is null or app.subject_of_part(part_id) = p_subject)
      ),
      'mistakesResolved', (
        select count(*) from app.mistakes where person_id = me and resolved_at >= starts and resolved_at < ends and (p_subject is null or app.subject_of_part(part_id) = p_subject)
      ),
      'plannedDone', (
        select count(*) from app.revision_tasks where person_id = me and is_done and due_on between p_from and least(p_to, app.today_in_hong_kong()) and (p_subject is null or subject = p_subject)
      ),
      'plannedTotal', (
        select count(*) from app.revision_tasks where person_id = me and due_on between p_from and least(p_to, app.today_in_hong_kong()) and (p_subject is null or subject = p_subject)
      )
    ) from period;
  end;

-- For each topic, from its last 20 marked parts of this time.
create function app.my_topics(p_from date, p_to date, p_subject text, p_locale text) returns jsonb
  language sql stable security definer set search_path = '' set jit = off
  begin atomic
    select coalesce(jsonb_agg(jsonb_build_object('subject', topics.subject, 'subjectName', case p_locale when 'en' then subjects.name_en else subjects.name_zh end,
        'topic', topics.topic, 'mastery', app.share(topics.marks, topics.out_of, topics.count, 5))
        order by case when topics.count >= 5 then topics.marks / nullif(topics.out_of, 0) end nulls last, topics.subject, topics.topic), '[]')
    from (
      select subject, topic, sum(marks) as marks, sum(out_of) as out_of, count(*) as count, row_number() over (order by count(*) desc, subject, topic) as place
      from (
        select marked.*, row_number() over (partition by marked.subject, marked.topic order by marked.at desc) as newest
        from app.marked_parts(app.current_person(), null, app.start_of_day(p_from), app.start_of_day(p_to + 1)) marked where p_subject is null or marked.subject = p_subject
      ) parts where newest <= 20 group by subject, topic
    ) topics
    join app.subjects on subjects.key = topics.subject where topics.place <= 200;
  end;

create function app.my_performance(p_from date, p_to date, p_subject text, p_locale text) returns jsonb
  language sql stable security definer set search_path = '' set jit = off
  begin atomic
    select app.my_figures(p_from, p_to, p_subject) || jsonb_build_object(
      'topics', app.my_topics(p_from, p_to, p_subject, p_locale),
      'courses', coalesce((
        select jsonb_agg(jsonb_build_object('courseId', course_id, 'title', title, 'lessonsDone', done, 'lessons', lessons) order by title, course_id) from (
          select lessons.course_id, lessons.course_title ->> p_locale as title, count(*) as lessons, count(*) filter (where lessons.state = 'done') as done
          from app.my_lessons(null) lessons join app.my_course_subjects subjects on subjects.course_id = lessons.course_id
          where lessons.course_state = 'active' and (p_subject is null or subjects.subject = p_subject) group by lessons.course_id, lessons.course_title order by 2, 1 limit 100
        ) courses
      ), '[]'),
      'scores', coalesce((
        select jsonb_agg(jsonb_build_object('attemptId', id, 'title', title, 'subject', subject, 'at', app.iso(submitted_at), 'percent', percent) order by submitted_at, id) from (
          select attempts.id, attempts.title ->> p_locale as title, attempts.submitted_at, round(100 * attempts.marks / attempts.out_of, 1) as percent,
            case when subjects.count = 1 then subjects.one end as subject
          from app.attempts
          cross join lateral (
            select count(distinct versions.content ->> 'subject') as count, min(versions.content ->> 'subject') as one
            from app.attempt_questions questions join app.question_versions versions on versions.question_id = questions.question_id and versions.number = questions.number
            where questions.attempt_id = attempts.id
          ) subjects
          where attempts.person_id = app.current_person() and attempts.submitted_at >= app.start_of_day(p_from) and attempts.submitted_at < app.start_of_day(p_to + 1)
            and attempts.out_of > 0 and (p_subject is null or (subjects.count = 1 and subjects.one = p_subject))
            and not exists (select from app.attempt_answers waiting where waiting.attempt_id = attempts.id and waiting.outcome = 'waiting')
          order by attempts.submitted_at desc, attempts.id desc limit 50
        ) newest
      ), '[]'),
      'targets', coalesce((
        select jsonb_agg(jsonb_build_object('subject', subjects.key, 'subjectName', case p_locale when 'en' then subjects.name_en else subjects.name_zh end,
          'target', wanted.value ->> 'target', 'accuracy', (
            select app.share(sum(marked.marks), sum(marked.out_of), count(*), 10)
            from app.marked_parts(app.current_person(), null, app.start_of_day(p_from), app.start_of_day(p_to + 1)) marked where marked.subject = subjects.key
          )) order by wanted.place)
        from app.study_plans plans, jsonb_array_elements(plans.settings -> 'subjects') with ordinality as wanted (value, place) join app.subjects on subjects.key = wanted.value ->> 'subject'
        where plans.person_id = app.current_person() and wanted.value ->> 'target' is not null and (p_subject is null or subjects.key = p_subject)
      ), '[]'),
      'openMistakes', (select count(*) from app.open_mistakes() mistakes where not mistakes.is_resolved and (p_subject is null or mistakes.subject = p_subject)),
      'missed', (select count(*) from app.my_plan_entries where is_missed and kind <> 'exam')
    );
  end;

-- A finished week or month, as it was the first time that someone looked at it three days or more after its end.
create table app.performance_periods (
  person_id uuid not null references identity.users on delete restrict,
  key text not null check (key ~ '^[0-9]{4}-(W[0-9]{2}|[0-9]{2})$'),
  figures jsonb not null,
  -- In both languages.
  topics jsonb not null,
  kept_at timestamptz(3) not null default clock_timestamp(),
  primary key (person_id, key)
);
alter table app.performance_periods enable row level security;
create trigger fixed after update on app.performance_periods for each row execute function app.keep_unchanged();

-- `{"figures", "topics", "isFinal"}`
create function app.my_period(p_key text, p_from date, p_to date) returns jsonb
  language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := app.current_person();
  v_kept app.performance_periods;
  v_figures jsonb;
  v_topics jsonb;
begin
  select * into v_kept from app.performance_periods where person_id = v_me and key = p_key;
  if found then return jsonb_build_object('figures', v_kept.figures, 'topics', v_kept.topics, 'isFinal', true); end if;
  v_figures := app.my_figures(p_from, p_to, null);
  v_topics := jsonb_build_object('en', app.my_topics(p_from, p_to, null, 'en'), 'zh-HK', app.my_topics(p_from, p_to, null, 'zh-HK'));
  if app.today_in_hong_kong() >= p_to + 3 then
    insert into app.performance_periods (person_id, key, figures, topics) values (v_me, p_key, v_figures, v_topics) on conflict do nothing;
    -- Another page may have kept it a moment ago.
    select * into v_kept from app.performance_periods where person_id = v_me and key = p_key;
    return jsonb_build_object('figures', v_kept.figures, 'topics', v_kept.topics, 'isFinal', true);
  end if;
  return jsonb_build_object('figures', v_figures, 'topics', v_topics, 'isFinal', false);
end $$;

create function app.joined_on() returns date
  language sql stable security definer set search_path = ''
  begin atomic
    select app.day_in_hong_kong(created_at) from identity.users where id = app.current_person();
  end;

-- ---- What a tutor sees of one course ----

create function app.require_course_view(p_course uuid) returns void
  language plpgsql stable security definer set search_path = ''
as $$
begin
  if not app.teaches(p_course) then raise exception 'not theirs' using errcode = 'DS404'; end if;
end $$;

-- Who has the course now, and until when.
create function app.students_of(p_course uuid) returns table (person_id uuid, ends_at timestamptz)
  language sql stable security definer set search_path = ''
  begin atomic
    select access.person_id, max(access.ends_at) from app.course_access access
    where access.course_id = p_course and app.access_state(access.starts_at, access.ends_at, access.withdrawn_at) = 'active' group by access.person_id;
  end;

-- `place` is where someone is in the order that was asked for.
create function app.course_students(p_course uuid, p_search text, p_sort text) returns table (
  student_id uuid, first_name text, last_name text, name_order text, lessons_done bigint, lessons bigint, accuracy jsonb, tasks_submitted bigint, tasks bigint,
  last_active_on date, access_ends_at timestamptz, place bigint
)
  language plpgsql stable security definer set search_path = '' set jit = off
as $$
begin
  perform app.require_course_view(p_course);
  return query
    with version as (select versions.content from app.course_versions versions where versions.course_id = p_course and versions.number = app.seen_version(p_course)),
    lesson_ids as materialized (select listed.id from version, app.lessons_of(version.content) listed),
    task_ids as materialized (
      select distinct materials.item_id from app.course_materials materials
      where materials.course_id = p_course and materials.number = app.seen_version(p_course) and materials.kind = 'task'
    ),
    marked as materialized (
      select parts.person_id, app.share(sum(parts.marks), sum(parts.out_of), count(*), 10) as share from app.marked_parts(null, p_course, '-infinity', 'infinity') parts group by parts.person_id
    ),
    active as materialized (select days.person_id, max(days.day) as day from app.active_days(null, p_course, app.today_in_hong_kong() - 366, app.today_in_hong_kong()) days group by days.person_id),
    found as (
      select students.person_id, profiles.first_name, profiles.last_name, profiles.name_order,
        (select count(*) from app.lesson_progress progress where progress.person_id = students.person_id and progress.done_at is not null and progress.lesson_id in (select id from lesson_ids)) as done,
        (select count(*) from lesson_ids) as lessons, coalesce(marked.share, app.share(0, 0, 0, 10)) as share,
        (select count(*) from app.works where works.person_id = students.person_id and works.task_id in (select item_id from task_ids)
          and exists (select from app.work_versions versions where versions.work_id = works.id)) as submitted,
        (select count(*) from task_ids) as tasks, active.day, students.ends_at
      from app.students_of(p_course) students
      left join app.profiles on profiles.person_id = students.person_id
      left join marked on marked.person_id = students.person_id
      left join active on active.person_id = students.person_id
      where p_search is null or app.search_words(concat_ws(' ', profiles.first_name, profiles.last_name, profiles.first_name)) like '%' || app.search_words(p_search) || '%'
    )
    select found.person_id, found.first_name, found.last_name, found.name_order, found.done, found.lessons, found.share, found.submitted, found.tasks, found.day, found.ends_at,
      row_number() over (order by
        case p_sort when 'lastActive' then found.day end desc nulls last, case p_sort when 'progress' then found.done end desc nulls last,
        lower(found.last_name), lower(found.first_name), found.person_id)
    from found;
end $$;

create function app.course_performance(p_course uuid, p_locale text) returns jsonb
  language plpgsql stable security definer set search_path = '' set jit = off
as $$
begin
  perform app.require_course_view(p_course);
  return (
    with version as (select versions.content from app.course_versions versions where versions.course_id = p_course and versions.number = app.seen_version(p_course)),
    students as materialized (select person_id from app.students_of(p_course)),
    parts as materialized (select marked.* from app.marked_parts(null, p_course, '-infinity', 'infinity') marked where marked.person_id in (select person_id from students))
    select jsonb_build_object(
      'asOf', app.iso(clock_timestamp()),
      'students', (select count(*) from students),
      'activeLast7Days', (
        select count(distinct days.person_id) from app.active_days(null, p_course, app.today_in_hong_kong() - 6, app.today_in_hong_kong()) days where days.person_id in (select person_id from students)
      ),
      'accuracy', (select app.share(sum(marks), sum(out_of), count(*), 10) from parts),
      'topics', coalesce((
        select jsonb_agg(jsonb_build_object('topic', topic, 'mastery', app.share(marks, out_of, count, 5)) order by case when count >= 5 then marks / nullif(out_of, 0) end nulls last, topic)
        from (select topic, sum(marks) as marks, sum(out_of) as out_of, count(*) as count from parts group by topic order by count(*) desc, topic limit 100) topics
      ), '[]'),
      'lessons', coalesce((
        select jsonb_agg(jsonb_build_object('lessonId', id, 'title', title, 'finished', finished, 'started', started) order by place) from (
          select listed.id, coalesce(nullif(listed.title ->> p_locale, ''), listed.title ->> 'en') as title, listed.place,
            count(progress.person_id) filter (where progress.done_at is not null) as finished, count(progress.person_id) as started
          from version, app.lessons_of(version.content) listed
          left join app.lesson_progress progress on progress.lesson_id = listed.id and progress.person_id in (select person_id from students)
          group by listed.id, listed.title, listed.place order by listed.place limit 300
        ) lessons
      ), '[]'),
      'tests', coalesce((
        select jsonb_agg(jsonb_build_object('testId', id, 'title', title, 'attempts', attempts, 'average', average) order by title, id) from (
          select items.item_id as id, items.content -> 'title' ->> p_locale as title,
            (select count(*) from app.attempts where attempts.test_id = items.item_id and attempts.submitted_at is not null and attempts.person_id in (select person_id from students)) as attempts,
            (select app.share(sum(parts.marks), sum(parts.out_of), count(*), 10) from parts where parts.test_id = items.item_id) as average
          from (
            select distinct materials.item_id, versions.content from app.course_materials materials
            join app.item_versions versions on versions.item_id = materials.item_id and versions.number = materials.item_number
            where materials.course_id = p_course and materials.number = app.seen_version(p_course) and materials.kind = 'test'
          ) items order by 2, 1 limit 100
        ) tests
      ), '[]')
    )
  );
end $$;

-- ---- Certificates ----

create function app.shown_name(p_person uuid) returns text
  language sql stable security definer set search_path = ''
  begin atomic
    select nullif(trim(case name_order when 'lastNameFirst' then concat_ws(' ', last_name, first_name) else concat_ws(' ', first_name, last_name) end), '')
    from app.profiles where person_id = p_person;
  end;

-- The public name of a course's tutor, or else what `p_else` says.
create function app.tutor_name(p_course uuid, p_else text) returns text
  language sql stable security definer set search_path = ''
  begin atomic
    select coalesce((
      select nullif(tutors.content -> 'name' ->> 'en', '')
      from app.course_versions versions, unnest(versions.tutor_ids) with ordinality as named (id, place)
      join app.live_content tutors on tutors.kind = 'tutors' and tutors.id = named.id
      where versions.course_id = p_course and versions.number = app.seen_version(p_course) order by named.place limit 1
    ), p_else);
  end;

create table app.certificates (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1 check (version > 0),
  person_id uuid not null references identity.users on delete restrict,
  course_id uuid not null references app.courses,
  -- The version whose lessons were all done.
  course_number integer not null,
  title jsonb not null,
  holder_name text not null check (char_length(holder_name) between 1 and 250),
  tutor_name text not null check (tutor_name <> ''),
  completed_on date not null,
  issued_at timestamptz(3) not null default clock_timestamp(),
  code text not null unique check (code ~ '^[A-HJ-NP-Z2-9]{4}(-[A-HJ-NP-Z2-9]{4}){2}$'),
  revoked_at timestamptz(3),
  revoked_reason text check (char_length(revoked_reason) between 1 and 500),
  check ((revoked_at is null) = (revoked_reason is null))
);
create unique index one_valid_certificate on app.certificates (person_id, course_id) where revoked_at is null;
create index on app.certificates (person_id, issued_at desc, id desc);
create index on app.certificates (issued_at desc, id desc);
create index on app.certificates (course_id);
alter table app.certificates enable row level security;
create trigger fixed after update or delete on app.certificates for each row execute function app.keep_unchanged('version', 'revoked_at', 'revoked_reason');

create view app.my_certificates with (security_barrier) as
  select id, code, holder_name, title, tutor_name, to_char(completed_on, 'YYYY-MM-DD') as completed_on, to_char(app.day_in_hong_kong(issued_at), 'YYYY-MM-DD') as issued_on, issued_at,
    case when revoked_at is null then 'valid' else 'revoked' end as state
  from app.certificates where person_id = (select app.current_person());

-- The courses that the current person has finished and has no certificate of.
create function app.finished_courses() returns table (course_id uuid, number integer, title jsonb, completed_on date)
  language sql stable security definer set search_path = '' set jit = off
  begin atomic
    select lessons.course_id, lessons.number, lessons.course_title, app.day_in_hong_kong(max(progress.done_at))
    from app.my_lessons(null) lessons
    left join app.lesson_progress progress on progress.person_id = app.current_person() and progress.lesson_id = lessons.lesson_id
    where lessons.course_state = 'active'
      and not exists (
        select from app.certificates known where known.person_id = app.current_person() and known.course_id = lessons.course_id and known.revoked_at is null
      )
    group by lessons.course_id, lessons.number, lessons.course_title having bool_and(lessons.state = 'done');
  end;

-- The code is new and random. Someone who has a certificate of this course gets that one.
create function app.issue_certificate(p_course uuid, p_name text, p_code text) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.current_person();
  v_id uuid;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('certificates:' || v_person, 0));
  select id into v_id from app.certificates where person_id = v_person and course_id = p_course and revoked_at is null;
  if found then return v_id; end if;
  if not app.has_course_access(p_course) then raise exception 'no such course' using errcode = 'DS404'; end if;
  insert into app.certificates (person_id, course_id, course_number, title, holder_name, tutor_name, completed_on, code)
    select v_person, p_course, finished.number, finished.title, p_name, app.tutor_name(p_course, coalesce(app.shown_name(courses.owner_id), 'DSE Celestial')), finished.completed_on, p_code
    from app.finished_courses() finished join app.courses on courses.id = finished.course_id where finished.course_id = p_course
    returning id into v_id;
  if v_id is null then raise exception 'lessons are missing' using errcode = 'DS403'; end if;
  insert into app.notifications (person_id, kind, detail, cause_id)
    select v_person, 'certificateReady', jsonb_build_object('certificateId', id, 'title', title), id from app.certificates where id = v_id;
  return v_id;
end $$;

-- For anyone who has the code. It gives no name once it was revoked.
create function app.check_certificate(p_code text) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    select case when revoked_at is null
      then jsonb_build_object('state', 'valid', 'holderName', holder_name, 'courseTitle', title, 'completedOn', completed_on, 'issuedOn', app.day_in_hong_kong(issued_at))
      else jsonb_build_object('state', 'revoked', 'revokedOn', app.day_in_hong_kong(revoked_at)) end
    from app.certificates where code = p_code;
  end;

create view app.managed_certificates with (security_barrier) as
  select id, version, code, holder_name, title, tutor_name, to_char(completed_on, 'YYYY-MM-DD') as completed_on, to_char(app.day_in_hong_kong(issued_at), 'YYYY-MM-DD') as issued_on, issued_at,
    case when revoked_at is null then 'valid' else 'revoked' end as state, person_id as learner_id, revoked_reason,
    revoked_at is null and person_id <> (select app.current_person()) as can_revoke, app.search_words(concat_ws(' ', code, holder_name, title ->> 'en', title ->> 'zh-HK')) as words
  from app.certificates where (select app.holds('admin'));

create function app.revoke_certificate(p_id uuid, p_version integer, p_reason text, p_proved boolean, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_found app.certificates;
begin
  perform app.require_super_admin();
  select * into v_found from app.certificates where id = p_id for update;
  if not found then raise exception 'no such certificate' using errcode = 'DS404'; end if;
  if v_found.person_id = app.current_person() then raise exception 'their own' using errcode = 'DS403'; end if;
  if not p_proved then raise exception 'needs proof' using errcode = 'DS401'; end if;
  if v_found.version <> p_version or v_found.revoked_at is not null then raise exception 'changed since' using errcode = 'DS409'; end if;
  update app.certificates set revoked_at = clock_timestamp(), revoked_reason = p_reason, version = version + 1 where id = p_id;
  insert into app.audit_events (actor_id, action, subject_id, record_id, reason, request_id)
    values (app.current_person(), 'account.certificateRevoked', v_found.person_id, p_id, p_reason, p_request);
end $$;

-- `[{"kind", "reachedAt", "done", "needed"}]`, all of them.
create function app.my_achievements() returns jsonb
  language sql stable security definer set search_path = '' set jit = off
  begin atomic
    with me as (select app.current_person() as id)
    select jsonb_agg(jsonb_build_object('kind', kind, 'reachedAt', case when cardinality(moments) >= needed then app.iso(moments[needed]) end,
      'done', least(cardinality(moments), needed), 'needed', needed) order by place)
    from (
      select 1, 'firstLesson', 1, array(select done_at from app.lesson_progress, me where person_id = me.id and done_at is not null order by done_at limit 1)
      union all select 2, 'firstTest', 1, array(select submitted_at from app.attempts, me where person_id = me.id and source = 'test' and submitted_at is not null order by submitted_at limit 1)
      union all select 3, 'firstTask', 1, array(
        select versions.submitted_at from app.work_versions versions join app.works on works.id = versions.work_id, me where works.person_id = me.id order by versions.submitted_at limit 1
      )
      union all select 4, 'tenMistakesResolved', 10, array(select resolved_at from app.mistakes, me where person_id = me.id and resolved_at is not null order by resolved_at limit 10)
      union all select 5, 'sevenActiveDays', 7, array(select app.start_of_day(days.day) from me, app.active_days(me.id, null, '2026-01-01', app.today_in_hong_kong()) days order by days.day limit 7)
      union all select 6, 'firstCourseDone', 1, array(select issued_at from app.certificates, me where person_id = me.id and revoked_at is null order by issued_at limit 1)
    ) milestones (place, kind, needed, moments);
  end;

grant select on app.my_certificates, app.managed_certificates to dse_request;
grant execute on function app.my_performance, app.my_period, app.joined_on, app.course_students, app.course_performance, app.finished_courses, app.issue_certificate,
  app.check_certificate, app.revoke_certificate, app.my_achievements to dse_request;
