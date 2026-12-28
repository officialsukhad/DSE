-- What a student learns with: lessons, playing a video, reading, and how much was used.
-- Every function asks `app.has_course_access` first, and then whether the course version that the student sees names it.

create table app.lesson_progress (
  person_id uuid not null references identity.users on delete restrict,
  lesson_id uuid not null,
  course_id uuid not null references app.courses,
  opened_at timestamptz(3) not null default clock_timestamp(),
  last_at timestamptz(3) not null default clock_timestamp(),
  done_at timestamptz(3),
  -- The student said that it is not done. Watching does not say otherwise.
  is_kept_open boolean not null default false,
  primary key (person_id, lesson_id),
  check (not (is_kept_open and done_at is not null))
);
create index on app.lesson_progress (person_id, course_id, last_at desc);
alter table app.lesson_progress enable row level security;

-- One press of play. It ends when another goes on from it.
create table app.playbacks (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references identity.users on delete restrict,
  course_id uuid not null references app.courses,
  lesson_id uuid not null,
  video_id uuid not null references app.videos,
  -- The order in which they started. One that goes on from another keeps its place.
  rank bigint not null,
  started_at timestamptz(3) not null default clock_timestamp(),
  last_at timestamptz(3) not null default clock_timestamp(),
  ended_at timestamptz(3),
  sequence integer not null default 0,
  -- How many seconds it has reported, also those that were watched before.
  played integer not null default 0,
  watched int4multirange not null default '{}'
);
create sequence app.playback_ranks owned by app.playbacks.rank;
create index on app.playbacks (person_id, last_at desc);
create index on app.playbacks (person_id, video_id, rank desc);
alter table app.playbacks enable row level security;

-- Everything that a student has watched of one video, joined together.
create table app.video_watching (
  person_id uuid not null references identity.users on delete restrict,
  video_id uuid not null references app.videos,
  watched int4multirange not null default '{}',
  resume_at integer not null default 0 check (resume_at >= 0),
  primary key (person_id, video_id)
);
alter table app.video_watching enable row level security;

create table app.document_reading (
  person_id uuid not null references identity.users on delete restrict,
  document_id uuid not null,
  number integer not null,
  opened_at timestamptz(3) not null default clock_timestamp(),
  last_at timestamptz(3) not null default clock_timestamp(),
  last_page integer not null default 1 check (last_page > 0),
  primary key (person_id, document_id, number),
  foreign key (document_id, number) references app.item_versions (item_id, number)
);
create index on app.document_reading (document_id, number);
alter table app.document_reading enable row level security;

-- ---- Small questions ----

create function app.seconds_in(p_parts int4multirange) returns integer
  language sql immutable
  return (select coalesce(sum(upper(part) - lower(part)), 0)::integer from unnest(p_parts) part);

-- Rounded down, so that 100 means all of it.
create function app.percent_of(p_part bigint, p_whole bigint) returns integer
  language sql immutable
  return case when p_whole > 0 then least(100, p_part * 100 / p_whole)::integer else 0 end;

-- May the current person open this lesson now?
create function app.has_lesson(p_course uuid, p_lesson uuid) returns boolean
  language sql stable security definer set search_path = '' set jit = off
  begin atomic
    select app.has_course_access(p_course) and exists (
      select from app.course_versions versions, app.lessons_of(versions.content) lessons
      where versions.course_id = p_course and versions.number = app.seen_version(p_course) and lessons.id = p_lesson
    );
  end;

-- The lessons of the current person's courses, in order, also of a course that has not started. One course, or all.
create function app.my_lessons(p_course uuid) returns table (
  course_id uuid, number integer, course_title jsonb, course_state text, starts_at timestamptz, ends_at timestamptz,
  module_id uuid, module_title jsonb, lesson_id uuid, title jsonb, minutes integer, place integer,
  holds text[], state text, last_at timestamptz
)
  language sql stable security definer set search_path = '' set jit = off
  begin atomic
    select mine.course_id, versions.number, versions.content -> 'title', mine.state, mine.starts_at, mine.ends_at,
      lessons.module_id, lessons.module_title, lessons.id, lessons.title, lessons.minutes, lessons.place,
      array(
        select kinds.name from (values ('video', 1), ('document', 2), ('test', 3), ('task', 4)) kinds (name, place)
        where exists (select from jsonb_array_elements(lessons.materials) material where material.value ->> 'kind' = kinds.name)
        order by kinds.place
      ),
      case when progress.done_at is not null then 'done' when progress.person_id is not null then 'started' else 'notStarted' end,
      progress.last_at
    from app.my_courses mine
    join app.course_versions versions on versions.course_id = mine.course_id and versions.number = app.seen_version(mine.course_id)
    cross join lateral app.lessons_of(versions.content) lessons
    left join app.lesson_progress progress on progress.person_id = app.current_person() and progress.lesson_id = lessons.id
    where mine.state in ('active', 'upcoming') and (p_course is null or mine.course_id = p_course);
  end;

