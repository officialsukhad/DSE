-- A student's notes, highlights and bookmarks, their folders, and news about a document that they read.
-- Notes are private: no function or view gives them to anyone but the student.

create table app.note_folders (
  person_id uuid not null references identity.users on delete restrict,
  id uuid not null,
  name text not null check (length(name) between 1 and 100),
  primary key (person_id, id)
);
alter table app.note_folders enable row level security;

create table app.notes (
  person_id uuid not null references identity.users on delete restrict,
  -- The page makes it. It belongs to its student, so that nobody learns whether someone else has the same.
  id uuid not null,
  version integer not null default 1 check (version > 0),
  kind text not null check (kind in ('note', 'highlight', 'bookmark')),
  text text check (length(text) <= 10000),
  colour text not null check (colour in ('yellow', 'green', 'blue', 'pink')),
  folder_id uuid,
  place text not null check (place in ('lesson', 'document', 'none')),
  course_id uuid references app.courses,
  lesson_id uuid,
  video_id uuid references app.videos,
  at_seconds integer check (at_seconds >= 0),
  document_id uuid,
  number integer,
  page integer check (page > 0),
  areas jsonb,
  quote text check (length(quote) <= 2000),
  created_at timestamptz(3) not null default clock_timestamp(),
  updated_at timestamptz(3) not null default clock_timestamp(),
  primary key (person_id, id),
  foreign key (person_id, folder_id) references app.note_folders on delete set null (folder_id),
  foreign key (document_id, number) references app.item_versions (item_id, number),
  check (kind <> 'note' or text is not null),
  check (case place
    when 'lesson' then num_nulls(course_id, lesson_id) = 0 and num_nonnulls(document_id, number, page, areas, quote) = 0
    when 'document' then num_nulls(course_id, document_id, number, page, areas) = 0 and num_nonnulls(lesson_id, video_id, at_seconds) = 0
    else num_nonnulls(course_id, lesson_id, video_id, at_seconds, document_id, number, page, areas, quote) = 0
  end)
);
create index on app.notes (person_id, updated_at desc, id desc);
create index on app.notes (person_id, document_id) where document_id is not null;
create index on app.notes (person_id, lesson_id) where lesson_id is not null;
create index on app.notes (person_id, folder_id) where folder_id is not null;
alter table app.notes enable row level security;
-- A note never moves to another place by itself.
create trigger fixed after update on app.notes for each row
  execute function app.keep_unchanged('version', 'kind', 'text', 'colour', 'folder_id', 'updated_at');

-- ---- What the student reads ----

create view app.my_note_folders with (security_barrier) as
  select id, name, (select count(*)::integer from app.notes where notes.person_id = folders.person_id and notes.folder_id = folders.id) as notes
  from app.note_folders folders where person_id = (select app.current_person());

-- `quote` comes from the course, so it is only here while the course is open to the student.
-- `rank` is the order on a page, or in a video.
create view app.my_notes with (security_barrier) as
  select id, version, kind, text, colour, folder_id, place, course_id, lesson_id, video_id, at_seconds, document_id, number, page, areas,
    case when course_id in (select course_id from app.my_courses where state = 'active') then quote end as quote, created_at, updated_at,
    case place
      when 'document' then page::bigint * 10000 + coalesce(floor((areas -> 0 ->> 'y')::numeric * 9999), 0)::bigint
      else coalesce(at_seconds, -1)
    end as rank
  from app.notes where person_id = (select app.current_person());

-- The names of the places of these notes, and whether each still opens.
create function app.places_of_notes(p_ids uuid[]) returns table (id uuid, title jsonb, can_open boolean)
  language sql stable security definer set search_path = '' set jit = off
  begin atomic
    select notes.id,
      case notes.place
        when 'document' then (select content -> 'title' from app.item_versions where item_id = notes.document_id and number = notes.number)
        -- As it was called last, also when it is no longer in the course.
        when 'lesson' then (
          select lessons.title from app.course_versions versions cross join lateral app.lessons_of(versions.content) lessons
          where versions.course_id = notes.course_id and versions.state = 'published' and versions.public_from <= clock_timestamp()
            and lessons.id = notes.lesson_id
          order by versions.number desc limit 1
        )
      end,
      case notes.place
        when 'document' then exists (select from app.readable_document(notes.document_id, notes.number))
        when 'lesson' then app.has_lesson(notes.course_id, notes.lesson_id)
        else false
      end
    from app.notes where person_id = app.current_person() and notes.id = any (p_ids);
  end;

-- ---- Changes ----

create function app.check_folder(p_folder uuid) returns void
  language plpgsql stable security definer set search_path = ''
