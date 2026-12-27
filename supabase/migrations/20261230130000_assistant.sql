-- The AI tutor, drafts for teachers, and their limits. Everything is off until a Super admin turns it on, and the server
-- also needs a provider and a setting of its own. The provider is asked between two transactions, never inside one:
-- the first checks access and reserves the cost, and the second checks access again before anything is kept.

create table app.ai_settings (
  is_only boolean primary key default true check (is_only),
  version integer not null default 1 check (version > 0),
  tutor_on boolean not null default false,
  drafts_on boolean not null default false,
  messages_per_day integer not null default 30 check (messages_per_day between 0 and 200),
  drafts_per_day integer not null default 10 check (drafts_per_day between 0 and 100),
  monthly_limit_cents integer not null default 0 check (monthly_limit_cents >= 0),
  keep_days integer not null default 90 check (keep_days between 1 and 365),
  -- Only the count stays when the words go.
  rated_wrong integer not null default 0 check (rated_wrong >= 0)
);
alter table app.ai_settings enable row level security;
insert into app.ai_settings default values;

-- One request to the provider. It holds no words. `working` counts with what it may cost at most.
create table app.ai_uses (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references identity.users on delete restrict,
  kind text not null check (kind in ('tutor', 'draft')),
  -- `dropped` was answered, but its answer could not be kept, for example because a test was opened.
  state text not null default 'working' check (state in ('working', 'done', 'failed', 'dropped')),
  -- The question or draft that it is for, so that the same one is not asked twice at once.
  for_id uuid not null,
  cost_cents numeric(12, 4) not null check (cost_cents >= 0),
  started_at timestamptz(3) not null default clock_timestamp(),
  ended_at timestamptz(3),
  check ((state = 'working') = (ended_at is null))
);
create index on app.ai_uses (person_id, kind, started_at);
create index on app.ai_uses (started_at);
create index on app.ai_uses (for_id) where state = 'working';
create index on app.ai_uses (ended_at desc) where ended_at is not null;
alter table app.ai_uses enable row level security;

create table app.ai_conversations (
  id uuid primary key,
  person_id uuid not null references identity.users on delete restrict,
  place jsonb not null,
  -- As it was at the start, because the material may close.
  title jsonb not null,
  created_at timestamptz(3) not null default clock_timestamp(),
  updated_at timestamptz(3) not null default clock_timestamp()
);
create index on app.ai_conversations (person_id, updated_at desc, id desc);
create index on app.ai_conversations (updated_at);
alter table app.ai_conversations enable row level security;

create table app.ai_messages (
  id uuid primary key,
  conversation_id uuid not null references app.ai_conversations on delete cascade,
  position bigint not null generated always as identity,
  -- The answer names its question.
  question_id uuid unique references app.ai_messages on delete cascade,
  at timestamptz(3) not null default clock_timestamp(),
  text text not null check (text <> ''),
  outcome text check (outcome in ('answered', 'noSource', 'declined', 'safety')),
  -- `[{"kind", "courseId", "lessonId", "documentId", "title", "atSeconds", "page"}]`
  sources jsonb not null default '[]',
  rating text check (rating in ('helpful', 'wrong')),
  check ((question_id is null) = (outcome is null)),
  check (outcome is not null or rating is null)
);
create index on app.ai_messages (conversation_id, position desc);
alter table app.ai_messages enable row level security;

create table app.ai_reports (
  id uuid primary key default gen_random_uuid(),
  answer_id uuid not null unique references app.ai_messages on delete cascade,
  why text not null check (why in ('wrong', 'safety')),
  at timestamptz(3) not null default clock_timestamp(),
  done_at timestamptz(3)
);
create index on app.ai_reports (at desc, id desc);
alter table app.ai_reports enable row level security;

