-- S09: discussions between signed-in students, and looking after them.
-- Others only ever see a chosen name. Which account is behind it is in no view, and the server turns it into a mark that
-- is another one for each reader. Everything is read through the views below, which ask again on each read who may.

alter table app.audit_events drop constraint audit_events_action_check;
alter table app.audit_events add constraint audit_events_action_check
  check (action ~ '^(staff|account|course|content|subject|commerce|ticket|question|community|game|campaign|finance|site|ai|personalData)\.[a-zA-Z]+$');

-- What staff can change without a new version of the site. One row. The page for it comes with S13.
create table app.site_settings (
  is_only boolean primary key default true check (is_only),
  version integer not null default 1 check (version > 0),
  support_from text not null default '10:00' check (support_from ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  support_to text not null default '18:00' check (support_to ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  holidays date[] not null default '{}' check (cardinality(holidays) <= 60),
  community_open boolean not null default true,
  game_open boolean not null default true,
  maintenance jsonb not null default '{"state": "off", "startsAt": null, "endsAt": null, "message": {"en": "", "zh-HK": ""}}',
  check (support_from < support_to)
);
alter table app.site_settings enable row level security;
insert into app.site_settings default values;

-- ---- Who takes part ----

create table app.community_profiles (
  person_id uuid primary key references identity.users on delete restrict,
  pseudonym text not null check (char_length(pseudonym) between 3 and 30),
  -- Names that differ only in capitals, width or spaces are the same.
  pseudonym_key text not null unique generated always as (lower(regexp_replace(normalize(pseudonym, NFKC), '\s', '', 'g'))) stored,
  renamed_at timestamptz(3) not null default clock_timestamp(),
  accepted_version integer not null check (accepted_version > 0),
  accepted_at timestamptz(3) not null default clock_timestamp()
);
alter table app.community_profiles enable row level security;

-- ---- Boards ----

create table app.boards (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1 check (version > 0),
  kind text not null check (kind in ('global', 'subject', 'group', 'course')),
  -- A course board has the name of its course.
  title jsonb,
  description jsonb,
  subject text references app.subjects (key) on update cascade,
  course_id uuid unique references app.courses,
  slow_mode_seconds integer not null default 0 check (slow_mode_seconds between 0 and 3600),
  is_held_first boolean not null default false,
  is_open boolean not null default true,
  created_at timestamptz(3) not null default clock_timestamp(),
  check ((kind = 'course') = (course_id is not null)),
  check ((kind = 'course') = (title is null)),
  check ((kind = 'subject') = (subject is not null))
);
create unique index one_global_board on app.boards (kind) where kind = 'global';
create index on app.boards (created_at desc, id desc);
create index on app.boards (subject) where subject is not null;
alter table app.boards enable row level security;
insert into app.boards (kind, title) values ('global', '{"en": "Everyone", "zh-HK": "全體同學"}');

create function app.add_course_board() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  insert into app.boards (kind, course_id) values ('course', new.id);
  return null;
end $$;
create trigger board after insert on app.courses for each row execute function app.add_course_board();
insert into app.boards (kind, course_id) select 'course', id from app.courses;

create table app.board_members (
  board_id uuid not null references app.boards on delete cascade,
  person_id uuid not null references identity.users on delete restrict,
  joined_at timestamptz(3) not null default clock_timestamp(),
  primary key (board_id, person_id)
);
create index on app.board_members (person_id);
alter table app.board_members enable row level security;

-- ---- Threads and posts ----

create table app.threads (
  id uuid primary key,
  board_id uuid not null references app.boards,
  title text not null check (char_length(title) between 5 and 150),
  tags text[] not null check (cardinality(tags) <= 5),
  version integer not null default 1 check (version > 0),
  created_at timestamptz(3) not null default clock_timestamp(),
  -- Of what everyone can see.
  last_post_at timestamptz(3) not null default clock_timestamp(),
  is_pinned boolean not null default false,
  is_locked boolean not null default false,
  answer_id uuid
);
create index on app.threads (board_id, created_at desc, id desc);
create index on app.threads (board_id, last_post_at desc, id desc);
create index on app.threads using gin (tags);
alter table app.threads enable row level security;

create table app.posts (
  id uuid primary key,
  thread_id uuid not null references app.threads,
  position bigint generated always as identity,
  is_first boolean not null,
  -- Always one of the same thread.
  parent_id uuid,
  author_id uuid not null references identity.users on delete restrict,
  -- Null some time after its author deleted it.
  body text check (char_length(body) between 1 and 5000),
  revision integer not null default 1 check (revision > 0),
  revised_at timestamptz(3) not null default clock_timestamp(),
  created_at timestamptz(3) not null default clock_timestamp(),
  state text not null check (state in ('visible', 'held', 'hidden', 'removed', 'deleted')),
  -- Hidden because several people reported it, and nobody has decided yet.
  is_hidden_by_reports boolean not null default false,
  deleted_at timestamptz(3),
  unique (thread_id, id),
  foreign key (thread_id, parent_id) references app.posts (thread_id, id),
  check (not is_first or parent_id is null),
  check (parent_id <> id),
  check ((state = 'deleted') = (deleted_at is not null)),
  check (body is not null or state = 'deleted'),
  check (not is_hidden_by_reports or state = 'hidden')
);
alter table app.threads add foreign key (id, answer_id) references app.posts (thread_id, id);
create unique index first_post on app.posts (thread_id) where is_first;
create index on app.posts (thread_id, position);
create index on app.posts (parent_id) where parent_id is not null;
create index on app.posts (author_id, created_at desc);
create index on app.posts (deleted_at) where deleted_at is not null and body is not null;
alter table app.posts enable row level security;
create trigger fixed after update on app.posts for each row execute function
  app.keep_unchanged('body', 'revision', 'revised_at', 'state', 'is_hidden_by_reports', 'deleted_at');

-- What a post said before it was changed.
create table app.post_revisions (
  post_id uuid not null references app.posts on delete cascade,
  revision integer not null,
  at timestamptz(3) not null,
  body text not null,
  -- Of its thread, for the first post.
  title text,
  primary key (post_id, revision)
);
alter table app.post_revisions enable row level security;

create table app.post_helpful (
  post_id uuid not null references app.posts on delete cascade,
  person_id uuid not null references identity.users on delete restrict,
  primary key (post_id, person_id)
);
create index on app.post_helpful (person_id);
alter table app.post_helpful enable row level security;

create table app.thread_marks (
  person_id uuid not null references identity.users on delete restrict,
  thread_id uuid not null references app.threads on delete cascade,
  is_saved boolean not null default false,
  is_followed boolean not null default false,
  is_muted boolean not null default false,
  primary key (person_id, thread_id)
);
create index on app.thread_marks (thread_id) where is_followed;
alter table app.thread_marks enable row level security;

create table app.blocks (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references identity.users on delete restrict,
  blocked_id uuid not null references identity.users on delete restrict,
  blocked_at timestamptz(3) not null default clock_timestamp(),
  unique (person_id, blocked_id),
  check (person_id <> blocked_id)
);
create index on app.blocks (blocked_id);
alter table app.blocks enable row level security;

-- ---- Looking after them ----

create table app.moderation_cases (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1 check (version > 0),
  kind text not null check (kind in ('report', 'held', 'appeal')),
  post_id uuid not null references app.posts,
  state text not null default 'open' check (state in ('open', 'closed')),
  created_at timestamptz(3) not null default clock_timestamp(),
  -- Why the server held it. Null when the board holds every post.
  held_for text check (held_for in ('personalDetails')),
  -- The decision that an appeal is about, and what the author wrote.
  decision_id uuid unique,
  appeal text check (char_length(appeal) between 1 and 2000),
  is_unsafe boolean not null default false,
  check ((kind = 'appeal') = (decision_id is not null)),
  check ((kind = 'appeal') = (appeal is not null))
);
create unique index one_open_case on app.moderation_cases (post_id, kind) where state = 'open' and kind <> 'appeal';
create index on app.moderation_cases (state, is_unsafe desc, created_at, id);
create index on app.moderation_cases (post_id);
alter table app.moderation_cases enable row level security;

create table app.post_reports (
  post_id uuid not null references app.posts,
  person_id uuid not null references identity.users on delete restrict,
  case_id uuid not null references app.moderation_cases,
  reason text not null check (reason in ('bullying', 'personalDetails', 'cheating', 'spam', 'unsafe', 'offTopic', 'other')),
  note text check (char_length(note) between 1 and 1000),
  reported_at timestamptz(3) not null default clock_timestamp(),
  -- False from someone who was limited then.
  counts boolean not null,
  primary key (post_id, person_id)
);
create index on app.post_reports (case_id);
create index on app.post_reports (person_id);
alter table app.post_reports enable row level security;

create table app.decisions (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references app.moderation_cases,
  post_id uuid not null references app.posts,
  -- Whom it is about, who is the author.
  person_id uuid not null references identity.users on delete restrict,
  kind text not null check (kind in ('hide', 'remove', 'limit', 'suspend')),
  reason text not null check (reason in ('bullying', 'personalDetails', 'cheating', 'spam', 'unsafe', 'offTopic', 'other')),
  at timestamptz(3) not null default clock_timestamp(),
  until timestamptz(3),
  decided_by uuid references identity.users on delete set null,
  appeal text not null default 'none' check (appeal in ('none', 'waiting', 'upheld', 'overturned')),
  -- Also when staff took it back without an appeal.
  ended_at timestamptz(3),
  check ((kind in ('limit', 'suspend')) = (until is not null))
);
alter table app.moderation_cases add foreign key (decision_id) references app.decisions;
create index on app.decisions (person_id, at desc, id desc);
create index on app.decisions (post_id);
create index on app.decisions (case_id);
alter table app.decisions enable row level security;

create table app.moderation_actions (
  id bigint generated always as identity primary key,
  case_id uuid not null references app.moderation_cases,
  at timestamptz(3) not null default clock_timestamp(),
  actor_id uuid references identity.users on delete set null,
  action text not null,
  reason text,
  note text not null check (char_length(note) between 1 and 1000)
);
create index on app.moderation_actions (case_id, id);
alter table app.moderation_actions enable row level security;

-- ---- Rules ----

-- The published page `community`. 0 while there is none.
create function app.guidelines_version() returns integer
  language sql stable security definer set search_path = ''
  begin atomic
    select coalesce((select number from app.live_content where kind = 'pages' and slug = 'community'), 0);
  end;

-- `active`, `limited` or `suspended`, and until when.
create function app.community_state(p_person uuid) returns table (state text, until timestamptz)
  language sql stable security definer set search_path = ''
  begin atomic
    select coalesce(found.state, 'active'), found.until from (values (true)) one (row)
    left join lateral (
      select case kind when 'suspend' then 'suspended' else 'limited' end as state, max(decisions.until) as until from app.decisions
      where person_id = p_person and kind in ('limit', 'suspend') and ended_at is null and decisions.until > clock_timestamp()
      group by kind order by kind desc limit 1
    ) found on true;
  end;

-- First in every request about the community.
create function app.enter_community() returns void
  language plpgsql stable security definer set search_path = ''
as $$
begin
  if not (app.holds('student') or app.holds('tutor')) then raise exception 'not for them' using errcode = 'DS403'; end if;
  if not (select community_open from app.site_settings) then raise exception 'closed' using errcode = 'DS503'; end if;
end $$;

-- What the current person may read. `is_team` is for their own course. A group is listed for everyone, and read by its members.
create function app.my_boards() returns table (id uuid, is_member boolean, reads boolean, is_team boolean)
  language sql stable security definer set search_path = ''
  begin atomic
    select boards.id, true, true, false from app.boards where boards.kind in ('global', 'subject') and app.holds('student')
    union all
    select boards.id, members.person_id is not null, members.person_id is not null, false
    from app.boards left join app.board_members members on members.board_id = boards.id and members.person_id = app.current_person()
    where boards.kind = 'group' and app.holds('student')
    union all
    select boards.id, true, true, app.teaches(boards.course_id) from app.boards
    where boards.course_id in (
      select course_id from app.course_access where person_id = app.current_person() and app.holds('student')
      union select courses.id from app.courses where owner_id = app.current_person()
    ) and app.seen_version(boards.course_id) is not null and (app.teaches(boards.course_id) or (app.holds('student') and app.has_course_access(boards.course_id)));
  end;

create function app.board_title(p_board uuid) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    select coalesce(boards.title, (
      select versions.content -> 'title' from app.course_versions versions
      where versions.course_id = boards.course_id and versions.number = coalesce(app.seen_version(boards.course_id), app.working_version(boards.course_id))
    )) from app.boards where boards.id = p_board;
  end;

create view app.my_board_list with (security_barrier) as
  select boards.id, boards.kind, app.board_title(boards.id) as title, boards.description, boards.subject, boards.course_id, mine.is_member,
    mine.reads and boards.is_open and app.guidelines_version() > 0 and (select state from app.community_state((select app.current_person()))) <> 'suspended' as can_post,
    boards.slow_mode_seconds, boards.is_open, mine.reads, mine.is_team
  from app.my_boards() mine join app.boards on boards.id = mine.id;

create function app.are_apart(p_one uuid, p_other uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select exists (select from app.blocks where (person_id = p_one and blocked_id = p_other) or (person_id = p_other and blocked_id = p_one));
  end;

-- `{"name", "role"}`, as others see an author on this board.
create function app.shown_author(p_author uuid, p_board uuid) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    select case when courses.owner_id = p_author then jsonb_build_object('role', 'tutor', 'name', app.tutor_name(courses.id, profiles.pseudonym))
      else jsonb_build_object('role', 'student', 'name', coalesce(profiles.pseudonym, '-')) end
    from app.boards left join app.courses on courses.id = boards.course_id left join app.community_profiles profiles on profiles.person_id = p_author
    where boards.id = p_board;
  end;

-- ---- What a person reads ----

-- Every post that the current person may know of. `is_shown` is false for a gap, whose words and author the server never gets.
create view app.my_posts with (security_barrier) as
  select posts.id, posts.thread_id, threads.board_id, posts.position, posts.is_first, posts.parent_id, posts.revision, posts.created_at,
    case when posts.revision > 1 then posts.revised_at end as edited_at, seen.is_shown,
    case when seen.is_shown then posts.author_id end as author_id, case when seen.is_shown then posts.body end as body,
    -- Someone who is blocked, or whose post is hidden, is a removed one for others.
    case when seen.is_shown then posts.state when posts.state = 'deleted' then 'deleted' else 'removed' end as state,
    posts.author_id = (select app.current_person()) and seen.is_shown as is_mine
  from app.posts join app.threads on threads.id = posts.thread_id
  join app.my_boards() boards on boards.id = threads.board_id and boards.reads
  cross join lateral (
    select case when posts.author_id = (select app.current_person()) then posts.state <> 'deleted'
      else posts.state = 'visible' and (boards.is_team or not app.are_apart((select app.current_person()), posts.author_id)) end as is_shown
  ) seen
  where seen.is_shown
    or (posts.state <> 'held' and exists (select from app.posts children where children.parent_id = posts.id and children.state = 'visible'));

create view app.my_threads with (security_barrier) as
  select threads.id, threads.board_id, threads.title, threads.tags, threads.version, threads.created_at, threads.last_post_at, threads.is_pinned, threads.is_locked,
    first.id as first_id, first.body, first.author_id, first.state, first.author_id = (select app.current_person()) as is_mine,
    app.search_words(concat_ws(' ', threads.title, array_to_string(threads.tags, ' '), first.body)) as words, boards.is_team,
    coalesce(marks.is_saved, false) as is_saved, coalesce(marks.is_followed, false) as is_followed, coalesce(marks.is_muted, false) as is_muted,
    (select count(*) from app.post_helpful where post_id = first.id)::integer as helpful,
    (
      select count(*) from app.posts replies where replies.thread_id = threads.id and not replies.is_first
        and (replies.state = 'visible' and (boards.is_team or not app.are_apart((select app.current_person()), replies.author_id)))
    )::integer as replies,
    (
      select answers.id from app.posts answers where answers.id = threads.answer_id and answers.state = 'visible'
        and (boards.is_team or not app.are_apart((select app.current_person()), answers.author_id))
    ) as answer_id
  from app.threads
  join app.my_boards() boards on boards.id = threads.board_id and boards.reads
  join app.posts first on first.thread_id = threads.id and first.is_first
  left join app.thread_marks marks on marks.thread_id = threads.id and marks.person_id = (select app.current_person())
  where case when first.author_id = (select app.current_person()) then first.state <> 'deleted'
    else first.state = 'visible' and (boards.is_team or not app.are_apart((select app.current_person()), first.author_id)) end;

create function app.helpful_marks(p_post uuid) returns table (count integer, is_mine boolean)
  language sql stable security definer set search_path = ''
  begin atomic
    select count(*)::integer, coalesce(bool_or(person_id = app.current_person()), false) from app.post_helpful where post_id = p_post;
  end;

create view app.my_community_profile with (security_barrier) as
  select profiles.pseudonym, profiles.renamed_at + interval '30 days' as can_rename_from, app.guidelines_version() as guidelines_version,
    coalesce(profiles.accepted_version, 0) as accepted_version, now_is.state, now_is.until
  from app.community_state((select app.current_person())) now_is
  left join app.community_profiles profiles on profiles.person_id = (select app.current_person())
  where (select app.current_person()) is not null;

-- ---- Writing ----

create function app.save_community_profile(p_pseudonym text, p_version integer) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.current_person();
  v_old app.community_profiles;
begin
  perform app.enter_community();
  if p_version <> app.guidelines_version() then raise exception 'another version is public' using errcode = 'DS409'; end if;
  select * into v_old from app.community_profiles where person_id = v_person for update;
  if found and v_old.pseudonym <> p_pseudonym and v_old.renamed_at > clock_timestamp() - interval '30 days' then
    raise exception 'too soon' using errcode = 'DS403';
  end if;
  begin
    insert into app.community_profiles as own (person_id, pseudonym, accepted_version) values (v_person, p_pseudonym, p_version)
      on conflict (person_id) do update set pseudonym = excluded.pseudonym,
        renamed_at = case when own.pseudonym = excluded.pseudonym then own.renamed_at else excluded.renamed_at end,
        accepted_version = excluded.accepted_version,
        accepted_at = case when own.accepted_version = excluded.accepted_version then own.accepted_at else excluded.accepted_at end;
  exception when unique_violation then
    perform app.refuse_fields(jsonb_build_array(app.field('pseudonym', 'ALREADY_USED')));
  end;
end $$;

create function app.save_membership(p_board uuid, p_member boolean) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_kind text;
begin
  perform app.enter_community();
  select boards.kind into v_kind from app.boards join app.my_boards() mine on mine.id = boards.id where boards.id = p_board;
  if v_kind is null then raise exception 'no such board' using errcode = 'DS404'; end if;
  if v_kind <> 'group' then raise exception 'not a group' using errcode = 'DS403'; end if;
  if p_member then insert into app.board_members (board_id, person_id) values (p_board, app.current_person()) on conflict do nothing;
  else delete from app.board_members where board_id = p_board and person_id = app.current_person(); end if;
end $$;

-- Refuses when the person may not write here, and with DS429 and the seconds to wait when they wrote too much.
create function app.check_writing(p_board uuid, p_thread boolean, p_new boolean) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.current_person();
  v_board app.boards;
  v_state text;
  v_until timestamptz;
begin
  perform app.enter_community();
  select boards.* into v_board from app.boards join app.my_boards() mine on mine.id = boards.id and mine.reads where boards.id = p_board;
  if v_board.id is null then raise exception 'no such board' using errcode = 'DS404'; end if;
  select state into v_state from app.community_state(v_person);
  if not v_board.is_open or v_state = 'suspended' or not exists (
    select from app.community_profiles where person_id = v_person and accepted_version = app.guidelines_version()
  ) then
    raise exception 'may not write' using errcode = 'DS403';
  end if;
  if not p_new then return; end if;
  select max(waits.until) into v_until from (
    select max(created_at) + interval '10 seconds' from app.posts where author_id = v_person
    union all
    select max(posts.created_at) + v_board.slow_mode_seconds * interval '1 second' from app.posts join app.threads on threads.id = posts.thread_id
      where author_id = v_person and threads.board_id = p_board and posts.created_at > clock_timestamp() - interval '1 hour'
    union all
    -- The one that has to be a day old before the next is possible.
    (select created_at + interval '1 day' from app.posts where author_id = v_person and is_first = p_thread
      order by created_at desc offset case when p_thread then 4 else 29 end limit 1)
    union all
    (select created_at + interval '1 day' from app.posts where author_id = v_person and v_state = 'limited' order by created_at desc offset 2 limit 1)
  ) waits (until);
  if v_until > clock_timestamp() then
    raise exception 'too many' using errcode = 'DS429', detail = ceil(extract(epoch from v_until - clock_timestamp()))::integer::text;
  end if;
end $$;

create function app.refresh_thread(p_thread uuid) returns void
  language sql security definer set search_path = ''
  begin atomic
    update app.threads set last_post_at = coalesce((select max(created_at) from app.posts where thread_id = p_thread and state = 'visible'), created_at) where id = p_thread;
  end;

-- Tells whoever follows the thread, when everyone can see the reply. One unread notification for each thread is enough.
create function app.tell_followers(p_post uuid) returns void
  language sql security definer set search_path = ''
  begin atomic
    insert into app.notifications (person_id, kind, detail, cause_id)
      select marks.person_id, 'threadReply', jsonb_build_object('threadId', posts.thread_id), posts.id
      from app.posts join app.thread_marks marks on marks.thread_id = posts.thread_id and marks.is_followed and not marks.is_muted
      where posts.id = p_post and posts.state = 'visible' and not posts.is_first and marks.person_id <> posts.author_id and not app.are_apart(marks.person_id, posts.author_id)
        and not exists (
          select from app.notifications known where known.person_id = marks.person_id and known.kind = 'threadReply' and known.read_at is null
            and known.detail ->> 'threadId' = posts.thread_id::text
        )
      on conflict do nothing;
  end;
create index on app.notifications ((detail ->> 'threadId'), person_id) where kind = 'threadReply' and read_at is null;

-- `p_held_for` is what the server found in the words. Returns the post's identifier.
create function app.add_post(p_id uuid, p_thread uuid, p_first boolean, p_parent uuid, p_body text, p_held_for text, p_is_held_first boolean) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_is_held boolean := p_is_held_first or p_held_for is not null;
begin
  insert into app.posts (id, thread_id, is_first, parent_id, author_id, body, state)
    values (p_id, p_thread, p_first, p_parent, app.current_person(), p_body, case when v_is_held then 'held' else 'visible' end);
  if v_is_held then insert into app.moderation_cases (kind, post_id, held_for) values ('held', p_id, p_held_for);
  else
    perform app.refresh_thread(p_thread);
    perform app.tell_followers(p_id);
  end if;
exception when unique_violation then
  raise exception 'the identifier is taken' using errcode = 'DS409';
end $$;

-- Several posts of one person at once take turns, so that each counts for the next.
create function app.take_turn_writing() returns void
  language sql security definer set search_path = ''
  begin atomic
    select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('community:' || app.current_person(), 0));
  end;

-- The same post, sent again after its reply was lost, is not a second one. Another text with its identifier is refused.
create function app.is_repeat(p_post uuid, p_title text, p_body text) returns boolean
  language plpgsql security definer set search_path = ''
as $$
declare
  v_body text := (select case when posts.revision = 1 then posts.body else (select body from app.post_revisions where post_id = posts.id and revision = 1) end
    from app.posts where posts.id = p_post);
begin
  if v_body is distinct from p_body or (p_title is not null and exists (
    select from app.posts join app.threads on threads.id = posts.thread_id where posts.id = p_post and posts.revision = 1 and threads.title <> p_title
  )) then
    raise exception 'the identifier is taken' using errcode = 'DS409';
  end if;
  return true;
end $$;

create function app.create_thread(p_id uuid, p_board uuid, p_title text, p_body text, p_tags text[], p_held_for text) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_first uuid := gen_random_uuid();
  v_repeat uuid;
begin
  perform app.take_turn_writing();
  select id into v_repeat from app.my_posts where thread_id = p_id and is_first and is_mine;
  if v_repeat is not null and app.is_repeat(v_repeat, p_title, p_body) then return p_id; end if;
  perform app.check_writing(p_board, true, true);
  begin
    insert into app.threads (id, board_id, title, tags) values (p_id, p_board, p_title, p_tags);
  exception when unique_violation then
    raise exception 'the identifier is taken' using errcode = 'DS409';
  end;
  insert into app.thread_marks (person_id, thread_id, is_followed) values (app.current_person(), p_id, true);
  perform app.add_post(v_first, p_id, true, null, p_body, p_held_for, (select is_held_first from app.boards where id = p_board));
  return p_id;
end $$;

create function app.create_reply(p_id uuid, p_thread uuid, p_parent uuid, p_body text, p_held_for text) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_thread app.my_threads;
begin
  perform app.take_turn_writing();
  if exists (select from app.my_posts where id = p_id and is_mine and thread_id = p_thread) and app.is_repeat(p_id, null, p_body) then return p_id; end if;
  perform app.enter_community();
  select * into v_thread from app.my_threads where id = p_thread;
  if v_thread.id is null then raise exception 'no such thread' using errcode = 'DS404'; end if;
  perform app.check_writing(v_thread.board_id, false, true);
  if v_thread.is_locked or v_thread.state <> 'visible' then raise exception 'no replies here' using errcode = 'DS403'; end if;
  if p_parent is not null and not exists (select from app.my_posts where id = p_parent and thread_id = p_thread and is_shown and state = 'visible') then
    perform app.refuse_fields(jsonb_build_array(app.field('parentId', 'INVALID_FORMAT')));
  end if;
  perform app.add_post(p_id, p_thread, false, p_parent, p_body, p_held_for, (select is_held_first from app.boards where id = v_thread.board_id));
  return p_id;
end $$;

-- One's own post, locked. Anyone else's does not exist here.
create function app.lock_own_post(p_id uuid) returns app.posts
  language plpgsql security definer set search_path = ''
as $$
declare
  v_post app.posts;
begin
  perform app.enter_community();
  if not exists (select from app.my_posts where id = p_id and is_mine) then raise exception 'no such post' using errcode = 'DS404'; end if;
  select * into v_post from app.posts where id = p_id for update;
  return v_post;
end $$;

create function app.edit_post(p_id uuid, p_revision integer, p_body text, p_title text, p_tags text[], p_held_for text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_post app.posts := app.lock_own_post(p_id);
  v_thread app.threads;
  v_is_held boolean;
begin
  select * into v_thread from app.threads where id = v_post.thread_id for update;
  if v_post.is_first <> (p_title is not null) or v_post.is_first <> (p_tags is not null) then
    perform app.refuse_fields(jsonb_build_array(app.field('title', case when v_post.is_first then 'REQUIRED' else 'INVALID_FORMAT' end)));
  end if;
  if v_post.revision = p_revision + 1 and v_post.body = p_body and (not v_post.is_first or (v_thread.title, v_thread.tags) = (p_title, p_tags)) then return; end if;
  if v_post.revision <> p_revision then raise exception 'changed since' using errcode = 'DS409'; end if;
  perform app.check_writing(v_thread.board_id, false, false);
  if v_post.state not in ('visible', 'held') or v_thread.is_locked then raise exception 'not now' using errcode = 'DS403'; end if;
  insert into app.post_revisions (post_id, revision, at, body, title) values (p_id, v_post.revision, v_post.revised_at, v_post.body, case when v_post.is_first then v_thread.title end);
  -- What a moderator let through is looked at again on a board that holds every post.
  v_is_held := v_post.state = 'held' or p_held_for is not null or (select is_held_first from app.boards where id = v_thread.board_id);
  update app.posts set body = p_body, revision = revision + 1, revised_at = clock_timestamp(), state = case when v_is_held then 'held' else 'visible' end where id = p_id;
  if v_post.is_first then update app.threads set title = p_title, tags = p_tags, version = version + 1 where id = v_thread.id; end if;
  if v_is_held then
    insert into app.moderation_cases (kind, post_id, held_for) values ('held', p_id, p_held_for)
      on conflict (post_id, kind) where state = 'open' and kind <> 'appeal' do update set held_for = excluded.held_for, version = moderation_cases.version + 1;
    perform app.refresh_thread(v_thread.id);
  end if;
end $$;

-- The words and the name go for everyone. Moderators keep them for 30 days, for open cases.
create function app.delete_post(p_id uuid, p_revision integer) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_post app.posts;
begin
  if exists (select from app.posts where id = p_id and author_id = app.current_person() and state = 'deleted') then return; end if;
  v_post := app.lock_own_post(p_id);
  if v_post.state = 'deleted' then return; end if;
  if v_post.revision <> p_revision then raise exception 'changed since' using errcode = 'DS409'; end if;
  update app.posts set state = 'deleted', is_hidden_by_reports = false, deleted_at = clock_timestamp() where id = p_id;
  update app.moderation_cases set state = 'closed', version = version + 1 where post_id = p_id and kind = 'held' and state = 'open';
  perform app.refresh_thread(v_post.thread_id);
end $$;

create function app.save_helpful(p_id uuid, p_helpful boolean) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_post app.my_posts;
begin
  perform app.enter_community();
  select * into v_post from app.my_posts where id = p_id and is_shown;
  if v_post.id is null then raise exception 'no such post' using errcode = 'DS404'; end if;
  if v_post.is_mine or (select state from app.community_state(app.current_person())) = 'suspended' then raise exception 'not on this one' using errcode = 'DS403'; end if;
  if p_helpful then insert into app.post_helpful (post_id, person_id) values (p_id, app.current_person()) on conflict do nothing;
  else delete from app.post_helpful where post_id = p_id and person_id = app.current_person(); end if;
end $$;

create function app.save_thread_marks(p_thread uuid, p_saved boolean, p_followed boolean, p_muted boolean) returns void
  language plpgsql security definer set search_path = ''
as $$
begin
  perform app.enter_community();
  if not exists (select from app.my_threads where id = p_thread) then raise exception 'no such thread' using errcode = 'DS404'; end if;
  insert into app.thread_marks (person_id, thread_id, is_saved, is_followed, is_muted) values (app.current_person(), p_thread, p_saved, p_followed, p_muted)
    on conflict (person_id, thread_id) do update set is_saved = excluded.is_saved, is_followed = excluded.is_followed, is_muted = excluded.is_muted;
end $$;

-- Whoever asked, or the course's own team.
create function app.accept_answer(p_thread uuid, p_post uuid) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_thread app.my_threads;
begin
  perform app.enter_community();
  select * into v_thread from app.my_threads where id = p_thread;
  if v_thread.id is null then raise exception 'no such thread' using errcode = 'DS404'; end if;
  if not (v_thread.is_mine or v_thread.is_team) then raise exception 'not theirs to say' using errcode = 'DS403'; end if;
  if p_post is not null and not exists (select from app.my_posts where id = p_post and thread_id = p_thread and not is_first and is_shown and state = 'visible') then
    perform app.refuse_fields(jsonb_build_array(app.field('postId', 'INVALID_FORMAT')));
  end if;
  update app.threads set answer_id = p_post, version = version + 1 where id = p_thread and answer_id is distinct from p_post;
end $$;

create function app.save_block(p_other uuid, p_blocked boolean) returns void
  language plpgsql security definer set search_path = ''
as $$
begin
  perform app.enter_community();
  if not exists (select from app.community_profiles where person_id = p_other) then raise exception 'nobody' using errcode = 'DS404'; end if;
  if p_other = app.current_person() then raise exception 'themselves' using errcode = 'DS403'; end if;
  if p_blocked then insert into app.blocks (person_id, blocked_id) values (app.current_person(), p_other) on conflict do nothing;
  else delete from app.blocks where person_id = app.current_person() and blocked_id = p_other; end if;
end $$;
create view app.my_blocks with (security_barrier) as
  select blocks.id, blocks.blocked_id, profiles.pseudonym as name, blocks.blocked_at from app.blocks join app.community_profiles profiles on profiles.person_id = blocks.blocked_id
  where blocks.person_id = (select app.current_person());

-- Three people who are not limited hide a post until someone decides.
create function app.report_post(p_id uuid, p_reason text, p_note text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.current_person();
  v_post app.my_posts;
  v_case uuid;
  v_thread uuid;
begin
  perform app.enter_community();
  if exists (select from app.post_reports where post_id = p_id and person_id = v_person) then return; end if;
  select * into v_post from app.my_posts where id = p_id and is_shown;
  if v_post.id is null then raise exception 'no such post' using errcode = 'DS404'; end if;
  if v_post.is_mine then raise exception 'their own' using errcode = 'DS403'; end if;
  -- Several reports at once take turns.
  select thread_id into v_thread from app.posts where id = p_id for update;
  insert into app.moderation_cases as known (kind, post_id, is_unsafe) values ('report', p_id, p_reason = 'unsafe')
    on conflict (post_id, kind) where state = 'open' and kind <> 'appeal' do update set is_unsafe = known.is_unsafe or excluded.is_unsafe
    returning id into v_case;
  insert into app.post_reports (post_id, person_id, case_id, reason, note, counts)
    values (p_id, v_person, v_case, p_reason, p_note, (select state from app.community_state(v_person)) = 'active') on conflict do nothing;
  if (select count(*) from app.post_reports where case_id = v_case and counts) >= 3 then
    update app.posts set state = 'hidden', is_hidden_by_reports = true where id = p_id and state = 'visible';
    if found then
      update app.moderation_cases set version = version + 1 where id = v_case;
      perform app.refresh_thread(v_thread);
    end if;
  end if;
end $$;

-- ---- Decisions, as the author sees them ----

create view app.my_decisions with (security_barrier) as
  select decisions.id, decisions.kind, decisions.reason, decisions.at, decisions.until,
    case when decisions.kind in ('hide', 'remove') and posts.state <> 'deleted' then posts.body end as body,
    case when decisions.ended_at is not null then 'overturned' else decisions.appeal end as appeal,
    case when decisions.appeal = 'none' and decisions.ended_at is null and decisions.at + interval '14 days' > now() then decisions.at + interval '14 days' end as can_appeal_until
  from app.decisions join app.posts on posts.id = decisions.post_id where decisions.person_id = (select app.current_person());

create function app.appeal(p_decision uuid, p_message text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_decision app.decisions;
begin
  perform app.enter_community();
  select * into v_decision from app.decisions where id = p_decision and person_id = app.current_person() for update;
  if not found then raise exception 'no such decision' using errcode = 'DS404'; end if;
  if exists (select from app.moderation_cases where decision_id = p_decision and appeal = p_message) then return; end if;
  if v_decision.appeal <> 'none' or v_decision.ended_at is not null or v_decision.at <= clock_timestamp() - interval '14 days' then
    raise exception 'not any more' using errcode = 'DS403';
  end if;
  update app.decisions set appeal = 'waiting' where id = p_decision;
  insert into app.moderation_cases (kind, post_id, decision_id, appeal, is_unsafe) values ('appeal', v_decision.post_id, p_decision, p_message, false);
end $$;

-- ---- Moderators ----

create function app.moderates() returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select app.holds('support') or app.holds('admin');
  end;

-- What this person may do with a case now. Nobody decides about their own post, or about an appeal against their own decision.
create function app.case_actions(p_case uuid) returns text[]
  language sql stable security definer set search_path = ''
  begin atomic
    select case
      when not app.moderates() or posts.author_id = app.current_person() then '{}'
      when cases.kind = 'appeal' then
        case when cases.state = 'open' and decisions.decided_by is distinct from app.current_person() then array['uphold', 'overturn'] else '{}' end
      else
        case
          when cases.state = 'closed' then
            case when posts.state in ('hidden', 'removed') then array['restore'] else '{}' end || case when posts.state = 'hidden' then array['remove'] else '{}' end
          when cases.kind = 'held' and posts.state = 'held' then array['approve', 'remove', 'limit', 'suspend']
          when posts.state = 'deleted' then array['dismiss', 'limit', 'suspend']
          when posts.state = 'visible' or posts.is_hidden_by_reports then array['dismiss', 'hide', 'remove', 'limit', 'suspend']
          else array['dismiss', 'remove', 'limit', 'suspend']
        end
        || case when threads.is_locked then array['unlock'] else array['lock'] end || case when threads.is_pinned then array['unpin'] else array['pin'] end
    end
    from app.moderation_cases cases join app.posts on posts.id = cases.post_id join app.threads on threads.id = posts.thread_id
    left join app.decisions on decisions.id = cases.decision_id
    where cases.id = p_case;
  end;

-- Without whose account it is.
create view app.managed_moderation_cases with (security_barrier) as
  select cases.id, cases.version, cases.kind, cases.state, cases.created_at, cases.is_unsafe, cases.appeal, app.board_title(threads.board_id) as board_title, threads.board_id,
    threads.title as thread_title, posts.id as post_id, posts.thread_id, posts.body, posts.created_at as post_at, posts.state as post_state, posts.position,
    coalesce((select profiles.pseudonym from app.community_profiles profiles where profiles.person_id = posts.author_id), '-') as author_name,
    (select state from app.community_state(posts.author_id)) as author_state,
    (select count(*) from app.decisions earlier where earlier.person_id = posts.author_id and earlier.ended_at is null and earlier.at < cases.created_at)::integer as earlier_decisions,
    coalesce((
      select array_agg(distinct reasons.reason) from (
        select reason from app.post_reports where case_id = cases.id union select cases.held_for where cases.held_for is not null
        union select reason from app.decisions where id = cases.decision_id
      ) reasons
    ), '{}') as reasons,
    (select count(*) from app.post_reports where case_id = cases.id)::integer as reports
  from app.moderation_cases cases join app.posts on posts.id = cases.post_id join app.threads on threads.id = posts.thread_id
  where (select app.moderates()) and posts.author_id <> (select app.current_person());

create function app.case_details(p_case uuid) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    select jsonb_build_object(
      'before', coalesce((
        select jsonb_agg(jsonb_build_object('body', earlier.body, 'authorName', earlier.name) order by earlier.position) from (
          select posts.body, posts.position, app.shown_author(posts.author_id, cases.board_id) ->> 'name' as name from app.posts
          where posts.thread_id = cases.thread_id and posts.position < cases.position and posts.state = 'visible' order by posts.position desc limit 3
        ) earlier
      ), '[]'),
      'notes', coalesce((
        select jsonb_agg(jsonb_build_object('at', app.iso(newest.reported_at), 'reason', newest.reason, 'note', newest.note) order by newest.reported_at)
        from (select * from app.post_reports where case_id = p_case order by reported_at desc limit 50) newest
      ), '[]'),
      'history', coalesce((
        select jsonb_agg(jsonb_build_object('at', app.iso(done.at), 'byName', coalesce(app.shown_name(done.actor_id), '-'), 'action', done.action, 'reason', done.reason, 'note', done.note) order by done.id)
        from (select * from app.moderation_actions where case_id = p_case order by id desc limit 100) done
      ), '[]')
    )
    from app.managed_moderation_cases cases where cases.id = p_case;
  end;

create function app.moderate(p_case uuid, p_version integer, p_action text, p_reason text, p_note text, p_days integer, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_case app.moderation_cases;
  v_post app.posts;
  v_decision app.decisions;
  v_id uuid;
begin
  if not app.moderates() then raise exception 'not for them' using errcode = 'DS403'; end if;
  if not exists (select from app.managed_moderation_cases where id = p_case) then raise exception 'no such case' using errcode = 'DS404'; end if;
  select posts.* into v_post from app.posts join app.moderation_cases cases on cases.post_id = posts.id where cases.id = p_case for update of posts;
  select * into v_case from app.moderation_cases where id = p_case for update;
  if v_case.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  if not p_action = any (app.case_actions(p_case)) then raise exception 'not possible' using errcode = 'DS403'; end if;

  if p_action in ('hide', 'remove', 'limit', 'suspend') then
    insert into app.decisions (case_id, post_id, person_id, kind, reason, until, decided_by)
      values (p_case, v_post.id, v_post.author_id, p_action, p_reason, clock_timestamp() + p_days * interval '1 day', app.current_person()) returning id into v_id;
    insert into app.notifications (person_id, kind, detail, cause_id) values (v_post.author_id, 'postDecided', jsonb_build_object('decisionId', v_id), v_id);
  end if;
  case p_action
    when 'dismiss' then
      if v_post.is_hidden_by_reports then update app.posts set state = 'visible', is_hidden_by_reports = false where id = v_post.id; end if;
    when 'approve' then
      update app.posts set state = 'visible' where id = v_post.id;
      perform app.tell_followers(v_post.id);
    when 'hide' then update app.posts set state = 'hidden', is_hidden_by_reports = false where id = v_post.id;
    when 'remove' then update app.posts set state = 'removed', is_hidden_by_reports = false where id = v_post.id;
    when 'restore' then
      update app.posts set state = 'visible' where id = v_post.id;
      update app.decisions set ended_at = clock_timestamp() where post_id = v_post.id and kind in ('hide', 'remove') and ended_at is null;
    when 'lock' then update app.threads set is_locked = true, version = version + 1 where id = v_post.thread_id;
    when 'unlock' then update app.threads set is_locked = false, version = version + 1 where id = v_post.thread_id;
    when 'pin' then update app.threads set is_pinned = true, version = version + 1 where id = v_post.thread_id;
    when 'unpin' then update app.threads set is_pinned = false, version = version + 1 where id = v_post.thread_id;
    when 'uphold' then update app.decisions set appeal = 'upheld' where id = v_case.decision_id returning * into v_decision;
    when 'overturn' then
      update app.decisions set appeal = 'overturned', ended_at = coalesce(ended_at, clock_timestamp()) where id = v_case.decision_id returning * into v_decision;
      if v_decision.kind in ('hide', 'remove') and v_post.state in ('hidden', 'removed') and not v_post.is_hidden_by_reports and not exists (
        select from app.decisions where post_id = v_post.id and kind in ('hide', 'remove') and ended_at is null
      ) then
        update app.posts set state = 'visible' where id = v_post.id;
      end if;
    else null;
  end case;
  if v_decision.id is not null then
    insert into app.notifications (person_id, kind, detail, cause_id)
      values (v_decision.person_id, 'postDecided', jsonb_build_object('decisionId', v_decision.id), v_case.id);
  end if;
  update app.moderation_cases set version = version + 1,
      state = case when p_action in ('dismiss', 'approve', 'hide', 'remove', 'uphold', 'overturn') then 'closed' else state end
    where id = p_case;
  insert into app.moderation_actions (case_id, actor_id, action, reason, note) values (p_case, app.current_person(), p_action, p_reason, p_note);
  if p_action in ('hide', 'remove') then
    -- It settles the other cases about this post too, so that none of them brings it back. Only an appeal goes on.
    with closed as (
      update app.moderation_cases set state = 'closed', version = version + 1 where post_id = v_post.id and id <> p_case and state = 'open' and kind <> 'appeal' returning id
    )
    insert into app.moderation_actions (case_id, actor_id, action, reason, note) select id, app.current_person(), p_action, p_reason, p_note from closed;
  end if;
  perform app.refresh_thread(v_post.thread_id);
  insert into app.audit_events (actor_id, action, record_id, reason, request_id)
    values (app.current_person(), 'community.' || p_action, p_case, p_reason, p_request);
end $$;

-- Whose account it is. Each look is recorded.
create function app.reveal_author(p_case uuid, p_reason text, p_proved boolean, p_request text) returns table (learner_id uuid, first_name text, last_name text, name_order text)
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid;
begin
  perform app.require_super_admin();
  select posts.author_id into v_person from app.managed_moderation_cases cases join app.posts on posts.id = cases.post_id where cases.id = p_case;
  if v_person is null then raise exception 'no such case' using errcode = 'DS404'; end if;
  if not p_proved then raise exception 'needs proof' using errcode = 'DS401'; end if;
  insert into app.audit_events (actor_id, action, subject_id, record_id, reason, request_id)
    values (app.current_person(), 'community.authorSeen', v_person, p_case, p_reason, p_request);
  return query select v_person, profiles.first_name, profiles.last_name, profiles.name_order
    from (values (true)) one (row) left join app.profiles on profiles.person_id = v_person;
end $$;

-- Earlier texts, for the author and moderators. The first post of a thread has its titles too.
create function app.post_history(p_id uuid) returns table (revision integer, at timestamptz, body text, title text)
  language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (
    select from app.posts where id = p_id and posts.body is not null and (
      (author_id = app.current_person() and state <> 'deleted' and exists (select from app.my_posts mine where mine.id = p_id))
      or (app.moderates() and exists (select from app.moderation_cases where post_id = p_id))
    )
  ) then
    raise exception 'no such post' using errcode = 'DS404';
  end if;
  return query select posts.revision, posts.revised_at, posts.body, case when posts.is_first then threads.title end from app.posts join app.threads on threads.id = posts.thread_id where posts.id = p_id
    union all select earlier.revision, earlier.at, earlier.body, earlier.title from app.post_revisions earlier where earlier.post_id = p_id;
end $$;

create view app.managed_boards with (security_barrier) as
  select boards.id, boards.version, boards.kind, app.board_title(boards.id) as title, boards.description, boards.subject, boards.slow_mode_seconds, boards.is_held_first,
    boards.is_open, boards.created_at, (select count(*) from app.board_members members where members.board_id = boards.id)::integer as members
  from app.boards where (select app.holds('admin'));

-- `p_board` null makes one.
create function app.save_board(p_board uuid, p_version integer, p_content jsonb, p_proved boolean, p_request text) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_old app.boards;
  v_id uuid;
begin
  perform app.require_super_admin();
  if p_board is null then
    if not exists (select from app.subjects where key = p_content ->> 'subject') and (p_content ->> 'kind' = 'subject' or p_content ->> 'subject' is not null) then
      perform app.refuse_fields(jsonb_build_array(app.field('subject', case when p_content ->> 'subject' is null then 'REQUIRED' else 'INVALID_FORMAT' end)));
    end if;
    if p_content ->> 'kind' = 'group' and p_content ->> 'subject' is not null then
      perform app.refuse_fields(jsonb_build_array(app.field('subject', 'INVALID_FORMAT')));
    end if;
    insert into app.boards (kind, title, description, subject, slow_mode_seconds, is_held_first)
      values (p_content ->> 'kind', p_content -> 'title', nullif(p_content -> 'description', 'null'), p_content ->> 'subject', (p_content ->> 'slowModeSeconds')::integer,
        (p_content ->> 'isHeldFirst')::boolean) returning id into v_id;
  else
    select * into v_old from app.boards where id = p_board for update;
    if not found then raise exception 'no such board' using errcode = 'DS404'; end if;
    if not p_proved then raise exception 'needs proof' using errcode = 'DS401'; end if;
    if v_old.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
    update app.boards set version = version + 1, title = case when kind = 'course' then null else p_content -> 'title' end, description = nullif(p_content -> 'description', 'null'),
        slow_mode_seconds = (p_content ->> 'slowModeSeconds')::integer, is_held_first = (p_content ->> 'isHeldFirst')::boolean, is_open = (p_content ->> 'isOpen')::boolean
      where id = p_board returning id into v_id;
  end if;
  insert into app.audit_events (actor_id, action, record_id, request_id)
    values (app.current_person(), case when p_board is null then 'community.boardCreated' else 'community.boardChanged' end, v_id, p_request);
  return v_id;
end $$;

-- ---- Jobs and notifications ----

-- What an author deleted leaves the database after 30 days.
create function app.forget_deleted_posts() returns void
  language sql security definer set search_path = ''
  begin atomic
    -- The title is the words of whoever began the thread.
    update app.threads set title = '(deleted)', tags = '{}' where title <> '(deleted)'
      and id in (select thread_id from app.posts where is_first and deleted_at < clock_timestamp() - interval '30 days' and body is not null);
    delete from app.post_revisions where post_id in (select id from app.posts where deleted_at < clock_timestamp() - interval '30 days' and body is not null);
    update app.posts set body = null where deleted_at < clock_timestamp() - interval '30 days' and body is not null;
  end;

-- As before, and one about a thread goes away with the thread, or with the access to its board.
create or replace view app.my_notifications with (security_barrier) as
  select notices.id, notices.created_at, notices.read_at, notices.kind, notices.order_id, orders.number as order_number,
    notices.ticket_id, tickets.number as ticket_number, courses.slug,
    case
      when notices.document_id is not null then (
        select content -> 'title' from app.item_versions where item_id = notices.document_id and number = notices.document_number
      )
      when notices.attempt_id is not null then attempts.title
      when notices.kind = 'threadReply' then jsonb_build_object('en', followed.title, 'zh-HK', followed.title)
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
  left join lateral (select title from app.my_threads where notices.kind = 'threadReply' and id = (notices.detail ->> 'threadId')::uuid) followed on true
  where notices.person_id = (select app.current_person()) and (notices.kind <> 'threadReply' or followed.title is not null);

grant select on app.my_board_list, app.my_posts, app.my_threads, app.my_community_profile, app.my_blocks, app.my_decisions, app.managed_moderation_cases, app.managed_boards to dse_request;
grant execute on function app.enter_community, app.my_boards, app.board_title, app.guidelines_version, app.community_state, app.are_apart, app.shown_author, app.helpful_marks, app.moderates,
  app.save_community_profile, app.save_membership, app.create_thread, app.create_reply, app.edit_post, app.delete_post, app.save_helpful, app.save_thread_marks, app.accept_answer,
  app.save_block, app.report_post, app.appeal, app.case_actions, app.case_details, app.moderate, app.reveal_author, app.post_history, app.save_board to dse_request;
grant execute on function app.forget_deleted_posts to dse_jobs;