as $$
begin
  if p_folder is not null and not exists (select from app.note_folders where person_id = app.current_person() and id = p_folder) then
    perform app.refuse_fields(jsonb_build_array(app.field('folderId', 'INVALID_FORMAT')));
  end if;
end $$;

-- `p_place` is as in the agreement. The same identifier makes one note, however often it is sent.
create function app.create_note(p_id uuid, p_kind text, p_text text, p_colour text, p_folder uuid, p_place jsonb, p_most integer) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.current_person();
  v_note app.notes;
  v_earlier app.notes;
  v_document record;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('notes:' || v_person, 0));
  v_note.place := p_place ->> 'kind';
  if v_note.place = 'lesson' then
    v_note.course_id := p_place ->> 'courseId';
    v_note.lesson_id := p_place ->> 'lessonId';
    v_note.video_id := p_place ->> 'videoId';
    v_note.at_seconds := p_place ->> 'atSeconds';
  elsif v_note.place = 'document' then
    v_note.document_id := p_place ->> 'documentId';
    v_note.number := p_place ->> 'number';
    v_note.page := p_place ->> 'page';
    v_note.areas := p_place -> 'areas';
    v_note.quote := p_place ->> 'quote';
  end if;
  select * into v_earlier from app.notes where person_id = v_person and id = p_id;
  if found then
    -- Changed since, or the same. Otherwise two notes have one identifier, and neither may be lost quietly.
    if v_earlier.version > 1 or (v_earlier.kind, v_earlier.text, v_earlier.colour, v_earlier.folder_id, v_earlier.place, v_earlier.lesson_id,
        v_earlier.video_id, v_earlier.at_seconds, v_earlier.document_id, v_earlier.number, v_earlier.page, v_earlier.areas, v_earlier.quote)
      is not distinct from (p_kind, p_text, p_colour, p_folder, v_note.place, v_note.lesson_id,
        v_note.video_id, v_note.at_seconds, v_note.document_id, v_note.number, v_note.page, v_note.areas, v_note.quote) then
      return;
    end if;
    raise exception 'another note has this identifier' using errcode = 'DS409';
  end if;
  if v_note.place = 'lesson' and not (app.has_lesson(v_note.course_id, v_note.lesson_id) and (v_note.video_id is null or exists (
    select from app.course_materials where course_id = v_note.course_id and number = app.seen_version(v_note.course_id)
      and lesson_id = v_note.lesson_id and item_id = v_note.video_id and kind = 'video'
  ))) then
    raise exception 'no such lesson' using errcode = 'DS404';
  end if;
  if v_note.place = 'document' then
    select * into v_document from app.readable_document(v_note.document_id, v_note.number);
    if not found then raise exception 'no such document' using errcode = 'DS404'; end if;
    if v_note.page > (v_document.content ->> 'pages')::integer then
      perform app.refuse_fields(jsonb_build_array(app.field('place.page', 'INVALID_FORMAT')));
    end if;
    v_note.course_id := v_document.course_id;
    -- Someone with a note on this version has read it, and can open it after the next one.
    insert into app.document_reading (person_id, document_id, number) values (v_person, v_note.document_id, v_note.number) on conflict do nothing;
  end if;
  perform app.check_folder(p_folder);
  if (select count(*) from app.notes where person_id = v_person) >= p_most then
    raise exception 'too many notes' using errcode = 'DS403';
  end if;
  insert into app.notes (person_id, id, kind, text, colour, folder_id, place, course_id, lesson_id, video_id, at_seconds, document_id, number, page, areas, quote)
    values (v_person, p_id, p_kind, p_text, p_colour, p_folder, v_note.place, v_note.course_id, v_note.lesson_id, v_note.video_id, v_note.at_seconds,
      v_note.document_id, v_note.number, v_note.page, v_note.areas, v_note.quote);
end $$;

create function app.save_note(p_id uuid, p_version integer, p_kind text, p_text text, p_colour text, p_folder uuid) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_note app.notes;
  v_is_same boolean;
begin
  select * into v_note from app.notes where person_id = app.current_person() and id = p_id for update;
  if not found then raise exception 'no such note' using errcode = 'DS404'; end if;
  v_is_same := (v_note.kind, v_note.text, v_note.colour, v_note.folder_id) is not distinct from (p_kind, p_text, p_colour, p_folder);
  if v_is_same and p_version in (v_note.version, v_note.version - 1) then return; end if;
  if p_version <> v_note.version then raise exception 'changed since' using errcode = 'DS409'; end if;
  perform app.check_folder(p_folder);
  update app.notes set version = version + 1, kind = p_kind, text = p_text, colour = p_colour, folder_id = p_folder, updated_at = clock_timestamp()
    where person_id = v_note.person_id and id = p_id;