create table app.ai_drafts (
  id uuid primary key,
  person_id uuid not null references identity.users on delete restrict,
  course_id uuid not null references app.courses,
  kind text not null check (kind in ('questions', 'lessonPlan', 'explanation', 'translation', 'feedback')),
  -- A mark of what was asked, so that the same identifier cannot mean something else.
  asked text not null,
  state text not null default 'working' check (state in ('working', 'ready', 'failed')),
  created_at timestamptz(3) not null default clock_timestamp(),
  questions jsonb,
  text text check (char_length(text) <= 20000),
  sources jsonb not null default '[]',
  -- Which question of the draft became which question in the bank: `{"0": "<id>"}`.
  kept jsonb not null default '{}',
  check (state = 'ready' or (questions is null and text is null))
);
create index on app.ai_drafts (person_id, created_at desc, id desc);
alter table app.ai_drafts enable row level security;

-- ---- Limits ----

-- A request that never came back stops counting as `working` after two minutes. What it may have cost stays.
create function app.ai_is_working(p_use app.ai_uses) returns boolean
  language sql stable
  return p_use.state = 'working' and p_use.started_at > clock_timestamp() - interval '2 minutes';

-- After 5 failures in a row nobody is asked for 5 minutes. Then one more failure starts the pause again.
create function app.ai_paused_until() returns timestamptz
  language sql stable security definer set search_path = ''
  begin atomic
    select case when count(*) = 5 and bool_and(state = 'failed') and max(ended_at) > clock_timestamp() - interval '5 minutes' then max(ended_at) + interval '5 minutes' end
    from (select state, ended_at from app.ai_uses where state in ('done', 'failed') order by ended_at desc limit 5) newest;
  end;

create function app.ai_spent() returns numeric
  language sql stable security definer set search_path = ''
  begin atomic
    select coalesce(sum(cost_cents), 0) from app.ai_uses where started_at >= date_trunc('month', now() at time zone 'Asia/Hong_Kong') at time zone 'Asia/Hong_Kong';
  end;