-- The videos of the current person's open courses, as they were approved. No address and no name at the company.
create view app.my_videos with (security_barrier) as
  select distinct materials.course_id, materials.lesson_id, videos.id, kept.title, kept.chapters, videos.seconds,
    array(select jsonb_object_keys(kept.captions) order by 1) as captions,
    coalesce(watching.resume_at, 0) as resume_at, app.seconds_in(coalesce(watching.watched, '{}')) as watched
  from app.course_materials materials
  join app.videos on videos.id = materials.item_id
  join app.course_version_videos kept
    on kept.course_id = materials.course_id and kept.number = materials.number and kept.video_id = videos.id
  left join app.video_watching watching on watching.person_id = (select app.current_person()) and watching.video_id = videos.id
  where materials.kind = 'video' and materials.number = app.seen_version(materials.course_id)
    and materials.course_id in (select course_id from app.my_courses where state = 'active');

-- ---- Lessons: changes ----

create function app.open_lesson(p_course uuid, p_lesson uuid) returns void
  language plpgsql security definer set search_path = ''
as $$
begin
  if not app.has_lesson(p_course, p_lesson) then raise exception 'no such lesson' using errcode = 'DS404'; end if;
  insert into app.lesson_progress as progress (person_id, lesson_id, course_id) values (app.current_person(), p_lesson, p_course)
    on conflict (person_id, lesson_id) do update set last_at = excluded.last_at;
end $$;

create function app.mark_lesson(p_course uuid, p_lesson uuid, p_done boolean) returns void
  language plpgsql security definer set search_path = ''
as $$
begin
  perform app.open_lesson(p_course, p_lesson);
  update app.lesson_progress
    set done_at = case when p_done then coalesce(done_at, clock_timestamp()) end, is_kept_open = not p_done
    where person_id = app.current_person() and lesson_id = p_lesson;
end $$;

-- ---- Playing ----

-- Two at once for each student. One that was quiet for a minute no longer counts.
create function app.start_playback(p_course uuid, p_lesson uuid, p_replaces uuid, p_most integer, p_quiet interval) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.current_person();
  v_video uuid;
  v_earlier app.playbacks;
  v_rank bigint;
  v_id uuid;
begin
  if not app.has_lesson(p_course, p_lesson) then raise exception 'no such lesson' using errcode = 'DS404'; end if;
  select item_id into v_video from app.course_materials
    where course_id = p_course and number = app.seen_version(p_course) and lesson_id = p_lesson and kind = 'video';
  if not found then raise exception 'no video in this lesson' using errcode = 'DS404'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('playing:' || v_person, 0));
  if p_replaces is not null then
    select * into v_earlier from app.playbacks where id = p_replaces and person_id = v_person for update;
    if not found then raise exception 'no such playback' using errcode = 'DS404'; end if;
    if v_earlier.ended_at is null then
      update app.playbacks set ended_at = clock_timestamp() where id = p_replaces;
      if v_earlier.video_id = v_video then v_rank := v_earlier.rank; end if;
    end if;
  end if;
  if (
    select count(*) from app.playbacks where person_id = v_person and ended_at is null and last_at > clock_timestamp() - p_quiet
  ) >= p_most then
    raise exception 'too many at once' using errcode = 'DS409';
  end if;
  insert into app.playbacks (person_id, course_id, lesson_id, video_id, rank)
    values (v_person, p_course, p_lesson, v_video, coalesce(v_rank, nextval('app.playback_ranks'))) returning id into v_id;
  perform app.open_lesson(p_course, p_lesson);
  return v_id;
end $$;

-- What a player needs. Asked right after the start, so access is checked again also for a repeated request.
create function app.playback_details(p_id uuid) returns jsonb
  language plpgsql stable security definer set search_path = ''
as $$
declare
  v_details jsonb;