end $$;

create function app.delete_note(p_id uuid) returns void
  language sql security definer set search_path = ''
  begin atomic
    delete from app.notes where person_id = app.current_person() and id = p_id;
  end;

create function app.save_note_folder(p_id uuid, p_name text, p_most integer) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.current_person();
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('notes:' || v_person, 0));
  update app.note_folders set name = p_name where person_id = v_person and id = p_id;
  if found then return; end if;
  if (select count(*) from app.note_folders where person_id = v_person) >= p_most then
    raise exception 'too many folders' using errcode = 'DS403';
  end if;
  insert into app.note_folders (person_id, id, name) values (v_person, p_id, p_name);
end $$;

-- Its notes stay, without a folder.
create function app.delete_note_folder(p_id uuid) returns void
  language sql security definer set search_path = ''
  begin atomic
    delete from app.note_folders where person_id = app.current_person() and id = p_id;
  end;

-- ---- A document has a newer version ----

alter table app.notifications
  drop constraint notifications_kind_check,
  add column document_id uuid,
  add column document_number integer,
  add foreign key (document_id, document_number) references app.item_versions (item_id, number),
  add constraint notifications_kind_check check (
    case kind
      when 'ticketReply' then ticket_id is not null and num_nonnulls(order_id, course_id, document_id) = 0
      when 'enrolmentOpen' then course_id is not null and num_nonnulls(order_id, ticket_id, document_id) = 0
      when 'documentUpdated' then num_nulls(document_id, document_number) = 0 and num_nonnulls(order_id, ticket_id, course_id) = 0
      else kind in ('orderPaid', 'orderUnderReview', 'orderExpired', 'refundPaid', 'refundRefused')
        and order_id is not null and num_nonnulls(ticket_id, course_id, document_id) = 0
    end
  );
create index on app.notifications (document_id) where document_id is not null;

-- A course may be published at a set time, so a job looks at what students see now. It tells each reader of an older
-- version once for each new one.
create function app.tell_readers() returns integer
  language plpgsql security definer set search_path = '' set jit = off
as $$
declare
  v_count integer;
begin
  insert into app.notifications (person_id, kind, document_id, document_number, cause_id)
    select distinct reading.person_id, 'documentUpdated', materials.item_id, materials.item_number,
      pg_catalog.md5(materials.item_id || ':' || materials.item_number)::uuid
    from app.document_reading reading
    join app.course_materials materials on materials.item_id = reading.document_id and materials.item_number > reading.number
    where materials.kind = 'document' and materials.number = app.seen_version(materials.course_id)
      and exists (
        select from app.course_access access where access.person_id = reading.person_id and access.course_id = materials.course_id
          and app.access_state(access.starts_at, access.ends_at, access.withdrawn_at) = 'active'
      )
      and not exists (
        select from app.document_reading newer
        where newer.person_id = reading.person_id and newer.document_id = reading.document_id and newer.number >= materials.item_number
      )
    on conflict do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

create or replace view app.my_notifications with (security_barrier) as
  select notices.id, notices.created_at, notices.read_at, notices.kind, notices.order_id, orders.number as order_number,
    notices.ticket_id, tickets.number as ticket_number, courses.slug,
    case when notices.document_id is not null then (
      select content -> 'title' from app.item_versions where item_id = notices.document_id and number = notices.document_number
    ) else (
      -- The name that visitors saw last, also when the course is hidden now.
      select versions.content -> 'title' from app.course_versions versions
      where versions.course_id = notices.course_id and versions.state = 'published' and versions.public_from <= now()
      order by versions.number desc limit 1
    ) end as title,
    notices.document_id
  from app.notifications notices
  left join app.orders on orders.id = notices.order_id
  left join app.tickets on tickets.id = notices.ticket_id
  left join app.courses on courses.id = notices.course_id
  where notices.person_id = (select app.current_person());

-- As before, and also when a course with materials opens at a set time: its readers are told, and its captions are sent.
create or replace function app.plan_wake(p_least interval, p_compare interval) returns integer
  language sql security definer set search_path = ''
  begin atomic
    update app.job_clock set wake_at = next.at
      from (
        select greatest(min(due.at), clock_timestamp() + p_least) as at from (
          select due_at from app.outbox where done_at is null and set_aside_at is null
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

grant select on app.my_note_folders, app.my_notes to dse_request;
grant execute on function app.places_of_notes, app.create_note, app.save_note, app.delete_note, app.save_note_folder, app.delete_note_folder to dse_request;
grant execute on function app.tell_readers to dse_jobs;