create function app.is_in_open_test(p_person uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select exists (
      select from app.attempts where person_id = p_person and source in ('test', 'game') and submitted_at is null and not app.is_over(ends_at)
    );
  end;

-- Where the current person stands. `left` is for today, and `until` says when a reached limit ends.
create function app.ai_state(p_kind text, p_most_cents numeric, out is_on boolean, out "left" integer, out until timestamptz, out is_limited boolean, out is_busy boolean, out is_paused boolean)
  language sql stable security definer set search_path = ''
  begin atomic
    select
      case p_kind when 'tutor' then settings.tutor_on else settings.drafts_on end,
      greatest(0, asked.most - used.count)::integer,
      case when used.is_full then (date_trunc('month', now() at time zone 'Asia/Hong_Kong') + interval '1 month') at time zone 'Asia/Hong_Kong'
        else app.start_of_day(app.today_in_hong_kong() + 1) end,
      used.is_full or used.count >= asked.most,
      app.ai_paused_until() is not null,
      p_kind = 'tutor' and app.is_in_open_test(app.current_person())
    from app.ai_settings settings
    cross join lateral (select case p_kind when 'tutor' then settings.messages_per_day else settings.drafts_per_day end as most) asked
    cross join lateral (
      select (
          select count(*) from app.ai_uses uses where uses.person_id = app.current_person() and uses.kind = p_kind and uses.started_at >= app.start_of_day(app.today_in_hong_kong())
            and (uses.state = 'done' or app.ai_is_working(uses))
        ) as count,
        app.ai_spent() + p_most_cents > settings.monthly_limit_cents as is_full
    ) used;
  end;

-- Reserves one request, or says why not. Ten at once take turns, so none passes a limit.
create function app.reserve_ai(p_kind text, p_for uuid, p_most_cents numeric) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_state record;
  v_id uuid;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ai', 0));
  if exists (select from app.ai_uses uses where uses.for_id = p_for and app.ai_is_working(uses)) then raise exception 'is being answered' using errcode = 'DS409'; end if;
  select * into v_state from app.ai_state(p_kind, p_most_cents);
  if not v_state.is_on then raise exception 'off' using errcode = 'DS503'; end if;
  if v_state.is_paused then raise exception 'a test is open' using errcode = 'DS403'; end if;
  if v_state.is_limited then
    raise exception 'the limit is reached' using errcode = 'DS429', detail = ceil(extract(epoch from v_state.until - clock_timestamp()))::integer::text;
  end if;
  if v_state.is_busy then raise exception 'too many failures' using errcode = 'DS502'; end if;
  insert into app.ai_uses (person_id, kind, for_id, cost_cents) values (app.current_person(), p_kind, p_for, p_most_cents) returning id into v_id;
  return v_id;
end $$;

-- One that is not `done` does not count for the person. Without `p_cents` it keeps what it may have cost.
create function app.end_ai_use(p_use uuid, p_state text, p_cents numeric) returns void
  language sql security definer set search_path = ''
  begin atomic
    update app.ai_uses set state = p_state, ended_at = clock_timestamp(), cost_cents = coalesce(least(p_cents, cost_cents), cost_cents)
      where id = p_use and person_id = app.current_person() and state = 'working';
  end;

-- ---- What an answer may be made from ----

-- About a minute of a transcript each, and the name of each lesson and document. Only published text of these lessons.
create function app.pieces_of_lessons(p_course uuid, p_number integer, p_lessons uuid[]) returns table (
  kind text, course_id uuid, lesson_id uuid, document_id uuid, title jsonb, at_seconds integer, page integer, language text, text text
)
  language sql stable security definer set search_path = '' set jit = off
  begin atomic
    with lessons as materialized (
      select lessons.id, lessons.title from app.course_versions versions cross join lateral app.lessons_of(versions.content) lessons
      where versions.course_id = p_course and versions.number = p_number and lessons.id = any (p_lessons)
    )
    select 'lesson', p_course, lessons.id, null::uuid, lessons.title, null::integer, null::integer, names.key, names.value
      from lessons cross join lateral jsonb_each_text(lessons.title) names
    union all
    select 'document', p_course, materials.lesson_id, materials.item_id, versions.content -> 'title', null, 1, names.key, names.value
      from app.course_materials materials join lessons on lessons.id = materials.lesson_id
      join app.item_versions versions on versions.item_id = materials.item_id and versions.number = materials.item_number
      cross join lateral jsonb_each_text(versions.content -> 'title') names
      where materials.course_id = p_course and materials.number = p_number and materials.kind = 'document'
    union all
    select 'lesson', p_course, lessons.id, null, lessons.title, min(floor((cues.value ->> 'from')::numeric))::integer, null, captions.key,
        left(string_agg(cues.value ->> 'text', ' ' order by cues.place), 2000)
      from app.course_materials materials join lessons on lessons.id = materials.lesson_id
      join app.course_version_videos videos on videos.course_id = materials.course_id and videos.number = materials.number and videos.video_id = materials.item_id
      cross join lateral jsonb_each(videos.captions) captions
      cross join lateral jsonb_array_elements(captions.value) with ordinality as cues (value, place)
      where materials.course_id = p_course and materials.number = p_number and materials.kind = 'video'
      group by lessons.id, lessons.title, materials.item_id, captions.key, floor((cues.value ->> 'from')::numeric / 60);
  end;

-- For the student's place: of one lesson or document all, and otherwise those that hold one of the words. The best first.
-- Only lessons that are open to the current person now.
create function app.pieces_for_place(p_place jsonb, p_words text[]) returns jsonb
  language sql stable security definer set search_path = '' set jit = off
  begin atomic
    with open_courses as materialized (
      select mine.course_id, app.seen_version(mine.course_id) as number from app.my_courses mine where mine.state = 'active'
    ), chosen as (
      select courses.course_id, courses.number, array_agg(distinct lessons.id) as lessons
      from open_courses courses join app.course_versions versions on versions.course_id = courses.course_id and versions.number = courses.number
      cross join lateral app.lessons_of(versions.content) lessons
      where case p_place ->> 'kind'
        when 'subject' then versions.content ->> 'subject' = p_place ->> 'subject'
        when 'lesson' then courses.course_id = (p_place ->> 'courseId')::uuid and lessons.id = (p_place ->> 'lessonId')::uuid
        when 'document' then exists (
          select from app.course_materials materials where materials.course_id = courses.course_id and materials.number = courses.number and materials.lesson_id = lessons.id
            and materials.kind = 'document' and materials.item_id = (p_place ->> 'documentId')::uuid
        )
        when 'mistake' then exists (
          select from app.open_mistakes() mistakes where mistakes.id = (p_place ->> 'mistakeId')::uuid and mistakes.course_id = courses.course_id and versions.content ->> 'subject' = mistakes.subject
        )
      end
      group by courses.course_id, courses.number
    ), found as (
      select pieces.*, (select count(*) from unnest(p_words) word where strpos(lower(pieces.text), word) > 0) as hits,
        p_place ->> 'atSeconds' is not null and abs(pieces.at_seconds - (p_place ->> 'atSeconds')::integer) <= 90 as is_near
      from chosen cross join lateral app.pieces_of_lessons(chosen.course_id, chosen.number, chosen.lessons) pieces
    )
    select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'courseId', course_id, 'lessonId', lesson_id, 'documentId', document_id, 'title', title,
      'atSeconds', at_seconds, 'page', page, 'text', text) order by place), '[]')
    from (
      select *, row_number() over (order by (p_place ->> 'kind' = 'document' and kind = 'document') desc, is_near desc nulls last, hits desc, course_id, lesson_id, at_seconds nulls first, language) as place from found
        where hits > 0 or p_place ->> 'kind' in ('lesson', 'document')
    ) best where place <= 12;
  end;