begin
  select jsonb_build_object('company', videos.company, 'reference', videos.reference, 'seconds', videos.seconds,
      'captions', kept.captions, 'resumeAt', coalesce(watching.resume_at, 0))
    into v_details
    from app.playbacks playing
    join app.videos on videos.id = playing.video_id
    join app.course_version_videos kept
      on kept.course_id = playing.course_id and kept.video_id = playing.video_id and kept.number = app.seen_version(playing.course_id)
    left join app.video_watching watching on watching.person_id = playing.person_id and watching.video_id = playing.video_id
    where playing.id = p_id and playing.person_id = app.current_person() and app.learns_with(playing.video_id, null);
  if v_details is null then raise exception 'no such playback' using errcode = 'DS404'; end if;
  return v_details;
end $$;

-- Adds what was watched. More than the time that has passed, at double speed, is cut off.
create function app.report_playback(p_id uuid, p_sequence integer, p_position integer, p_parts jsonb) returns jsonb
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

-- ---- Reading ----

-- The documents of the current person's open courses, in the version that the course names.
create view app.my_lesson_documents with (security_barrier) as
  select materials.course_id, materials.lesson_id, materials.position, materials.item_id as id, materials.item_number as number,
    versions.content -> 'title' as title, versions.content ->> 'language' as language, (versions.content ->> 'pages')::integer as pages
  from app.course_materials materials
  join app.item_versions versions on versions.item_id = materials.item_id and versions.number = materials.item_number
  where materials.kind = 'document' and materials.number = app.seen_version(materials.course_id)
    and materials.course_id in (select course_id from app.my_courses where state = 'active');

create view app.my_documents with (security_barrier) as
  select distinct materials.item_id as id, materials.course_id, materials.item_number as number, courses.content -> 'title' as course_title,
    versions.content -> 'title' as title, versions.content ->> 'language' as language, (versions.content ->> 'pages')::integer as pages,
    nullif(versions.change, '') as change, versions.finished_at,
    (select max(number) from app.document_reading reading where person_id = (select app.current_person()) and document_id = materials.item_id) as opened
  from app.course_materials materials
  join app.item_versions versions on versions.item_id = materials.item_id and versions.number = materials.item_number
  join app.course_versions courses on courses.course_id = materials.course_id and courses.number = materials.number
  where materials.kind = 'document' and materials.number = app.seen_version(materials.course_id)
    and materials.course_id in (select course_id from app.my_courses where state = 'active');

-- The version of a document that the current person may read: the one their course names now, or an older one that they
-- opened before, while the course still has the document. No row otherwise.
create function app.readable_document(p_document uuid, p_number integer) returns table (
  course_id uuid, number integer, latest integer, can_download boolean, content jsonb
)
  language sql stable security definer set search_path = ''
  begin atomic
    select materials.course_id, versions.number, materials.item_number, materials.can_download, versions.content
    from app.course_materials materials
    join app.item_versions versions on versions.item_id = materials.item_id and versions.number = coalesce(p_number, materials.item_number)
    where materials.item_id = p_document and materials.kind = 'document'
      and app.has_course_access(materials.course_id) and materials.number = app.seen_version(materials.course_id)
      and (versions.number = materials.item_number or exists (
        select from app.document_reading reading
        where reading.person_id = app.current_person() and reading.document_id = p_document and reading.number = versions.number
      ))
    limit 1;
  end;

create function app.open_document(p_document uuid, p_number integer) returns jsonb
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.current_person();
  v_found record;
  v_opened integer;
  v_page integer;
begin
  select * into v_found from app.readable_document(p_document, p_number);
  if not found then raise exception 'no such document' using errcode = 'DS404'; end if;
  select max(number) into v_opened from app.document_reading where person_id = v_person and document_id = p_document;
  insert into app.document_reading (person_id, document_id, number) values (v_person, p_document, v_found.number)
    on conflict (person_id, document_id, number) do update set last_at = excluded.last_at returning last_page into v_page;
  return jsonb_build_object('courseId', v_found.course_id, 'number', v_found.number, 'latest', v_found.latest,
    'canDownload', v_found.can_download, 'content', v_found.content, 'lastPage', v_page,
    'courseTitle', (select content -> 'title' from app.course_versions where course_id = v_found.course_id and number = app.seen_version(v_found.course_id)),
    -- An older one is open, or the newest is opened for the first time after an older one.
    'update', case when v_found.number < v_found.latest or v_opened < v_found.latest then jsonb_build_object('change', (
      select nullif(change, '') from app.item_versions where item_id = p_document and number = v_found.latest
    )) end,
    'lessonIds', (
      select jsonb_agg(lesson_id order by lesson_position) from app.course_materials
      where course_id = v_found.course_id and number = app.seen_version(v_found.course_id) and item_id = p_document
    ));
