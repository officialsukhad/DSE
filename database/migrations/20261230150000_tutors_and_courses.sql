-- Who looks after a course, copies of courses, the order on the home page, the list of everything tutors made, and
-- figures about videos.

-- ---- Who had a course, and since when ----

-- What a tutor earned from a sale depends on who had the course at that moment.
create table app.course_owners (
  course_id uuid not null references app.courses on delete cascade,
  since timestamptz(3) not null default clock_timestamp(),
  owner_id uuid references identity.users on delete set null,
  primary key (course_id, since)
);
create index on app.course_owners (owner_id);
alter table app.course_owners enable row level security;
insert into app.course_owners (course_id, since, owner_id) select id, created_at, owner_id from app.courses;

create function app.keep_course_owner() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into app.course_owners (course_id, since, owner_id) values (new.id, new.created_at, new.owner_id);
  -- When an account is gone, the course has nobody, but its earlier sales stay as they are.
  elsif new.owner_id is not null then
    insert into app.course_owners (course_id, owner_id) values (new.id, new.owner_id)
      on conflict (course_id, since) do update set owner_id = excluded.owner_id;
  end if;
  return null;
end $$;
create trigger owners after insert or update of owner_id on app.courses for each row execute function app.keep_course_owner();

-- A question can go to another tutor together with the course that uses it.
drop trigger fixed on app.bank_questions;
create trigger fixed after update on app.bank_questions for each row execute function
  app.keep_unchanged('owner_id', 'version', 'content', 'search_text', 'latest', 'archived', 'saved_by', 'saved_from', 'updated_at');

-- Every question that a test names, finished or only in its draft.
create function app.named_questions(p_test uuid) returns table (question_id uuid)
  language sql stable security definer set search_path = ''
  begin atomic
    select question_id from app.test_questions where test_id = p_test
    union
    select (named.value ->> 'id')::uuid from app.course_items, jsonb_array_elements(content -> 'questions') named
      where course_items.id = p_test and course_items.kind = 'test';
  end;