-- Whether the current person can open this source now.
create function app.can_open_source(p_source jsonb) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select coalesce(case p_source ->> 'kind'
      when 'lesson' then app.has_lesson((p_source ->> 'courseId')::uuid, (p_source ->> 'lessonId')::uuid)
      when 'document' then exists (select from app.readable_document((p_source ->> 'documentId')::uuid, null))
    end, false);
  end;
create function app.show_sources(p_sources jsonb, p_can_open boolean) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    select coalesce(jsonb_agg((case source.value ->> 'kind' when 'lesson'
        then jsonb_build_object('kind', 'lesson', 'courseId', source.value -> 'courseId', 'lessonId', source.value -> 'lessonId', 'atSeconds', source.value -> 'atSeconds')
        else jsonb_build_object('kind', 'document', 'documentId', source.value -> 'documentId', 'page', source.value -> 'page') end)
      || jsonb_build_object('title', source.value -> 'title', 'canOpen', coalesce(p_can_open, app.can_open_source(source.value))) order by source.place), '[]')
    from jsonb_array_elements(p_sources) with ordinality source (value, place);
  end;

-- ---- Conversations ----

create function app.lock_conversation(p_id uuid) returns app.ai_conversations
  language plpgsql security definer set search_path = ''
as $$
declare
  v_conversation app.ai_conversations;
begin
  select * into v_conversation from app.ai_conversations where id = p_id and person_id = app.current_person() for update;
  if not found or not app.holds('student') then raise exception 'no such conversation' using errcode = 'DS404'; end if;
  return v_conversation;
end $$;

-- The name of a place that is open to the current person. Null otherwise.
create function app.title_of_place(p_place jsonb) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    select case p_place ->> 'kind'
      when 'subject' then (
        select jsonb_build_object('en', subjects.name_en, 'zh-HK', subjects.name_zh) from app.subjects
        where key = p_place ->> 'subject' and exists (
          select from app.my_courses mine join app.course_versions versions on versions.course_id = mine.course_id and versions.number = app.seen_version(mine.course_id)
          where mine.state = 'active' and versions.content ->> 'subject' = subjects.key
        )
      )
      when 'lesson' then (
        select title from app.my_lessons((p_place ->> 'courseId')::uuid) where lesson_id = (p_place ->> 'lessonId')::uuid and app.has_lesson(course_id, lesson_id)
      )
      when 'document' then (select content -> 'title' from app.readable_document((p_place ->> 'documentId')::uuid, null))
      when 'mistake' then (select jsonb_build_object('en', topic, 'zh-HK', topic) from app.open_mistakes() where id = (p_place ->> 'mistakeId')::uuid)
    end;
  end;

