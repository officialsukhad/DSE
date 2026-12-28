-- What people tell us about lessons, tutors and the site, and the notice before a policy changes.

-- ---- Feedback ----

create table app.feedback (
  -- The page names it, so that a repeated request is the same one.
  id uuid primary key,
  person_id uuid not null references identity.users on delete restrict,
  kind text not null check (kind in ('contentMistake', 'tutorRating', 'suggestion', 'problem')),
  about jsonb not null,
  course_id uuid references app.courses,
  -- Whose course it was on that day.
  tutor_id uuid references identity.users on delete set null,
  message text check (message <> ''),
  stars integer check (stars between 1 and 5),
  at timestamptz(3) not null default clock_timestamp(),
  version integer not null default 1 check (version > 0),
  state text not null default 'open' check (state in ('open', 'done', 'declined')),
  answer text check (answer <> ''),
  answered_by uuid references identity.users on delete set null,
  answered_at timestamptz(3),
  check ((kind = 'tutorRating') = (stars is not null)),
  check ((state = 'open') = (answered_at is null))
);
create index on app.feedback (person_id, at desc, id desc);
create index on app.feedback (at desc, id desc);
create index on app.feedback (course_id, at desc) where course_id is not null;
create index on app.feedback (tutor_id) where stars is not null;
alter table app.feedback enable row level security;

-- The course that it is about. An error when this person cannot open what they write about, or when it does not fit.
create function app.feedback_course(p_kind text, p_about jsonb) returns uuid
  language plpgsql stable security definer set search_path = ''
as $$
declare
  v_course uuid := (p_about ->> 'courseId')::uuid;
  v_is_known boolean;
begin
  case p_about ->> 'kind'
    when 'lesson' then v_is_known := app.has_lesson(v_course, (p_about ->> 'lessonId')::uuid);
    when 'document' then
      select course_id into v_course from app.readable_document((p_about ->> 'documentId')::uuid, null);
      v_is_known := v_course is not null;
    when 'question' then
      select questions.course_id into v_course from app.attempts join app.attempt_questions questions on questions.attempt_id = attempts.id
        where attempts.id = (p_about ->> 'attemptId')::uuid and attempts.person_id = app.current_person() and questions.question_id = (p_about ->> 'questionId')::uuid;
      v_is_known := v_course is not null;
    -- Also after it ended, because that is when many know best.
    when 'course' then v_is_known := exists (select from app.course_access where person_id = app.current_person() and course_id = v_course and starts_at <= clock_timestamp());
    else v_is_known := true;
  end case;
  if not v_is_known or p_kind = 'tutorRating' and p_about ->> 'kind' <> 'course' or p_kind = 'contentMistake' and p_about ->> 'kind' not in ('lesson', 'document', 'question') then
    perform app.refuse_fields(jsonb_build_array(app.field('about', 'INVALID_FORMAT')));
  end if;
  return v_course;
end $$;

create function app.send_feedback(p_id uuid, p_kind text, p_about jsonb, p_message text, p_stars integer) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.current_person();
  v_known app.feedback;
  v_course uuid;
begin
  if v_person is null then raise exception 'nobody' using errcode = 'DS403'; end if;
  perform pg_advisory_xact_lock(hashtextextended('feedback:' || p_id, 0));
  select * into v_known from app.feedback where id = p_id;
  if found then
    if (v_known.person_id, v_known.kind, v_known.about, v_known.message, v_known.stars) is not distinct from (v_person, p_kind, p_about, p_message, p_stars) then return; end if;
    raise exception 'another one has this name' using errcode = 'DS409';
  end if;
  v_course := app.feedback_course(p_kind, p_about);
  insert into app.feedback (id, person_id, kind, about, course_id, tutor_id, message, stars)
    values (p_id, v_person, p_kind, p_about, v_course, (select owner_id from app.courses where id = v_course), p_message, p_stars);
end $$;

create view app.my_feedback with (security_barrier) as
  select id, kind, at, message, stars, state, answer from app.feedback where person_id = (select app.current_person());