end $$;

create function app.keep_place(p_document uuid, p_number integer, p_page integer) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_found record;
begin
  select * into v_found from app.readable_document(p_document, p_number);
  if not found then raise exception 'no such document' using errcode = 'DS404'; end if;
  insert into app.document_reading (person_id, document_id, number, last_page)
    values (app.current_person(), p_document, p_number, least(p_page, (v_found.content ->> 'pages')::integer))
    on conflict (person_id, document_id, number) do update set last_page = excluded.last_page, last_at = excluded.last_at;
end $$;

-- As before, and also an older version for a student who opened it, while their course still has the document.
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
    ) reasons;
  end;

-- ---- For a decision about a refund ----

-- Tests started and work submitted since the purchase. Later slices fill it.
create function app.work_used(p_person uuid, p_course uuid, p_since timestamptz) returns table (tests integer, works integer, last_at timestamptz)
  language sql stable security definer set search_path = ''
  begin atomic
    select 0, 0, null::timestamptz;
  end;

create function app.refund_usage(p_refund uuid) returns jsonb
  language plpgsql stable security definer set search_path = '' set jit = off
as $$
begin
  if not app.views_payments() or not exists (select from app.refunds where id = p_refund) then
    raise exception 'no such refund' using errcode = 'DS404';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'courseId', bought.course_id,
      'title', jsonb_build_object('en', bought.title_en, 'zh-HK', bought.title_zh),
      'watchedPercent', watching.percent,
      'lessonsOpened', lessons.opened, 'lessons', lessons.total, 'documentsOpened', documents.opened,
      'testsStarted', work.tests, 'worksSubmitted', work.works,
      'lastUsedAt', to_char(greatest(lessons.last_at, watching.last_at, documents.last_at, work.last_at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
    ) order by bought.place), '[]')
    from (
      select courses.course_id, courses.title_en, courses.title_zh, orders.person_id, orders.paid_at,
        (lines.position, courses.position) as place
      from app.refund_lines parts
      join app.order_lines lines on lines.id = parts.line_id
      join app.order_courses courses on courses.line_id = lines.id
      join app.orders on orders.id = lines.order_id
      where parts.refund_id = p_refund
    ) bought
    cross join lateral (select app.seen_version(bought.course_id) as number) seen
    cross join lateral (
      -- An opened lesson that is no longer in the course counts too, so it can be more than there are.
      select (select count(*) from app.course_versions versions, app.lessons_of(versions.content)
          where versions.course_id = bought.course_id and versions.number = seen.number)::integer as total,
        count(*)::integer as opened, max(progress.last_at) as last_at
      from app.lesson_progress progress
      where progress.person_id = bought.person_id and progress.course_id = bought.course_id and progress.last_at >= bought.paid_at
    ) lessons
    cross join lateral (
      select case when count(*) > 0 then app.percent_of(sum(app.seconds_in(videos.watched)), sum(videos.seconds)) end as percent,
        max(videos.last_at) as last_at
      from (
        select kept.seconds, coalesce(range_agg(parts.part) filter (where parts.part is not null), '{}') as watched, max(playing.last_at) as last_at
        from (
          select distinct videos.id, videos.seconds from app.course_materials materials join app.videos on videos.id = materials.item_id
          where materials.course_id = bought.course_id and materials.number = seen.number and materials.kind = 'video'
        ) kept
        left join app.playbacks playing
          on playing.person_id = bought.person_id and playing.video_id = kept.id and playing.started_at >= bought.paid_at
        left join lateral unnest(playing.watched) parts (part) on true
        group by kept.id, kept.seconds
      ) videos
    ) watching
    cross join lateral (
      select count(distinct reading.document_id)::integer as opened, max(reading.last_at) as last_at
      from app.document_reading reading join app.course_items items on items.id = reading.document_id
      where reading.person_id = bought.person_id and items.course_id = bought.course_id and reading.last_at >= bought.paid_at
    ) documents
    cross join lateral app.work_used(bought.person_id, bought.course_id, bought.paid_at) work
  );
end $$;

grant execute on function app.my_lessons, app.open_lesson, app.mark_lesson, app.start_playback, app.playback_details, app.report_playback,
  app.open_document, app.keep_place, app.refund_usage, app.seconds_in, app.seen_version to dse_request;
grant select on app.my_videos, app.my_lesson_documents, app.my_documents to dse_request;