-- The text of the question that went wrong, without its answer or explanation.
create function app.asked_in_mistake(p_place jsonb) returns text
  language sql stable security definer set search_path = ''
  begin atomic
    select left(string_agg(block.value ->> 'text', ' ' order by pieces.place, pieces.path like '%options%', pieces.path, block.place), 4000)
    from app.open_mistakes() mistakes
    join app.question_versions versions on versions.question_id = mistakes.question_id and versions.number = mistakes.number
    cross join lateral app.pieces_of(versions.content) pieces
    cross join lateral jsonb_array_elements(case when app.has_words(pieces.value, 'en') then pieces.value -> 'en' when app.has_words(pieces.value, 'zh-HK') then pieces.value -> 'zh-HK' else '[]' end)
      with ordinality as block (value, place)
    where p_place ->> 'kind' = 'mistake' and mistakes.id = (p_place ->> 'mistakeId')::uuid and block.value ->> 'kind' = 'text' and not pieces.is_answer;
  end;

create function app.start_conversation(p_id uuid, p_place jsonb) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_title jsonb;
  v_known app.ai_conversations;
begin
  if not app.holds('student') then raise exception 'not a student' using errcode = 'DS403'; end if;
  if not (select tutor_on from app.ai_settings) then raise exception 'off' using errcode = 'DS503'; end if;
  v_title := app.title_of_place(p_place);
  if v_title is null then raise exception 'no such place' using errcode = 'DS404'; end if;
  insert into app.ai_conversations (id, person_id, place, title) values (p_id, app.current_person(), p_place, v_title) on conflict do nothing;
  if found then return; end if;
  select * into v_known from app.ai_conversations where id = p_id;
  if v_known.person_id <> app.current_person() or v_known.place <> p_place then raise exception 'taken' using errcode = 'DS409'; end if;
end $$;

-- Before the provider is asked. `answered` when this question was answered already.
create function app.begin_answer(p_conversation uuid, p_question uuid, p_text text, p_words text[], p_is_safety boolean, p_most_cents numeric) returns jsonb
  language plpgsql security definer set search_path = ''
as $$
declare
  v_conversation app.ai_conversations := app.lock_conversation(p_conversation);
  v_known app.ai_messages;
begin
  select * into v_known from app.ai_messages where id = p_question;
  if found then
    if v_known.conversation_id <> p_conversation or v_known.text <> p_text or v_known.outcome is not null then raise exception 'taken' using errcode = 'DS409'; end if;
    return jsonb_build_object('answered', true);
  end if;
  if not (select tutor_on from app.ai_settings) then raise exception 'off' using errcode = 'DS503'; end if;
  -- Where to find help is shown whatever is open, used up or failing.
  if p_is_safety then return jsonb_build_object('answered', false); end if;
  if app.title_of_place(v_conversation.place) is null then raise exception 'no longer open' using errcode = 'DS404'; end if;
  return jsonb_build_object('answered', false, 'useId', app.reserve_ai('tutor', p_question, p_most_cents), 'title', v_conversation.title, 'about', app.asked_in_mistake(v_conversation.place),
    'pieces', app.pieces_for_place(v_conversation.place, p_words));
end $$;

-- Keeps the question and its answer. Whatever is no longer open leaves the answer, and one without a source says so.
create function app.keep_answer(
  p_conversation uuid, p_question uuid, p_text text, p_use uuid, p_cents numeric, p_outcome text, p_answer text, p_sources jsonb, p_no_source text
) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_sources jsonb;
  v_answer uuid := gen_random_uuid();
  v_outcome text := p_outcome;
