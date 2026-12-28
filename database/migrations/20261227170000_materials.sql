-- Videos, documents, and what a lesson holds. Tests and tasks come later and use the same tables for items.
-- An item belongs to one course for ever. It has one draft and finished versions that never change. What a lesson holds
-- is part of the course version, so students see an item only once a course version that names it was approved.

-- ---- Items: documents now, tests and tasks later ----

create table app.course_items (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references app.courses,
  kind text not null check (kind in ('document', 'test', 'task')),
  version integer not null default 1 check (version > 0),
  -- The draft, in the shape of the shared contract.
  content jsonb not null check (content -> 'title' ->> 'en' <> '' and content -> 'title' ->> 'zh-HK' <> ''),
  -- For students, when a finished document replaces an older one.
  change text not null default '' check (char_length(change) <= 300),
  -- The newest finished version.
  latest integer check (latest > 0),
  archived boolean not null default false,
  -- The last save, and which version it replaced. A repeated save is recognised by them.
  saved_by uuid,
  saved_from integer,
  created_at timestamptz(3) not null default clock_timestamp(),
  updated_at timestamptz(3) not null default clock_timestamp()
);
create index on app.course_items (course_id, kind, updated_at desc, id desc);
alter table app.course_items enable row level security;
create trigger fixed after update on app.course_items for each row execute function
  app.keep_unchanged('version', 'content', 'change', 'latest', 'archived', 'saved_by', 'saved_from', 'updated_at');

create table app.item_versions (
  item_id uuid not null references app.course_items,
  number integer not null check (number > 0),
  content jsonb not null,
  change text not null,
  finished_at timestamptz(3) not null default clock_timestamp(),
  primary key (item_id, number)
);
alter table app.item_versions enable row level security;
create trigger fixed after update or delete on app.item_versions for each row execute function app.keep_unchanged();
create trigger kept before truncate on app.item_versions for each statement execute function app.keep_unchanged();
alter table app.course_items add foreign key (id, latest) references app.item_versions (item_id, number);

-- ---- Videos ----

create table app.videos (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references app.courses,
  version integer not null default 1 check (version > 0),
  title jsonb not null check (title ->> 'en' <> '' and title ->> 'zh-HK' <> ''),
  chapters jsonb not null default '[]',
  state text not null default 'waiting' check (state in ('waiting', 'processing', 'ready', 'failed')),
  seconds integer check (seconds > 0),
  -- The video company, and its own name for the video. Another one after an upload that failed.
  company text not null,
  reference text,
  type text not null check (type in ('video/mp4', 'video/quicktime', 'video/webm')),
  bytes bigint not null check (bytes > 0),
  -- When our server last asked the company about it.
  asked_at timestamptz(3),
  archived boolean not null default false,
  saved_by uuid,
  saved_from integer,
  created_at timestamptz(3) not null default clock_timestamp(),
  updated_at timestamptz(3) not null default clock_timestamp(),
  unique (company, reference),
  check ((state = 'ready') = (seconds is not null)),
  check (state = 'waiting' or reference is not null)
);
create index on app.videos (course_id, updated_at desc, id desc);
alter table app.videos enable row level security;

create function app.check_video_step() returns trigger
  language plpgsql set search_path = ''
as $$
begin
  -- A video is never replaced in place. The tutor makes a new one, so that approval sees it.
  if old.state = 'ready' and (new.state, new.seconds, new.reference) is distinct from (old.state, old.seconds, old.reference) then
    raise exception 'a ready video does not change' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger step before update on app.videos for each row execute function app.check_video_step();
create trigger fixed after update or delete on app.videos for each row execute function app.keep_unchanged(
  'version', 'title', 'chapters', 'state', 'seconds', 'reference', 'asked_at', 'archived', 'saved_by', 'saved_from', 'updated_at');