create function app.move_course(p_course uuid, p_version integer, p_tutor uuid, p_reason text, p_proved boolean, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_course app.courses;
begin
  perform app.require_super_admin();
  select * into v_course from app.courses where id = p_course for update;
  if not found then raise exception 'no such course' using errcode = 'DS404'; end if;
  if v_course.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  if v_course.owner_id = p_tutor or not exists (select from app.workspace_access where person_id = p_tutor and workspace = 'tutor') then
    perform app.refuse_fields(jsonb_build_array(app.field('tutorId', 'INVALID_FORMAT')));
  end if;
  if not p_proved then raise exception 'needs proof' using errcode = 'DS401'; end if;
  -- What another course also uses stays, so that nobody loses a question of their own course.
  update app.bank_questions set owner_id = p_tutor where owner_id = v_course.owner_id and id in (
    select named.question_id from app.course_items items cross join lateral app.named_questions(items.id) named
    where items.course_id = p_course and items.kind = 'test'
  ) and not exists (
    select from app.course_items items where items.course_id <> p_course and items.kind = 'test'
      and bank_questions.id in (select question_id from app.named_questions(items.id))
  );
  update app.courses set owner_id = p_tutor, version = version + 1, updated_at = now() where id = p_course;
  insert into app.audit_events (action, actor_id, subject_id, record_id, reason, request_id)
    values ('course.moved', app.current_person(), p_tutor, p_course, p_reason, p_request);
end $$;

-- ---- Names ----

-- A Super admin sees every name, and other staff those of their colleagues.
create function app.staff_name(p_person uuid) returns text
  language sql stable security definer set search_path = ''
  begin atomic
    select app.shown_name(p_person) where app.holds('admin')
      or exists (select from app.workspace_access where person_id = app.current_person() and workspace <> 'student')
        and exists (select from app.staff_members where person_id = p_person);
  end;

-- ---- Copies ----

-- The materials of a new copy, as they were in the finished versions that the lessons name. A video belongs to one
-- course at the video company, so it is not copied. Answers which new record stands for which old one.
create function app.copy_materials(p_from uuid, p_to uuid, p_materials jsonb) returns jsonb
  language plpgsql security definer set search_path = ''
as $$
declare
  v_named record;
  v_id uuid;
  v_copies jsonb := '{}';
begin
  if not (app.teaches(p_from) and app.teaches(p_to)) then raise exception 'only the owner copies' using errcode = 'DS403'; end if;
  for v_named in
    select items.id, items.kind, versions.number, versions.content
    from (select (value ->> 'id')::uuid as id, max((value ->> 'number')::integer) as number from jsonb_array_elements(p_materials) group by 1) named
    join app.course_items items on items.id = named.id and items.course_id = p_from
    join app.item_versions versions on versions.item_id = items.id and versions.number = named.number
    order by items.id
  loop
    insert into app.course_items (course_id, kind, content) values (p_to, v_named.kind, v_named.content) returning id into v_id;
    insert into app.item_versions (item_id, number, content, change) values (v_id, 1, v_named.content, '');
    update app.course_items set latest = 1 where id = v_id;
    insert into app.file_uses (file_id, kind, owner_id, number, is_answer)
      select uses.file_id, uses.kind, v_id, places.number, uses.is_answer
      from app.file_uses uses cross join (values (0), (1)) places (number)
      where uses.owner_id = v_named.id and uses.number = v_named.number;
    v_copies := v_copies || jsonb_build_object(v_named.id, v_id);
  end loop;
  return v_copies;
end $$;

-- ---- The home page ----

create table app.featured_courses (
  is_only boolean primary key default true check (is_only),
  version integer not null default 0 check (version >= 0),
  course_ids uuid[] not null default '{}' check (cardinality(course_ids) <= 12)
);
alter table app.featured_courses enable row level security;
insert into app.featured_courses default values;

create view app.managed_featured with (security_barrier) as
  select version, course_ids from app.featured_courses where (select app.holds('admin'));

-- Where a course stands among them. Anyone may see that, and only of courses that are public.
create function app.featured_place(p_course uuid) returns integer
  language sql stable security definer set search_path = ''
  begin atomic
    select array_position(course_ids, p_course) from app.featured_courses;
  end;

create function app.save_featured(p_version integer, p_courses uuid[], p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_wrong jsonb;
begin
  perform app.require_super_admin();
  perform from app.featured_courses for update;
  -- The first reply may have been lost.
  if exists (select from app.featured_courses where version = p_version + 1 and course_ids = p_courses) then return; end if;
  if (select version from app.featured_courses) <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  select jsonb_agg(app.field('courseIds.' || named.place - 1, 'INVALID_FORMAT') order by named.place) into v_wrong
    from unnest(p_courses) with ordinality named (id, place) where not exists (select from app.courses where courses.id = named.id);
  if v_wrong is not null then perform app.refuse_fields(v_wrong); end if;
  update app.featured_courses set version = version + 1, course_ids = p_courses;
  perform app.publication_changed();
  insert into app.audit_events (action, actor_id, request_id) values ('site.featuredChanged', app.current_person(), p_request);
end $$;

-- ---- Tutors ----

create view app.managed_tutors with (security_barrier) as
  select users.id, users.created_at, app.staff_name(users.id) as name,
    (select count(*)::integer from app.courses where owner_id = users.id and not archived) as courses,
    (select count(distinct access.person_id)::integer from app.course_access access join app.courses on courses.id = access.course_id
      where courses.owner_id = users.id and access.withdrawn_at is null and access.ends_at > now()) as students,
    -- The one profile that all their courses name. Nothing else ties a profile to an account.
    (select case when count(distinct profile) = 1 then (array_agg(profile))[1] end
      from app.courses join app.course_versions versions on versions.course_id = courses.id
        and versions.number = (select max(number) from app.course_versions where course_id = courses.id)
      cross join unnest(versions.tutor_ids) profile
      where courses.owner_id = users.id and not courses.archived) as profile_id
  -- Finance chooses whom an agreed share is for.
  from identity.users where ((select app.holds('admin')) or (select app.holds('finance')))
    and exists (select from app.workspace_access where person_id = users.id and workspace = 'tutor');

-- ---- Everything that tutors made ----

-- Whether visitors see a course that uses it now, and whether any course, test or game uses it at all.
create function app.library_use(p_kind text, p_id uuid) returns table (is_public boolean, is_used boolean)
  language sql stable security definer set search_path = ''
  begin atomic
    select coalesce(bool_or(uses.number = uses.seen and uses.number > uses.withdrawn), false),
      coalesce(bool_or(uses.number >= uses.seen), false) or p_kind = 'question' and (exists (select from app.test_questions where question_id = p_id) or app.is_in_game(p_id))
    from (
      select materials.number, coalesce(app.seen_version(courses.id), 0) as seen, coalesce(courses.withdrawn_number, 0) as withdrawn
      from app.course_materials materials join app.courses on courses.id = materials.course_id
      where p_kind <> 'question' and materials.item_id = p_id
        or p_kind = 'question' and (materials.item_id, materials.item_number) in (select test_id, test_number from app.test_questions where question_id = p_id)
    ) uses where app.holds('admin') or app.holds('content');
  end;

create view app.content_library with (security_barrier) as
  select things.id, things.kind, things.titles, things.course_id, app.course_title(things.course_id) as course_title,
    coalesce(app.staff_name(things.owner_id), '–') as owner_name, things.state, things.updated_at, things.words,
    uses.is_public, uses.is_used
  from (
    select videos.id, 'video' as kind, videos.title as titles, courses.id as course_id, courses.owner_id,
      case when videos.archived then 'archived' when videos.state = 'ready' then 'ready' when videos.state = 'failed' then 'failed' else 'draft' end as state,
      videos.updated_at, app.folded((videos.title ->> 'en') || ' ' || (videos.title ->> 'zh-HK')) as words
    from app.videos join app.courses on courses.id = videos.course_id
    union all
    select items.id, items.kind, items.content -> 'title', courses.id, courses.owner_id,
      case when items.archived then 'archived' when items.latest is null then 'draft' else 'ready' end,
      items.updated_at, app.folded((items.content -> 'title' ->> 'en') || ' ' || (items.content -> 'title' ->> 'zh-HK'))
    from app.course_items items join app.courses on courses.id = items.course_id
    union all
    select questions.id, 'question', jsonb_build_object('en', app.excerpt_of(questions.content, 'en'), 'zh-HK', app.excerpt_of(questions.content, 'zh-HK'), 'topic', questions.content ->> 'topic'), null, questions.owner_id,
      case when questions.archived then 'archived' when questions.latest is null then 'draft' else 'ready' end,
      questions.updated_at, app.folded(questions.search_text)
    from app.bank_questions questions
  ) things cross join lateral app.library_use(things.kind, things.id) uses where (select app.holds('admin') or app.holds('content'));

-- ---- Figures about videos ----

create function app.video_figures(p_from date, p_until date) returns jsonb
  language plpgsql stable security definer set search_path = ''
as $$
begin
  perform app.require_super_admin();
  return jsonb_build_object(
    'videos', (select count(*) from app.videos where not archived),
    'failedVideos', (select count(*) from app.videos where state = 'failed' and not archived),
    'withoutCaptions', (select count(*) from app.videos where state = 'ready' and not archived and not exists (select from app.video_captions where video_id = videos.id)),
    'playingNow', (select count(*) from app.playbacks where last_at > clock_timestamp() - interval '1 minute' and ended_at is null),
    'watchedSeconds', (select coalesce(sum(seconds), 0) from app.watched_days where day >= p_from and day < p_until),
    'mostWatched', (select coalesce(jsonb_agg(jsonb_build_object('videoId', top.video_id, 'title', videos.title, 'courseTitle', app.course_title(videos.course_id), 'watchedSeconds', top.seconds) order by top.seconds desc, top.video_id), '[]')
      from (select video_id, sum(seconds) as seconds from app.watched_days where day >= p_from and day < p_until group by video_id having sum(seconds) > 0 order by 2 desc, 1 limit 20) top
      join app.videos on videos.id = top.video_id)
  );
end $$;
create index on app.watched_days (day);
create index on app.playbacks (last_at);

grant select on app.managed_featured, app.managed_tutors, app.content_library to dse_request;
grant execute on function app.move_course, app.copy_materials, app.save_featured, app.featured_place, app.video_figures, app.library_use, app.staff_name to dse_request;