begin
  perform app.lock_conversation(p_conversation);
  if p_use is not null then perform app.end_ai_use(p_use, 'done', p_cents); end if;
  if exists (select from app.ai_messages where id = p_question) then return; end if;
  -- Cheating is not possible by asking first and opening the test then.
  if p_outcome <> 'safety' and app.is_in_open_test(app.current_person()) then raise exception 'a test is open' using errcode = 'DS403'; end if;
  select coalesce(jsonb_agg(value order by place), '[]') into v_sources
    from jsonb_array_elements(p_sources) with ordinality source (value, place) where p_outcome = 'answered' and app.can_open_source(value);
  if p_outcome = 'answered' and v_sources = '[]' then v_outcome := 'noSource'; end if;
  insert into app.ai_messages (id, conversation_id, text) values (p_question, p_conversation, p_text);
  insert into app.ai_messages (id, conversation_id, question_id, text, outcome, sources)
    values (v_answer, p_conversation, p_question, case when v_outcome = 'noSource' then p_no_source else p_answer end, v_outcome, v_sources);
  if v_outcome = 'safety' then insert into app.ai_reports (answer_id, why) values (v_answer, 'safety'); end if;
  update app.ai_conversations set updated_at = clock_timestamp() where id = p_conversation;
end $$;

-- The last 100 messages, or only one question with its answer.
create function app.show_messages(p_conversation uuid, p_question uuid) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    select coalesce(jsonb_agg(case when outcome is null then jsonb_build_object('from', 'student', 'id', id, 'at', app.iso(at), 'text', text)
      else jsonb_build_object('from', 'ai', 'id', id, 'at', app.iso(at), 'text', text, 'outcome', outcome, 'sources', app.show_sources(sources, null), 'rating', rating) end order by position), '[]')
    from (
      select messages.* from app.ai_messages messages join app.ai_conversations conversations on conversations.id = messages.conversation_id
      where conversation_id = p_conversation and conversations.person_id = app.current_person() and (p_question is null or p_question in (messages.id, messages.question_id))
      order by position desc limit 100
    ) newest;
  end;

-- For names in a reply whose request does not say which language it is for.
create function app.own_language() returns text
  language sql stable security definer set search_path = ''
  begin atomic
    select language from identity.users where id = app.current_person();
  end;

create view app.my_conversations with (security_barrier) as
  select id, place, title, updated_at from app.ai_conversations where person_id = (select app.current_person()) and (select app.holds('student'));

create function app.delete_conversation(p_id uuid) returns void
  language plpgsql security definer set search_path = ''
as $$
begin
  perform app.lock_conversation(p_id);
  delete from app.ai_conversations where id = p_id;
end $$;