create table app.video_captions (
  video_id uuid not null references app.videos,
  language text not null check (language in ('en', 'zh-HK')),
  -- `[{"from", "to", "text"}]`
  cues jsonb not null,
  primary key (video_id, language)
);
alter table app.video_captions enable row level security;

-- The captions that the company has. It gets those of the course version that students see, never of a draft.
create table app.sent_captions (
  video_id uuid not null references app.videos,
  language text not null check (language in ('en', 'zh-HK')),
  cues jsonb,
  -- Until then, one job is sending others. Two at once could leave the older ones at the company.
  taken_until timestamptz,
  primary key (video_id, language)
);
alter table app.sent_captions enable row level security;

-- ---- What a course version holds ----

-- One row for each material in each lesson. Always made from the content of the version, which stays the only source.
create table app.course_materials (
  course_id uuid not null,
  number integer not null,
  lesson_id uuid not null,
  -- The place of the lesson in the whole course, and of the material in the lesson. They start at 1.
  lesson_position integer not null,
  position integer not null,
  kind text not null check (kind in ('video', 'document', 'test', 'task')),
  item_id uuid not null,
  -- Null for a video, which has no versions.
  item_number integer,
  can_download boolean not null,
  primary key (course_id, number, lesson_position, position),
  foreign key (course_id, number) references app.course_versions on delete cascade
);
create index on app.course_materials (item_id, course_id, number);
alter table app.course_materials enable row level security;

-- A video's title, chapters and captions, as they were when this course version was submitted. The approver and the
-- students see these, so that nothing changes for a student without approval.
create table app.course_version_videos (
  course_id uuid not null,
  number integer not null,
  video_id uuid not null references app.videos,
  title jsonb not null,
  chapters jsonb not null,
  -- By language: `{"en": [cue]}`
  captions jsonb not null,
  primary key (course_id, number, video_id),
  foreign key (course_id, number) references app.course_versions on delete cascade
);
create index on app.course_version_videos (video_id);
alter table app.course_version_videos enable row level security;

-- The lessons of a course's content in order, each with its path in the content.
create function app.lessons_of(p_content jsonb) returns table (
  id uuid, title jsonb, minutes integer, module_id uuid, module_title jsonb, materials jsonb, place integer, path text
)
  language sql immutable
  begin atomic
    select (lesson.value ->> 'id')::uuid, lesson.value -> 'title', (lesson.value ->> 'minutes')::integer,
      (part.value ->> 'id')::uuid, part.value -> 'title', coalesce(lesson.value -> 'materials', '[]'),
      (row_number() over (order by part.place, lesson.place))::integer,
      'modules.' || part.place - 1 || '.lessons.' || lesson.place - 1
    from jsonb_array_elements(p_content -> 'modules') with ordinality as part (value, place)
    cross join lateral jsonb_array_elements(part.value -> 'lessons') with ordinality as lesson (value, place);
  end;

create function app.current_captions(p_video uuid) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    select coalesce(jsonb_object_agg(language, cues), '{}') from app.video_captions where video_id = p_video;
  end;

create function app.keep_course_materials() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.content is distinct from old.content then
    delete from app.course_materials where course_id = new.course_id and number = new.number;
    insert into app.course_materials (course_id, number, lesson_id, lesson_position, position, kind, item_id, item_number, can_download)
      select new.course_id, new.number, lessons.id, lessons.place, material.position, material.value ->> 'kind',
        (material.value ->> 'id')::uuid, (material.value ->> 'number')::integer, coalesce((material.value ->> 'canDownload')::boolean, false)
      from app.lessons_of(new.content) lessons
      cross join lateral jsonb_array_elements(lessons.materials) with ordinality as material (value, position);
  end if;
  if (tg_op = 'UPDATE' and new.state = 'inReview' and old.state <> 'inReview') or (tg_op = 'INSERT' and new.state = 'published') then
    delete from app.course_version_videos where course_id = new.course_id and number = new.number;
    -- A withdrawn version that comes back later gets a number of its own. It was approved with the copies it had.
    if tg_op = 'INSERT' then
      insert into app.course_version_videos (course_id, number, video_id, title, chapters, captions)
        select kept.course_id, new.number, kept.video_id, kept.title, kept.chapters, kept.captions
        from app.course_version_videos kept
        where kept.course_id = new.course_id
          and kept.number = (select max(number) from app.course_versions where course_id = new.course_id and number < new.number)
          and exists (select from app.course_materials where course_id = new.course_id and number = new.number and item_id = kept.video_id);
    end if;
    insert into app.course_version_videos (course_id, number, video_id, title, chapters, captions)
      select distinct on (videos.id) new.course_id, new.number, videos.id, videos.title, videos.chapters, app.current_captions(videos.id)
      from app.course_materials materials join app.videos on videos.id = materials.item_id
      where materials.course_id = new.course_id and materials.number = new.number and materials.kind = 'video'
      on conflict do nothing;
  end if;
  return null;