-- Content has the mistakes and wishes, Support also the problems. A single rating is only for a Super admin.
create function app.sees_feedback(p_kind text, p_course uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select app.holds('admin') or app.holds('support') and p_kind <> 'tutorRating' or app.holds('content') and p_kind in ('contentMistake', 'suggestion')
      or p_kind = 'contentMistake' and app.teaches(p_course);
  end;

create function app.feedback_title(p_about jsonb, p_course uuid) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    select case p_about ->> 'kind'
      when 'lesson' then coalesce((
        select lessons.title from app.course_versions versions, app.lessons_of(versions.content) lessons
        where versions.course_id = p_course and lessons.id = (p_about ->> 'lessonId')::uuid order by versions.number desc limit 1), app.course_title(p_course))
      when 'document' then (select content -> 'title' from app.course_items where id = (p_about ->> 'documentId')::uuid)
      when 'question' then (select title from app.attempts where id = (p_about ->> 'attemptId')::uuid)
      when 'course' then app.course_title(p_course) end;
  end;

-- A tutor and Content need the mistake and not who found it.
create function app.feedback_student(p_person uuid) returns text
  language sql stable security definer set search_path = ''
  begin atomic
    select app.shown_name(p_person) where app.holds('admin') or app.holds('support');
  end;

create view app.managed_feedback with (security_barrier) as
  select id, version, kind, at, message, stars, state, answer, about, course_id, app.feedback_title(about, course_id) as title,
    app.feedback_student(person_id) as student_name
  from app.feedback where app.sees_feedback(kind, course_id);

create function app.answer_feedback(p_id uuid, p_version integer, p_state text, p_answer text, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_known app.feedback;
begin
  select * into v_known from app.feedback where id = p_id for update;
  if not found or not app.sees_feedback(v_known.kind, v_known.course_id) then raise exception 'no such feedback' using errcode = 'DS404'; end if;
  if v_known.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  if v_known.state <> 'open' or v_known.person_id = app.current_person() then raise exception 'not now' using errcode = 'DS403'; end if;
  update app.feedback set state = p_state, answer = p_answer, answered_by = app.current_person(), answered_at = clock_timestamp(), version = version + 1 where id = p_id;
  insert into app.notifications (person_id, kind, cause_id, detail) values (v_known.person_id, 'feedbackAnswered', p_id, jsonb_build_object('feedbackId', p_id)) on conflict do nothing;
  insert into app.audit_events (action, actor_id, record_id, request_id) values ('ticket.feedbackAnswered', app.current_person(), p_id, p_request);
end $$;

-- The newest rating of each student counts. A tutor's own, or all of them for a Super admin.
create function app.tutor_ratings() returns table (course_id uuid, title jsonb, ratings integer, average numeric)
  language sql stable security definer set search_path = ''
  begin atomic
    select course_id, app.course_title(course_id), count(*)::integer, case when count(*) >= 5 then round(avg(stars), 1) end
    from (
      select distinct on (person_id, course_id, tutor_id) course_id, stars from app.feedback
      where stars is not null and (app.holds('admin') or app.holds('tutor') and tutor_id = app.current_person()) order by person_id, course_id, tutor_id, at desc, id desc
    ) newest group by course_id order by count(*) desc, course_id;
  end;

-- ---- Notice of a policy change ----

create table app.policy_notices (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null,
  number integer not null,
  summary jsonb not null,
  announced_at timestamptz(3) not null default clock_timestamp(),
  announced_by uuid references identity.users on delete set null,
  -- The version went back to being a draft.
  withdrawn_at timestamptz(3),
  foreign key (item_id, number) references app.content_versions (item_id, number)
);
create unique index on app.policy_notices (item_id, number) where withdrawn_at is null;
alter table app.policy_notices enable row level security;

-- People were told a text and a day. The text stays as it was, and the day does not come earlier.
create function app.keep_announced_policy() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select from app.policy_notices where item_id = old.item_id and number = old.number and withdrawn_at is null) then return new; end if;
  if new.content <> old.content or new.state = 'published' and new.public_from < old.public_from then raise exception 'it was announced' using errcode = 'DS403'; end if;
  if new.state <> 'published' then
    update app.policy_notices set withdrawn_at = clock_timestamp() where item_id = old.item_id and number = old.number and withdrawn_at is null;
  end if;
  return new;
end $$;
create trigger announced before update of state, public_from, content on app.content_versions for each row when (old.public_from > now()) execute function app.keep_announced_policy();

create view app.policy_changes with (security_barrier) as
  select items.slug as key, versions.content -> 'title' as title, notices.summary, notices.announced_at, versions.public_from as starts_at
  from app.policy_notices notices join app.content_items items on items.id = notices.item_id
  join app.content_versions versions on versions.item_id = notices.item_id and versions.number = notices.number
  where notices.withdrawn_at is null and versions.state = 'published' and versions.public_from > now();

-- `p_room` is how many emails of this kind the site can send in a day, so that the last one still arrives in time.
create function app.announce_policy(p_item uuid, p_version integer, p_summary jsonb, p_room integer, p_proved boolean, p_request text) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_item app.content_items;
  v_next app.content_versions;
  v_id uuid;
  v_people integer;
begin
  if not app.holds('admin') then raise exception 'not allowed' using errcode = 'DS403'; end if;
  select * into v_item from app.content_items where id = p_item and kind = 'pages' and slug in ('terms', 'privacy', 'refunds', 'community') for update;
  if not found then raise exception 'no such policy' using errcode = 'DS404'; end if;
  if v_item.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  if not p_proved then raise exception 'needs proof' using errcode = 'DS401'; end if;
  select * into v_next from app.content_versions where item_id = p_item and state = 'published' and public_from > clock_timestamp() order by public_from limit 1;
  select count(*) into v_people from identity.users where not exists (select from app.learner_states where person_id = users.id and blocked_at is not null);
  if v_next.item_id is null or v_next.public_from < clock_timestamp() + make_interval(days => greatest(14, ceil(v_people::numeric / p_room)::integer)) then
    raise exception 'too soon' using errcode = 'DS403';
  end if;
  if exists (select from app.policy_notices where item_id = p_item and number = v_next.number and withdrawn_at is null) then raise exception 'it is announced' using errcode = 'DS409'; end if;
  insert into app.policy_notices (item_id, number, summary, announced_by) values (p_item, v_next.number, p_summary, app.current_person()) returning id into v_id;
  insert into app.notifications (person_id, kind, cause_id, detail)
    select id, 'policyChange', v_id, jsonb_build_object('policy', v_item.slug, 'startsOn', app.day_in_hong_kong(v_next.public_from)::text) from identity.users
    where not exists (select from app.learner_states where person_id = users.id and blocked_at is not null);
  insert into app.audit_events (action, actor_id, record_id, record_key, request_id) values ('content.policyAnnounced', app.current_person(), v_id, v_item.slug, p_request);
  perform app.publication_changed();
  return v_id;
end $$;

grant select on app.my_feedback, app.managed_feedback, app.policy_changes to dse_request;
grant execute on function app.send_feedback, app.sees_feedback, app.feedback_title, app.feedback_student, app.answer_feedback, app.tutor_ratings, app.announce_policy to dse_request;