create function app.rate_answer(p_message uuid, p_rating text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_message app.ai_messages;
begin
  select messages.* into v_message from app.ai_messages messages join app.ai_conversations conversations on conversations.id = messages.conversation_id
    where messages.id = p_message and conversations.person_id = app.current_person() and messages.outcome is not null for update of messages;
  if v_message.id is null then raise exception 'no such answer' using errcode = 'DS404'; end if;
  if v_message.rating is not distinct from p_rating then return; end if;
  update app.ai_messages set rating = p_rating where id = p_message;
  if p_rating = 'wrong' then
    insert into app.ai_reports (answer_id, why) values (p_message, 'wrong') on conflict do nothing;
    update app.ai_settings set rated_wrong = rated_wrong + 1;
  elsif v_message.rating = 'wrong' then
    delete from app.ai_reports where answer_id = p_message and why = 'wrong';
    update app.ai_settings set rated_wrong = greatest(0, rated_wrong - 1);
  end if;
end $$;

-- What an answer said, to make cards from. Reserves a request.
create function app.begin_cards(p_message uuid, p_most_cents numeric) returns jsonb
  language plpgsql security definer set search_path = ''
as $$
declare
  v_text text := (
    select messages.text from app.ai_messages messages join app.ai_conversations conversations on conversations.id = messages.conversation_id
    where messages.id = p_message and conversations.person_id = app.current_person() and messages.outcome = 'answered'
      and exists (select from jsonb_array_elements(messages.sources) source where app.can_open_source(source.value))
  );
begin
  if v_text is null then raise exception 'no such answer' using errcode = 'DS404'; end if;
  return jsonb_build_object('useId', app.reserve_ai('tutor', p_message, p_most_cents), 'text', v_text);
end $$;

-- For the jobs: a conversation goes some days after its last message, with its reports.
create function app.forget_conversations() returns void
  language sql security definer set search_path = ''
  begin atomic
    delete from app.ai_conversations where updated_at < clock_timestamp() - (select keep_days from app.ai_settings) * interval '1 day';
  end;

-- ---- Drafts for teachers ----

create function app.begin_draft(p_id uuid, p_course uuid, p_kind text, p_asked text, p_lessons uuid[], p_documents uuid[], p_most_cents numeric) returns jsonb
  language plpgsql security definer set search_path = '' set jit = off
as $$
declare
  v_known app.ai_drafts;
  v_number integer := (select max(number) from app.course_versions where course_id = p_course);
  v_use uuid;
begin
  if not app.holds('tutor') or not app.teaches(p_course) then raise exception 'no such course' using errcode = 'DS404'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('draft:' || p_id, 0));
  select * into v_known from app.ai_drafts where id = p_id;
  if found then
    if v_known.person_id <> app.current_person() or v_known.asked <> p_asked then raise exception 'taken' using errcode = 'DS409'; end if;
    return jsonb_build_object('known', true);
  end if;
  if exists (
    select from unnest(p_lessons) lesson (id) where not exists (
      select from app.course_versions versions cross join lateral app.lessons_of(versions.content) lessons where versions.course_id = p_course and versions.number = v_number and lessons.id = lesson.id
    )
  ) then
    perform app.refuse_fields(jsonb_build_array(app.field('lessonIds', 'INVALID_FORMAT')));
  end if;
  if exists (select from unnest(p_documents) document (id) where not exists (select from app.course_items where id = document.id and course_id = p_course and kind = 'document')) then
    perform app.refuse_fields(jsonb_build_array(app.field('documentIds', 'INVALID_FORMAT')));
  end if;
  v_use := app.reserve_ai('draft', p_id, p_most_cents);
  insert into app.ai_drafts (id, person_id, course_id, kind, asked) values (p_id, app.current_person(), p_course, p_kind, p_asked);
  return jsonb_build_object('known', false, 'useId', v_use, 'subject', (select content ->> 'subject' from app.course_versions where course_id = p_course and number = v_number),
    'pieces', (
      select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'courseId', p_course, 'lessonId', lesson_id, 'documentId', document_id, 'title', title, 'atSeconds', at_seconds, 'page', page, 'text', text)), '[]')
      from (
        select kind, lesson_id, document_id, title, at_seconds, page, text from (
          select * from app.pieces_of_lessons(p_course, v_number, p_lessons) where kind = 'lesson' order by lesson_id, at_seconds nulls first, language limit 40
        ) lessons
        union all
        select 'document', null, items.id, items.content -> 'title', null, 1, items.content -> 'title' ->> 'en' from app.course_items items where items.id = any (p_documents)
      ) pieces
    ));
end $$;

create function app.end_draft(p_id uuid, p_use uuid, p_cents numeric, p_questions jsonb, p_text text, p_sources jsonb) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_is_done boolean := num_nonnulls(p_questions, p_text) > 0;
begin
  update app.ai_drafts set state = case when v_is_done then 'ready' else 'failed' end, questions = p_questions, text = p_text, sources = p_sources
    where id = p_id and person_id = app.current_person() and state = 'working';
  perform app.end_ai_use(p_use, case when v_is_done then 'done' else 'failed' end, p_cents);
end $$;

create function app.sources_of_draft(p_sources jsonb, p_course uuid) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    select app.show_sources(p_sources, app.teaches(p_course));
  end;

create view app.my_drafts with (security_barrier) as
  select id, course_id, kind, case when state = 'working' and created_at < now() - interval '2 minutes' then 'failed' else state end as state, created_at, questions, text,
    app.sources_of_draft(sources, course_id) as sources, array(select value::uuid from jsonb_each_text(kept) order by key::integer) as kept_question_ids
  from app.ai_drafts where person_id = (select app.current_person()) and (select app.holds('tutor'));

create function app.delete_draft(p_id uuid) returns void
  language plpgsql security definer set search_path = ''