end $$;
create trigger materials after insert or update of content, state on app.course_versions
  for each row execute function app.keep_course_materials();

-- ---- Which version of a course counts ----

-- The one that students see: the newest that was published, also after the course was withdrawn, because they keep it.
create function app.seen_version(p_course uuid) returns integer
  language sql stable security definer set search_path = ''
  begin atomic
    select max(number) from app.course_versions where course_id = p_course and state = 'published' and public_from <= clock_timestamp();
  end;

-- The one that is written, waits for approval or is planned.
create function app.working_version(p_course uuid) returns integer
  language sql stable security definer set search_path = ''
  begin atomic
    select max(number) from app.course_versions
      where course_id = p_course and (state <> 'published' or public_from > clock_timestamp());
  end;

create function app.teaches(p_course uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select app.holds('tutor') and exists (select from app.courses where id = p_course and owner_id = app.current_person());
  end;

-- A Super admin looks at what they are asked to approve, and at what students see now. Nothing else.
create function app.reviews_material(p_item uuid, p_number integer) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select app.holds('admin') and exists (
      select from app.course_materials
      where item_id = p_item and item_number is not distinct from p_number
        and number in (app.seen_version(course_id), app.working_version(course_id))
    );
  end;

-- May the current person learn with this version of the item now? Its course must be open to them, and must name it.
create function app.learns_with(p_item uuid, p_number integer) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select exists (
      select from app.course_materials
      where item_id = p_item and item_number is not distinct from p_number
        and app.has_course_access(course_id) and number = app.seen_version(course_id)
    );
  end;

-- As before, and also what a lesson holds: an item of this course, not archived, finished or ready, and the same everywhere.
-- Postgres cannot guess how small a course is. It then compiles the query, which takes 2 seconds instead of 10 ms.
create or replace function app.course_problems(p_id uuid, p_content jsonb) returns jsonb
  language sql stable security definer set search_path = '' set jit = off
  begin atomic
    with materials as (
      select lessons.path, material.value, material.value ->> 'kind' as kind, (material.value ->> 'id')::uuid as id,
        (material.value ->> 'number')::integer as number, lessons.place as lesson_position, material.position
      from app.lessons_of(p_content) lessons
      cross join lateral jsonb_array_elements(lessons.materials) with ordinality as material (value, position)
    )
    select coalesce(jsonb_agg(app.field(path, 'INVALID_FORMAT')), '[]')
    from (
      select 'subject' as path
        where not exists (select from app.subjects where key = p_content ->> 'subject' and not hidden)
      union all
      select 'tutors.' || position - 1
        from unnest(app.uuid_list(p_content -> 'tutors')) with ordinality as tutor (id, position)
        where not exists (select from app.live_content live where live.id = tutor.id and live.kind = 'tutors')
      union all
      select 'bundledCourses.' || position - 1
        from unnest(app.uuid_list(p_content -> 'bundledCourses')) with ordinality as bundled (id, position)
        where bundled.id = p_id or bundled.id = any (app.missing_courses(array[bundled.id]))
      union all
      select distinct materials.path || '.materials'
        from materials
        where case materials.kind
          when 'video' then not exists (
            select from app.videos where videos.id = materials.id and course_id = p_id and not archived and state = 'ready'
          )
          else not exists (
            select from app.course_items items join app.item_versions versions on versions.item_id = items.id
            where items.id = materials.id and items.course_id = p_id and items.kind = materials.kind and not archived
              and versions.number = materials.number
          )
        end or exists (
          select from materials earlier
          where earlier.id = materials.id and earlier.value <> materials.value
            and (earlier.lesson_position, earlier.position) < (materials.lesson_position, materials.position)
        )
    ) problems;
  end;

-- What a visitor's query can reach does not hold what lessons hold.
create function app.without_materials(p_content jsonb) returns jsonb
  language sql immutable
  begin atomic
    select jsonb_set(p_content, '{modules}', coalesce((
      select jsonb_agg(jsonb_set(part.value, '{lessons}', coalesce((
        select jsonb_agg(lesson.value - 'materials' order by lesson.place)
        from jsonb_array_elements(part.value -> 'lessons') with ordinality as lesson (value, place)
      ), '[]')) order by part.place)
      from jsonb_array_elements(p_content -> 'modules') with ordinality as part (value, place)
    ), '[]'));
  end;
create or replace view app.public_courses with (security_barrier) as
  select id, slug, first_public_at, number, public_from, app.without_materials(content) as content, type, subject_key, forms,
    exam_year, teaching_language, exam_language, tutor_ids, bundled_ids, price_cents, currency, card, search_text
  from app.live_courses where type <> 'bundle' or cardinality(app.missing_courses(bundled_ids)) = 0;

-- ---- Items: changes ----

-- Every file in the content of an item, with its purpose and its path. Later slices add their kinds.
create function app.files_of(p_kind text, p_content jsonb) returns jsonb
  language sql immutable
  return case
    when p_kind = 'document' and p_content ->> 'fileId' is not null
      then jsonb_build_array(jsonb_build_object('id', p_content -> 'fileId', 'purpose', 'document', 'path', 'fileId'))
    else '[]'
  end;

create function app.keep_draft_files(p_kind text, p_owner uuid, p_files jsonb) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_refused uuid[] := app.use_files(p_kind, p_owner, 0, p_files);
begin
  perform app.refuse_fields((
    select coalesce(jsonb_agg(app.field(value ->> 'path', 'INVALID_FORMAT')), '[]')
    from jsonb_array_elements(p_files) where (value ->> 'id')::uuid = any (v_refused)
  ));
end $$;

-- The files of the draft are now also those of this finished version.
create function app.finish_files(p_owner uuid, p_number integer) returns void
  language sql security definer set search_path = ''
  begin atomic
    insert into app.file_uses (file_id, kind, owner_id, number, is_answer)
      select file_id, kind, owner_id, p_number, is_answer from app.file_uses where owner_id = p_owner and number = 0;
  end;

-- What keeps a draft from being finished. Later slices add their kinds.
create function app.item_problems(p_kind text, p_item uuid, p_content jsonb) returns jsonb
  language sql stable security definer set search_path = ''
  return case
    when p_kind = 'document' and p_content ->> 'fileId' is null then jsonb_build_array(app.field('fileId', 'REQUIRED'))
    else '[]'
  end;

create function app.create_item(p_kind text, p_course uuid, p_content jsonb) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not app.teaches(p_course) then raise exception 'no such course' using errcode = 'DS404'; end if;
  insert into app.course_items (course_id, kind, content) values (p_course, p_kind, p_content) returning id into v_id;
  perform app.keep_draft_files(p_kind, v_id, app.files_of(p_kind, p_content));
  return v_id;
end $$;

-- Locks one item for its tutor. The course comes first, as in every change of a course. Submitting or publishing it then waits.
create function app.lock_item(p_kind text, p_id uuid) returns app.course_items
  language plpgsql security definer set search_path = ''
as $$
declare
  v_item app.course_items;
begin
  perform from app.courses where id = (select course_id from app.course_items where id = p_id) for share;
  select * into v_item from app.course_items where id = p_id and kind = p_kind for update;
  if not found or not app.teaches(v_item.course_id) then raise exception 'no such item' using errcode = 'DS404'; end if;
  return v_item;
end $$;

create function app.save_item(p_kind text, p_id uuid, p_version integer, p_content jsonb, p_change text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_item app.course_items := app.lock_item(p_kind, p_id);
begin
  -- The first reply may have been lost.
  if v_item.saved_by = app.current_person() and v_item.saved_from = p_version and v_item.content = p_content and v_item.change = p_change then
    return;
  end if;
  if v_item.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  if v_item.archived then raise exception 'archived' using errcode = 'DS403'; end if;
  perform app.keep_draft_files(p_kind, p_id, app.files_of(p_kind, p_content));
  update app.course_items set content = p_content, change = p_change, version = version + 1, updated_at = clock_timestamp(),
      saved_by = app.current_person(), saved_from = p_version
    where id = p_id;
end $$;

create function app.is_in_course(p_course uuid, p_item uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select exists (
      select from app.course_materials
      where item_id = p_item and course_id = p_course and number in (app.seen_version(p_course), app.working_version(p_course))
    );
  end;

create function app.act_on_item(p_kind text, p_id uuid, p_action text, p_version integer) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_item app.course_items := app.lock_item(p_kind, p_id);
  v_number integer := coalesce(v_item.latest, 0) + 1;
begin
  if v_item.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  if p_action = 'finish' then
    if v_item.archived then raise exception 'archived' using errcode = 'DS403'; end if;
    if v_item.content = (select content from app.item_versions where item_id = p_id and number = v_item.latest) then
      raise exception 'nothing changed' using errcode = 'DS409';
    end if;
    perform app.refuse_fields(app.item_problems(p_kind, p_id, v_item.content));
    insert into app.item_versions (item_id, number, content, change) values (p_id, v_number, v_item.content, v_item.change);
    perform app.finish_files(p_id, v_number);
    update app.course_items set latest = v_number, change = '' where id = p_id;
  elsif p_action = 'archive' and not v_item.archived then
    if app.is_in_course(v_item.course_id, p_id) then raise exception 'a course names it' using errcode = 'DS403'; end if;
    update app.course_items set archived = true where id = p_id;
  elsif p_action = 'unarchive' and v_item.archived then
    update app.course_items set archived = false where id = p_id;
  else
    raise exception 'not possible now' using errcode = 'DS409';
  end if;
  update app.course_items set version = version + 1, updated_at = clock_timestamp() where id = p_id;
end $$;

-- A tutor's own items.
create view app.managed_items with (security_barrier) as
  select items.id, items.course_id, items.kind, items.version, items.content, items.latest, items.archived, items.updated_at,
    items.content is distinct from latest.content as has_changes
  from app.course_items items left join app.item_versions latest on latest.item_id = items.id and latest.number = items.latest
  where (select app.holds('tutor')) and exists (
    select from app.courses where courses.id = items.course_id and courses.owner_id = (select app.current_person())
  );

create view app.managed_item_versions with (security_barrier) as
  select versions.* from app.item_versions versions
  where exists (select from app.managed_items where managed_items.id = versions.item_id);

-- ---- Videos: changes ----

create function app.create_video(p_course uuid, p_title jsonb, p_type text, p_bytes bigint, p_company text) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not app.teaches(p_course) then raise exception 'no such course' using errcode = 'DS404'; end if;
  insert into app.videos (course_id, title, type, bytes, company) values (p_course, p_title, p_type, p_bytes, p_company) returning id into v_id;
  return v_id;
end $$;

create function app.lock_video(p_id uuid) returns app.videos
  language plpgsql security definer set search_path = ''
as $$
declare
  v_video app.videos;
begin
  perform from app.courses where id = (select course_id from app.videos where id = p_id) for share;
  select * into v_video from app.videos where id = p_id for update;
  if not found or not app.teaches(v_video.course_id) then raise exception 'no such video' using errcode = 'DS404'; end if;
  return v_video;
end $$;

-- What the server needs for an upload. `reference` is null when the company must make a new video first.
create function app.video_to_upload(p_id uuid, p_company text) returns jsonb
  language plpgsql security definer set search_path = ''
as $$
declare
  v_video app.videos := app.lock_video(p_id);
begin
  if v_video.archived then raise exception 'archived' using errcode = 'DS403'; end if;
  if v_video.state in ('processing', 'ready') then raise exception 'its file arrived' using errcode = 'DS409'; end if;
  return jsonb_build_object('type', v_video.type, 'bytes', v_video.bytes, 'oldReference', v_video.reference,
    'reference', case when v_video.state = 'waiting' and v_video.company = p_company then v_video.reference end);
end $$;

-- Saves the company's name for the video. If another request was quicker, returns that one, and ours is not needed.
create function app.name_video(p_id uuid, p_company text, p_old text, p_new text) returns text
  language plpgsql security definer set search_path = ''
as $$
declare
  v_video app.videos := app.lock_video(p_id);
begin
  if v_video.reference is distinct from p_old then return v_video.reference; end if;
  update app.videos set company = p_company, reference = p_new, state = 'waiting', asked_at = null, updated_at = clock_timestamp() where id = p_id;
  return p_new;
end $$;

create function app.save_video(p_id uuid, p_version integer, p_title jsonb, p_chapters jsonb) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_video app.videos := app.lock_video(p_id);
begin
  if v_video.saved_by = app.current_person() and v_video.saved_from = p_version and (v_video.title, v_video.chapters) = (p_title, p_chapters) then
    return;
  end if;
  if v_video.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  if v_video.archived then raise exception 'archived' using errcode = 'DS403'; end if;
  perform app.refuse_fields((
    select coalesce(jsonb_agg(app.field('chapters.' || place - 1 || '.atSeconds', 'INVALID_FORMAT')), '[]')
    from jsonb_array_elements(p_chapters) with ordinality as chapter (value, place)
    where (value ->> 'atSeconds')::integer >= v_video.seconds
  ));
  update app.videos set title = p_title, chapters = p_chapters, version = version + 1, updated_at = clock_timestamp(),
      saved_by = app.current_person(), saved_from = p_version
    where id = p_id;
end $$;

create function app.act_on_video(p_id uuid, p_action text, p_version integer) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_video app.videos := app.lock_video(p_id);
begin
  if v_video.version <> p_version or p_action not in ('archive', 'unarchive') or v_video.archived = (p_action = 'archive') then
    raise exception 'changed since' using errcode = 'DS409';
  end if;
  if p_action = 'archive' and app.is_in_course(v_video.course_id, p_id) then raise exception 'a course names it' using errcode = 'DS403'; end if;
  update app.videos set archived = p_action = 'archive', version = version + 1, updated_at = clock_timestamp() where id = p_id;
end $$;

-- `p_cues` is null to remove them. Saving the same again changes nothing.
create function app.save_captions(p_id uuid, p_language text, p_cues jsonb) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_video app.videos := app.lock_video(p_id);
begin
  if (select cues from app.video_captions where video_id = p_id and language = p_language) is not distinct from p_cues then return; end if;
  if v_video.archived then raise exception 'archived' using errcode = 'DS403'; end if;
  delete from app.video_captions where video_id = p_id and language = p_language;
  if p_cues is not null then insert into app.video_captions (video_id, language, cues) values (p_id, p_language, p_cues); end if;
  update app.videos set version = version + 1, updated_at = clock_timestamp() where id = p_id;
end $$;

create view app.managed_videos with (security_barrier) as
  select videos.id, videos.course_id, videos.version, videos.title, videos.state, videos.seconds, videos.chapters, videos.archived, videos.updated_at,
    array(select language from app.video_captions where video_id = videos.id order by language) as captions
  from app.videos
  where (select app.holds('tutor')) and exists (
    select from app.courses where courses.id = videos.course_id and courses.owner_id = (select app.current_person())
  );

-- The company's name for a video that is not final, if nobody asked the company in the last `p_wait`. Otherwise null.
create function app.ask_about_video(p_id uuid, p_company text, p_wait interval) returns text
  language sql security definer set search_path = ''
  begin atomic
    update app.videos set asked_at = clock_timestamp()
      where id = p_id and app.teaches(course_id) and company = p_company and reference is not null and state in ('waiting', 'processing')
        and (asked_at is null or asked_at <= clock_timestamp() - p_wait)
      returning reference;
  end;

-- What the company says, and nobody else, as `dse_jobs`. A ready video stays as it is: `changed` then means that a person has to look.
create function app.apply_video_report(p_company text, p_reference text, p_state text, p_seconds integer) returns text
  language plpgsql security definer set search_path = ''
as $$
declare
  v_video app.videos;
begin
  select * into v_video from app.videos where company = p_company and reference = p_reference for update;
  if not found then return 'unknown'; end if;
  if v_video.state = 'ready' then
    return case when p_state = 'ready' and p_seconds = v_video.seconds then 'same' else 'changed' end;
  end if;
  if v_video.state = p_state then return 'same'; end if;
  update app.videos set state = p_state, seconds = case when p_state = 'ready' then p_seconds end, updated_at = clock_timestamp()
    where id = v_video.id;
  return 'applied';
end $$;

-- What a player needs, for the tutor or for a Super admin who reviews it. The first sees the captions as they are now, and
-- the second those kept with the version that waits for approval, or else with the one that students see.
create function app.video_to_preview(p_id uuid) returns jsonb
  language plpgsql stable security definer set search_path = ''
as $$
declare
  v_video app.videos;
  v_captions jsonb;
begin
  select * into v_video from app.videos where id = p_id;
  if not found then raise exception 'no such video' using errcode = 'DS404'; end if;
  if not app.teaches(v_video.course_id) then
    if not app.reviews_material(p_id, null) then raise exception 'no such video' using errcode = 'DS404'; end if;
    select captions into v_captions from app.course_version_videos
      where course_id = v_video.course_id and video_id = p_id
        and number in (app.working_version(v_video.course_id), app.seen_version(v_video.course_id))
      order by number desc limit 1;
  end if;
  if v_video.state <> 'ready' then raise exception 'not ready' using errcode = 'DS409'; end if;
  return jsonb_build_object('company', v_video.company, 'reference', v_video.reference, 'seconds', v_video.seconds,
    'captions', coalesce(v_captions, app.current_captions(p_id)));
end $$;

-- Captions that the company does not have yet as students see them. `cues` is null for those it must remove.
create function app.captions_to_send(p_company text, p_most integer, p_lease interval)
  returns table (video_id uuid, reference text, language text, cues jsonb)
  language sql security definer set search_path = ''
  begin atomic
    with due as (
      select videos.id, videos.reference, languages.language, kept.captions -> languages.language as cues
      from app.course_version_videos kept
      join app.videos on videos.id = kept.video_id
      cross join (values ('en'), ('zh-HK')) as languages (language)
      left join app.sent_captions sent on sent.video_id = videos.id and sent.language = languages.language
      where videos.company = p_company and videos.state = 'ready' and kept.number = app.seen_version(kept.course_id)
        and sent.cues is distinct from kept.captions -> languages.language
      order by videos.id, languages.language limit p_most
    ), taken as (
      insert into app.sent_captions as sent (video_id, language, taken_until)
        select id, due.language, clock_timestamp() + p_lease from due
        on conflict (video_id, language) do update set taken_until = excluded.taken_until
          where sent.taken_until is null or sent.taken_until <= clock_timestamp()
        returning sent.video_id, sent.language
    )
    select due.id, due.reference, due.language, due.cues
    from due join taken on taken.video_id = due.id and taken.language = due.language;
  end;

create function app.captions_sent(p_video uuid, p_language text, p_cues jsonb) returns void
  language sql security definer set search_path = ''
  begin atomic
    update app.sent_captions set cues = p_cues, taken_until = null where video_id = p_video and language = p_language;
  end;

-- ---- One material, for its tutor and for whoever approves the course ----

-- Exactly the version that a lesson names, or the newest finished one. Null if this person may not see it.
create function app.review_material(p_course uuid, p_item uuid, p_number integer) returns jsonb
  language plpgsql stable security definer set search_path = ''
as $$
declare
  v_teaches boolean := app.teaches(p_course);
  v_item app.course_items;
  v_video app.videos;
  v_kept app.course_version_videos;
  v_number integer := p_number;
begin
  select * into v_video from app.videos where id = p_item and course_id = p_course;
  if found then
    if not v_teaches and not app.reviews_material(p_item, null) then return null; end if;
    if not v_teaches then
      select * into v_kept from app.course_version_videos
        where course_id = p_course and video_id = p_item and number in (app.working_version(p_course), app.seen_version(p_course))
        order by number desc limit 1;
    end if;
    return jsonb_build_object('kind', 'video', 'id', v_video.id, 'version', v_video.version, 'state', v_video.state, 'seconds', v_video.seconds,
      'archived', v_video.archived, 'updatedAt', v_video.updated_at,
      'title', coalesce(v_kept.title, v_video.title), 'chapters', coalesce(v_kept.chapters, v_video.chapters),
      'captions', (select coalesce(jsonb_agg(key order by key), '[]') from jsonb_object_keys(coalesce(v_kept.captions, app.current_captions(p_item))) key));
  end if;
  select * into v_item from app.course_items where id = p_item and course_id = p_course;
  if not found then return null; end if;
  if v_number is null then
    v_number := case when v_teaches then v_item.latest else (
      select item_number from app.course_materials
      where course_id = p_course and item_id = p_item and number in (app.working_version(p_course), app.seen_version(p_course))
      order by number desc limit 1
    ) end;
  end if;
  if v_number is null or not (v_teaches or app.reviews_material(p_item, v_number)) then return null; end if;
  return (
    select jsonb_build_object('kind', v_item.kind, 'id', v_item.id, 'number', v_number, 'version', v_item.version, 'latest', v_item.latest,
      'hasChanges', false, 'archived', v_item.archived, 'updatedAt', v_item.updated_at, 'content', versions.content,
      'versions', (
        select jsonb_agg(jsonb_build_object('number', number, 'content', content, 'finishedAt', finished_at, 'change', change) order by number desc)
        from app.item_versions where item_id = p_item and number <= v_number
      ))
    from app.item_versions versions where item_id = p_item and number = v_number
  );
end $$;

-- As before, and also for the tutor of the course, for whoever approves it, and for a student whose course names the document.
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
      select materials.can_download
        from app.file_uses uses join app.course_materials materials on materials.item_id = uses.owner_id and materials.item_number = uses.number
        where uses.file_id = p_file and uses.kind = 'document'
          and app.has_course_access(materials.course_id) and materials.number = app.seen_version(materials.course_id)
    ) reasons;
  end;

grant execute on function app.create_item, app.save_item, app.act_on_item, app.create_video, app.video_to_upload, app.name_video,
  app.save_video, app.act_on_video, app.save_captions, app.ask_about_video, app.video_to_preview, app.review_material to dse_request;
grant execute on function app.without_materials to dse_request;
grant select on app.managed_items, app.managed_item_versions, app.managed_videos to dse_request;
grant execute on function app.apply_video_report, app.captions_to_send, app.captions_sent to dse_jobs;