as $$
begin
  delete from app.ai_drafts where id = p_id and person_id = app.current_person() and app.holds('tutor');
  if not found then raise exception 'no such draft' using errcode = 'DS404'; end if;
end $$;

-- An ordinary draft in the bank for each. Its tutor still has to finish it. One that was kept is not kept twice.
create function app.keep_draft(p_id uuid, p_places integer[]) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_draft app.ai_drafts;
  v_place integer;
begin
  select * into v_draft from app.ai_drafts where id = p_id and person_id = app.current_person() and app.holds('tutor') for update;
  if not found then raise exception 'no such draft' using errcode = 'DS404'; end if;
  foreach v_place in array p_places loop
    if v_draft.questions -> v_place is null then perform app.refuse_fields(jsonb_build_array(app.field('questions', 'INVALID_FORMAT'))); end if;
    continue when v_draft.kept ? v_place::text;
    v_draft.kept := v_draft.kept || jsonb_build_object(v_place::text, app.create_question(v_draft.questions -> v_place));
  end loop;
  update app.ai_drafts set kept = v_draft.kept where id = p_id;
end $$;

-- ---- The owner ----

create view app.managed_ai with (security_barrier) as
  select version, tutor_on, drafts_on, messages_per_day, drafts_per_day, monthly_limit_cents, keep_days, rated_wrong, ceil(app.ai_spent())::integer as spent_cents,
    app.ai_paused_until() is not null as is_paused_by_failures,
    (select count(*)::integer from app.ai_uses where state = 'done') as answered,
    (select count(*)::integer from app.ai_uses where state = 'failed') as failed
  from app.ai_settings where (select app.holds('admin'));

create function app.save_ai_settings(p_version integer, p_content jsonb, p_proved boolean, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_old app.ai_settings;
begin
  perform app.require_super_admin();
  select * into v_old from app.ai_settings for update;
  if not p_proved then raise exception 'needs proof' using errcode = 'DS401'; end if;
  if v_old.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  update app.ai_settings set version = version + 1, tutor_on = (p_content ->> 'tutorOn')::boolean, drafts_on = (p_content ->> 'draftsOn')::boolean,
    messages_per_day = (p_content ->> 'messagesPerDay')::integer, drafts_per_day = (p_content ->> 'draftsPerDay')::integer,
    monthly_limit_cents = (p_content ->> 'monthlyLimitCents')::integer, keep_days = (p_content ->> 'keepDays')::integer;
  insert into app.audit_events (action, actor_id, request_id) values ('ai.settingsChanged', app.current_person(), p_request);
end $$;

-- Without whose it is.
create view app.managed_ai_reports with (security_barrier) as
  select reports.id, reports.at, reports.why, questions.text as question, answers.text as answer, reports.done_at is not null as is_done
  from app.ai_reports reports join app.ai_messages answers on answers.id = reports.answer_id join app.ai_messages questions on questions.id = answers.question_id
  where (select app.holds('admin'));

create function app.finish_ai_report(p_id uuid, p_note text, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
begin
  perform app.require_super_admin();
  if not exists (select from app.ai_reports where id = p_id) then raise exception 'no such report' using errcode = 'DS404'; end if;
  update app.ai_reports set done_at = clock_timestamp() where id = p_id and done_at is null;
  if found then insert into app.audit_events (action, actor_id, record_id, reason, request_id) values ('ai.reportDone', app.current_person(), p_id, p_note, p_request); end if;
end $$;

grant execute on function app.own_language, app.ai_state, app.ai_paused_until, app.ai_spent, app.start_conversation, app.begin_answer, app.keep_answer, app.end_ai_use, app.show_messages, app.delete_conversation,
  app.rate_answer, app.begin_cards, app.begin_draft, app.end_draft, app.sources_of_draft, app.delete_draft, app.keep_draft, app.save_ai_settings, app.finish_ai_report to dse_request;
grant select on app.my_conversations, app.my_drafts, app.managed_ai, app.managed_ai_reports to dse_request;
grant execute on function app.forget_conversations to dse_jobs;
