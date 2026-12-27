-- The daily game: one set of questions for each subject and Hong Kong day, the same for everyone. A game is an attempt
-- like those of tests, so answers, marking, corrections, the Mistake Book and the figures need nothing of their own.
-- What differs is who may open one, that it ends at midnight, and that its questions are never those of a test.

alter table app.attempts
  drop constraint attempts_source_check,
  add constraint attempts_source_check check (source in ('test', 'practice', 'mistakes', 'game')),
  add column game_subject text references app.subjects (key) on update cascade,
  add column game_day date,
  add constraint game_is_named check ((source = 'game') = (game_subject is not null) and (game_subject is null) = (game_day is null));
create unique index one_game_a_day on app.attempts (person_id, game_subject, game_day) where source = 'game';
create index on app.attempts (game_subject, game_day) where source = 'game';

create table app.game_hints (
  attempt_id uuid not null references app.attempts on delete cascade,
  question_id uuid not null,
  opened_at timestamptz(3) not null default clock_timestamp(),
  primary key (attempt_id, question_id)
);
alter table app.game_hints enable row level security;

-- ---- Questions of the game ----

create table app.game_questions (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1 check (version > 0),
  question_id uuid not null unique references app.bank_questions,
  -- The finished version that was offered. Its answer key can still be corrected.
  number integer not null,
  subject text not null references app.subjects (key) on update cascade,
  topic text not null,
  state text not null default 'waiting' check (state in ('waiting', 'approved', 'reserve', 'refused', 'withdrawn')),
  hint jsonb not null default '{"en": null, "zh-HK": null}',
  -- The day that an import asked for. Approving it puts it in the set of that day.
  planned_for date,
  offered_at timestamptz(3) not null default clock_timestamp(),
  foreign key (question_id, number) references app.question_versions (question_id, number)
);
create index on app.game_questions (subject, state);
create index on app.game_questions (offered_at desc, id desc);
create index on app.game_questions (question_id, number);
alter table app.game_questions enable row level security;

create table app.game_sets (
  subject text not null references app.subjects (key) on update cascade,
  day date not null,
  version integer not null default 1 check (version > 0),
  size integer not null default 5 check (size in (5, 6)),
  -- From then on nothing in it changes.
  fixed_at timestamptz(3),
  primary key (subject, day)
);
alter table app.game_sets enable row level security;
create table app.game_set_questions (
  subject text not null,
  day date not null,
  position integer not null check (position between 1 and 6),
  -- A question is used once, for ever.
  game_question_id uuid not null unique references app.game_questions,
  primary key (subject, day, position),
  foreign key (subject, day) references app.game_sets on update cascade
);
alter table app.game_set_questions enable row level security;

alter table app.imported_questions add column planned_for date;

-- Sets and what is in them change one at a time.
create function app.lock_games() returns void
  language sql security definer set search_path = ''
  begin atomic
    select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('games', 0));
  end;

create function app.is_in_test(p_question uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select exists (select from app.test_questions where question_id = p_question);
  end;

-- Whether the game has it, or had it once.
create function app.is_in_game(p_question uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select exists (
      select from app.game_questions games where question_id = p_question and (state not in ('refused', 'withdrawn')
        or exists (select from app.game_set_questions where game_question_id = games.id))
    );
  end;

-- As before. A test also cannot name a question of the game, because one would give away the answers of the other.
create or replace function app.item_problems(p_kind text, p_item uuid, p_content jsonb) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    select coalesce(jsonb_agg(app.field(path, code) order by place), '[]') from (
      select 0 as place, 'fileId' as path, 'REQUIRED' as code where p_kind = 'document' and p_content ->> 'fileId' is null
      union all
      select 0, 'questions', 'REQUIRED' where p_kind = 'test' and p_content -> 'questions' = '[]'
      union all
      select named.place, 'questions.' || named.place - 1, 'INVALID_FORMAT'
        from jsonb_array_elements(case when p_kind = 'test' then p_content -> 'questions' else '[]' end) with ordinality as named (value, place)
        where not exists (
          select from app.question_versions versions join app.bank_questions questions on questions.id = versions.question_id
          where versions.question_id = (named.value ->> 'id')::uuid and versions.number = (named.value ->> 'number')::integer
            and not app.is_in_game(versions.question_id)
            and (questions.owner_id = app.current_person() and not questions.archived or exists (
              select from app.test_questions known where known.test_id = p_item and known.question_id = versions.question_id
            ))
        )
      union all
      select 0, value ->> 'path', value ->> 'code' from jsonb_array_elements(case when p_kind = 'task' then app.task_problems(p_content) else '[]' end)
    ) problems;
  end;

-- The same for two people at once: offering a question locks it, and so does a test that names it.
create function app.keep_out_of_game() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  perform from app.bank_questions where id = new.question_id for share;
  if app.is_in_game(new.question_id) then raise exception 'a question of the game' using errcode = 'DS409'; end if;
  return new;
end $$;
create trigger not_in_game before insert on app.test_questions for each row execute function app.keep_out_of_game();

-- ---- Offering ----

create function app.works_on_games() returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select app.holds('content') or app.holds('admin');
  end;

-- What fits the game: one part that the server marks, finished, one's own, and in no test. All or none.
create function app.offer_questions(p_questions uuid[], p_import uuid, p_request text) returns void
  language plpgsql security definer set search_path = '' set jit = off
as $$
declare
  v_person uuid := app.current_person();
  v_ids uuid[] := p_questions;
  v_wrong jsonb;
begin
  if not app.holds('tutor') then raise exception 'needs a tutor' using errcode = 'DS403'; end if;
  if p_import is not null then
    perform from app.question_imports where id = p_import and owner_id = v_person;
    if not found then raise exception 'no such import' using errcode = 'DS404'; end if;
    select array_agg(distinct question_id) into v_ids from app.imported_questions where import_id = p_import;
  end if;
  perform app.lock_games();
  perform from app.bank_questions where id = any (v_ids) order by id for update;
  select jsonb_agg(app.field('questionIds.' || named.place - 1, case when owned.used then 'ALREADY_USED' else 'INVALID_FORMAT' end) order by named.place) into v_wrong
    from unnest(v_ids) with ordinality as named (id, place)
    left join lateral (
      select exists (
          select from app.game_questions games join app.game_set_questions used on used.game_question_id = games.id
          where games.question_id = questions.id and games.number <> questions.latest
        ) as used
      from app.bank_questions questions join app.question_versions versions on versions.question_id = questions.id and versions.number = questions.latest
      where questions.id = named.id and questions.owner_id = v_person and not questions.archived and not app.is_in_test(questions.id)
        and jsonb_array_length(versions.content -> 'parts') = 1 and versions.content -> 'parts' -> 0 ->> 'kind' in ('choice', 'number')
    ) owned on true
    where owned.used is not false;
  if v_ids is null or (v_wrong is not null and p_import is not null) then
    perform app.refuse_fields(jsonb_build_array(app.field('importId', 'INVALID_FORMAT')));
  end if;
  perform app.refuse_fields(coalesce(v_wrong, '[]'));
  insert into app.game_questions as known (question_id, number, subject, topic, planned_for)
    select questions.id, questions.latest, versions.content ->> 'subject', versions.content ->> 'topic', (select max(planned_for) from app.imported_questions where question_id = questions.id)
    from app.bank_questions questions join app.question_versions versions on versions.question_id = questions.id and versions.number = questions.latest
    where questions.id = any (v_ids)
    on conflict (question_id) do update
      set state = 'waiting', number = excluded.number, subject = excluded.subject, topic = excluded.topic, version = known.version + 1, offered_at = clock_timestamp()
      -- One that was offered before stays as it is, unless it was turned down or has a newer version.
      where known.state in ('refused', 'withdrawn') or known.number <> excluded.number;
  insert into app.audit_events (action, actor_id, record_id, request_id) select 'game.offered', v_person, id, p_request from app.game_questions where question_id = any (v_ids);
end $$;

-- Whether a hint says the answer: an option that is right, or the number itself.
create function app.gives_answer(p_part jsonb, p_hint text) returns boolean
  language sql immutable
  begin atomic
    select coalesce(case p_part ->> 'kind'
      when 'choice' then (
        select bool_or(case when char_length(text.value) > 3 then strpos(hint.value, text.value) > 0
          else hint.value ~ ('(^|[^[:alnum:]])' || regexp_replace(text.value, '([^[:alnum:][:space:]])', '\\\1', 'g') || '($|[^[:alnum:]])') end)
        from jsonb_array_elements(p_part -> 'options') option
        cross join (values ('en'), ('zh-HK')) languages (language)
        cross join lateral jsonb_array_elements(app.words_in(option.value -> 'content', language)) block
        cross join lateral (select lower(btrim(normalize(block.value ->> 'text', NFKC))) as value) text
        where p_part -> 'correctIds' ? (option.value ->> 'id') and block.value ->> 'kind' = 'text' and text.value <> ''
      )
      when 'number' then (
        select bool_or(app.read_number(typed.value[1]) = (p_part ->> 'answer')::numeric) from regexp_matches(hint.value, '[+-]?\d[\d,]*(?:\.\d+)?', 'g') typed (value)
      )
    end, false)
    from (select lower(normalize(p_hint, NFKC)) as value) hint;
  end;

create function app.save_game_hint(p_id uuid, p_version integer, p_hint jsonb) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_game app.game_questions;
  v_part jsonb;
begin
  perform app.lock_games();
  select games.* into v_game from app.game_questions games join app.bank_questions questions on questions.id = games.question_id
    where games.id = p_id and (app.holds('content') or (app.holds('tutor') and questions.owner_id = app.current_person())) for update of games;
  if v_game.id is null then raise exception 'no such question' using errcode = 'DS404'; end if;
  if v_game.version = p_version + 1 and v_game.hint = p_hint then return; end if;
  if v_game.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  -- What was approved is changed by those who can approve, and what was played by nobody.
  if (v_game.state in ('approved', 'reserve') and not app.holds('content')) or exists (
    select from app.game_set_questions used join app.game_sets sets using (subject, day) where used.game_question_id = p_id and sets.fixed_at is not null
  ) then
    raise exception 'not any more' using errcode = 'DS403';
  end if;
  select coalesce(answers.content, versions.content) -> 'parts' -> 0 into v_part from app.question_versions versions
    left join app.question_versions answers on answers.question_id = versions.question_id and answers.number = versions.corrected_by
    where versions.question_id = v_game.question_id and versions.number = v_game.number;
  perform app.refuse_fields((
    select coalesce(jsonb_agg(app.field('hint.' || language, 'INVALID_FORMAT')), '[]') from (values ('en'), ('zh-HK')) languages (language)
    where p_hint ->> language is not null and app.gives_answer(v_part, p_hint ->> language)
  ));
  update app.game_questions set hint = p_hint, version = version + 1 where id = p_id;
end $$;

create function app.is_set_fixed(p_subject text, p_day date) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select exists (select from app.game_sets where subject = p_subject and day = p_day and fixed_at is not null);
  end;

create function app.take_out_of_sets(p_game_question uuid) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_used app.game_set_questions;
begin
  select * into v_used from app.game_set_questions where game_question_id = p_game_question;
  if not found or app.is_set_fixed(v_used.subject, v_used.day) then return; end if;
  delete from app.game_set_questions where game_question_id = p_game_question;
  update app.game_sets set version = version + 1 where subject = v_used.subject and day = v_used.day;
end $$;

-- All or none. Nobody decides about their own.
create function app.decide_questions(p_action text, p_items jsonb, p_note text, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_item record;
  v_size integer;
begin
  if not app.works_on_games() then raise exception 'not allowed' using errcode = 'DS403'; end if;
  perform app.lock_games();
  for v_item in
    select named.place, (named.value ->> 'version')::integer as asked, games.*, questions.owner_id, questions.archived,
      app.languages_of(versions.content) = array['en', 'zh-HK'] as is_bilingual
    from jsonb_array_elements(p_items) with ordinality named (value, place)
    left join app.game_questions games on games.id = (named.value ->> 'id')::uuid
    left join app.bank_questions questions on questions.id = games.question_id
    left join app.question_versions versions on versions.question_id = games.question_id and versions.number = games.number
    order by named.place
  loop
    if v_item.id is null then raise exception 'no such question' using errcode = 'DS404'; end if;
    if v_item.owner_id = app.current_person() then raise exception 'their own' using errcode = 'DS403'; end if;
    if v_item.version <> v_item.asked then raise exception 'changed since' using errcode = 'DS409'; end if;
    if not (case p_action when 'approve' then v_item.state in ('waiting', 'reserve') when 'reserve' then v_item.state in ('waiting', 'approved')
      when 'refuse' then v_item.state = 'waiting' else v_item.state in ('approved', 'reserve') end) then
      raise exception 'not possible now' using errcode = 'DS403';
    end if;
    if p_action in ('approve', 'reserve') then
      perform from app.bank_questions where id = v_item.question_id for share;
      if not v_item.is_bilingual or v_item.archived or app.is_in_test(v_item.question_id) then
        perform app.refuse_fields(jsonb_build_array(app.field('items.' || v_item.place - 1, 'INVALID_FORMAT')));
      end if;
    end if;
    update app.game_questions set version = version + 1,
        state = case p_action when 'approve' then 'approved' when 'reserve' then 'reserve' when 'refuse' then 'refused' else 'withdrawn' end
      where id = v_item.id;
    if p_action = 'withdraw' then perform app.take_out_of_sets(v_item.id); end if;
    if p_action = 'approve' and v_item.planned_for > app.today_in_hong_kong() and not exists (select from app.game_set_questions where game_question_id = v_item.id) then
      insert into app.game_sets (subject, day) values (v_item.subject, v_item.planned_for) on conflict do nothing;
      insert into app.game_set_questions (subject, day, position, game_question_id)
        select v_item.subject, v_item.planned_for, places.place, v_item.id from app.game_sets sets cross join lateral generate_series(1, sets.size) places (place)
        where sets.subject = v_item.subject and sets.day = v_item.planned_for and not exists (
          select from app.game_set_questions taken where taken.subject = sets.subject and taken.day = sets.day and taken.position = places.place
        ) order by places.place limit 1;
      if found then update app.game_sets set version = version + 1 where subject = v_item.subject and day = v_item.planned_for; end if;
    end if;
    insert into app.audit_events (action, actor_id, record_id, reason, request_id)
      values ('game.' || case p_action when 'approve' then 'approved' when 'reserve' then 'reserved' when 'refuse' then 'refused' else 'withdrawn' end, app.current_person(), v_item.id, p_note, p_request);
  end loop;
end $$;

-- ---- Sets ----

create function app.save_game_set(p_subject text, p_day date, p_version integer, p_size integer, p_questions uuid[]) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_set app.game_sets;
begin
  if not app.holds('content') then raise exception 'not allowed' using errcode = 'DS403'; end if;
  if not exists (select from app.subjects where key = p_subject) then raise exception 'no such subject' using errcode = 'DS404'; end if;
  perform app.lock_games();
  select * into v_set from app.game_sets where subject = p_subject and day = p_day;
  if p_day <= app.today_in_hong_kong() then raise exception 'it has begun' using errcode = 'DS403'; end if;
  if coalesce(v_set.version, 0) <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  if cardinality(p_questions) > p_size then perform app.refuse_fields(jsonb_build_array(app.field('questionIds', 'INVALID_FORMAT'))); end if;
  perform app.refuse_fields((
    select coalesce(jsonb_agg(app.field('questionIds.' || named.place - 1, case when games.id is null or named.place > named.first then 'INVALID_FORMAT' else 'ALREADY_USED' end) order by named.place), '[]')
    from (select id, place, min(place) over (partition by id) as first from unnest(p_questions) with ordinality every (id, place)) named
    left join app.game_questions games on games.id = named.id and games.subject = p_subject and games.state in ('approved', 'reserve')
    left join app.game_set_questions used on used.game_question_id = named.id and (used.subject, used.day) is distinct from (p_subject, p_day)
    where games.id is null or named.place > named.first or used.day is not null
  ));
  insert into app.game_sets (subject, day, size) values (p_subject, p_day, p_size)
    on conflict (subject, day) do update set size = excluded.size, version = game_sets.version + 1;
  delete from app.game_set_questions where subject = p_subject and day = p_day;
  insert into app.game_set_questions (subject, day, position, game_question_id) select p_subject, p_day, place, id from unnest(p_questions) with ordinality named (id, place);
end $$;

-- Fixes the set of today, once. An editor's choice comes first, then approved questions in an order that depends only on
-- the subject, the day and the questions, then the reserve. At least two topics. False when there are not enough.
create function app.fix_game_set(p_subject text) returns boolean
  language plpgsql security definer set search_path = ''
as $$
declare
  v_day date := app.today_in_hong_kong();
  v_size integer;
  v_chosen uuid[];
  v_spare uuid;
begin
  if app.is_set_fixed(p_subject, v_day) then return true; end if;
  -- Without enough questions, nobody has to wait for a turn.
  if (select count(*) from app.game_questions where subject = p_subject and state in ('approved', 'reserve')) < 5 then return false; end if;
  perform app.lock_games();
  if app.is_set_fixed(p_subject, v_day) then return true; end if;
  v_size := coalesce((select size from app.game_sets where subject = p_subject and day = v_day), 5);
  select array_agg(id order by rank, place, key) into v_chosen from (
    select games.id, ranks.rank, used.position as place, pg_catalog.md5(p_subject || v_day || games.id) as key
    from app.game_questions games left join app.game_set_questions used on used.game_question_id = games.id
    cross join lateral (select case when used.day is not null then 0 when games.state = 'approved' then 1 else 2 end as rank) ranks
    where games.subject = p_subject and games.state in ('approved', 'reserve') and (used.day is null or used.day = v_day)
    order by ranks.rank, used.position, key limit v_size
  ) chosen;
  if coalesce(cardinality(v_chosen), 0) < 5 then return false; end if;
  if (select count(distinct topic) from app.game_questions where id = any (v_chosen)) < 2 then
    -- The last one makes room for another topic.
    select games.id into v_spare from app.game_questions games
      where games.subject = p_subject and games.state in ('approved', 'reserve') and not exists (select from app.game_set_questions where game_question_id = games.id)
        and games.topic <> (select topic from app.game_questions where id = v_chosen[1])
      order by games.state, pg_catalog.md5(p_subject || v_day || games.id) limit 1;
    if v_spare is null then return false; end if;
    v_chosen[cardinality(v_chosen)] := v_spare;
  end if;
  insert into app.game_sets (subject, day, size, fixed_at) values (p_subject, v_day, least(v_size, cardinality(v_chosen)), clock_timestamp())
    on conflict (subject, day) do update set size = excluded.size, fixed_at = excluded.fixed_at, version = game_sets.version + 1;
  delete from app.game_set_questions where subject = p_subject and day = v_day;
  insert into app.game_set_questions (subject, day, position, game_question_id) select p_subject, v_day, place, id from unnest(v_chosen) with ordinality named (id, place);
  return true;
end $$;

-- So that a day counts for the streaks of everyone, also when nobody looked.
create function app.fix_game_sets() returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_subject text;
begin
  for v_subject in
    select distinct subject from app.game_questions where state in ('approved', 'reserve') and not app.is_set_fixed(subject, app.today_in_hong_kong()) order by 1
  loop
    perform app.fix_game_set(v_subject);
  end loop;
end $$;

-- ---- What staff see ----

create function app.game_author(p_person uuid) returns text
  language sql stable security definer set search_path = ''
  begin atomic
    select coalesce(app.shown_name(p_person), '–') where app.works_on_games() or p_person = app.current_person();
  end;

create view app.managed_game_questions with (security_barrier) as
  select games.id, games.version, games.question_id, games.number, games.subject, games.topic, games.state, games.hint, games.offered_at,
    versions.content ->> 'difficulty' as difficulty, array[versions.content -> 'parts' -> 0 ->> 'kind'] as kinds, app.marks_of(versions.content) as marks,
    app.excerpt_of(versions.content, 'en') as en, app.excerpt_of(versions.content, 'zh-HK') as zh,
    app.has_words(versions.content -> 'parts' -> 0 -> 'prompt', 'en') and app.has_words(versions.content -> 'parts' -> 0 -> 'prompt', 'zh-HK') as is_bilingual,
    (select to_char(day, 'YYYY-MM-DD') from app.game_set_questions where game_question_id = games.id) as used_on,
    app.is_in_test(games.question_id) as is_in_test,
    (select app.works_on_games()) and questions.owner_id <> (select app.current_person()) as can_decide,
    app.game_author(questions.owner_id) as author_name,
    (select import_id from app.imported_questions where question_id = games.question_id limit 1) as import_id
  from app.game_questions games
  join app.bank_questions questions on questions.id = games.question_id
  join app.question_versions versions on versions.question_id = games.question_id and versions.number = games.number
  where (select app.works_on_games()) or ((select app.holds('tutor')) and questions.owner_id = (select app.current_person()));

-- The version that was offered, with its answers. Null for anyone who does not approve it and did not make it.
create function app.game_question_content(p_id uuid) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    select versions.content from app.game_questions games
    join app.bank_questions questions on questions.id = games.question_id
    join app.question_versions versions on versions.question_id = games.question_id and versions.number = games.number
    where games.id = p_id and (app.works_on_games() or (app.holds('tutor') and questions.owner_id = app.current_person()));
  end;

-- Every day from one to the other, also without a set.
create function app.show_game_sets(p_subject text, p_from date, p_to date) returns jsonb
  language sql stable security definer set search_path = '' set jit = off
  begin atomic
    select jsonb_agg(jsonb_build_object(
      'subject', p_subject, 'day', to_char(days.day, 'YYYY-MM-DD'), 'version', coalesce(sets.version, 0), 'size', coalesce(sets.size, 5),
      'state', case when sets.fixed_at is not null then 'fixed' when coalesce(chosen.count, 0) = 0 then 'empty' when chosen.count < sets.size or chosen.topics < 2 then 'short' else 'ready' end,
      'questions', coalesce(chosen.questions, '[]'),
      'players', (select count(*) from app.attempts where source = 'game' and game_subject = p_subject and game_day = days.day)
    ) order by days.day)
    from (select day::date from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') every (day)) days
    left join app.game_sets sets on sets.subject = p_subject and sets.day = days.day
    left join lateral (
      select count(*) as count, count(distinct games.topic) as topics, jsonb_agg(jsonb_build_object('id', games.id, 'topic', games.topic,
        'excerpt', coalesce(app.excerpt_of(versions.content, 'en'), app.excerpt_of(versions.content, 'zh-HK'), games.topic), 'isReserve', games.state = 'reserve') order by used.position) as questions
      from app.game_set_questions used join app.game_questions games on games.id = used.game_question_id
      join app.question_versions versions on versions.question_id = games.question_id and versions.number = games.number
      where used.subject = p_subject and used.day = days.day
    ) chosen on true
    where app.works_on_games();
  end;

-- Each day needs five questions, and one of another topic than the most common one.
create function app.game_supply(p_subject text, out days_left integer, out reserve_left integer)
  language sql stable security definer set search_path = ''
  begin atomic
    with free as (
      select games.state, games.topic from app.game_questions games left join app.game_set_questions used on used.game_question_id = games.id
      where games.subject = p_subject and games.state in ('approved', 'reserve') and (used.day is null or not app.is_set_fixed(used.subject, used.day))
    ), topics as (select count(*) as count from free where state = 'approved' group by topic)
    select least(coalesce(sum(count), 0) / 5, coalesce(sum(count) - max(count), 0))::integer, (select count(*)::integer from free where state = 'reserve') from topics;
  end;

-- ---- The student ----

-- The subjects whose game the current person has now, each with the course that lasts longest.
create function app.game_subjects() returns table (subject text, course_id uuid)
  language sql stable security definer set search_path = ''
  begin atomic
    select distinct on (versions.content ->> 'subject') versions.content ->> 'subject', mine.course_id
    from app.my_courses mine join app.course_versions versions on versions.course_id = mine.course_id and versions.number = app.seen_version(mine.course_id)
    where mine.state = 'active' and versions.content -> 'includes' ? 'dailyGame' and app.holds('student')
    order by versions.content ->> 'subject', mine.ends_at desc, mine.course_id;
  end;

-- As before. A game needs the game of its subject, from whichever course. Its result stays with the student.
create or replace function app.can_open_attempt(p_attempt uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select case when attempts.source = 'game' then attempts.person_id = app.current_person()
        and (attempts.submitted_at is not null or attempts.game_subject in (select subject from app.game_subjects()))
      else (
        select bool_and(app.has_course_access(courses.course_id))
        from (select distinct course_id from app.attempt_questions where attempt_id = p_attempt) courses
      ) end
    from app.attempts where id = p_attempt;
  end;

-- Midnight ends a game without a grace, with the answers it has.
create function app.end_games() returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_attempt uuid;
begin
  for v_attempt in
    select id from app.attempts where person_id = app.current_person() and source = 'game' and submitted_at is null and ends_at <= clock_timestamp() order by id
  loop
    perform from app.attempts where id = v_attempt and submitted_at is null for update;
    if found then perform app.finish_attempt(v_attempt, true); end if;
  end loop;
end $$;

-- Days in a row with a finished game that has an answer. Days without a set are left out, and today counts once it is played.
create function app.game_streak(p_person uuid, p_subject text, out days integer, out best integer)
  language sql stable security definer set search_path = ''
  begin atomic
    with every as (
      select sets.day, row_number() over (order by sets.day) as place, exists (
        select from app.attempts where person_id = p_person and source = 'game' and game_subject = p_subject and game_day = sets.day and submitted_at is not null
          and exists (select from app.attempt_answers where attempt_id = attempts.id and app.is_answered(answer))
      ) as is_played
      from app.game_sets sets where sets.subject = p_subject and sets.fixed_at is not null and sets.day <= app.today_in_hong_kong()
    ), runs as (
      select max(place) as last, count(*)::integer as length from (
        select place, place - row_number() over (order by place) as run from every where is_played
      ) played group by run
    )
    select
      coalesce((select length from runs where last = (select max(place) from every where is_played or day < app.today_in_hong_kong())), 0),
      coalesce((select max(length) from runs), 0);
  end;

create function app.enter_game() returns void
  language plpgsql stable security definer set search_path = ''
as $$
begin
  if not app.holds('student') then raise exception 'not a student' using errcode = 'DS403'; end if;
  if not (select game_open from app.site_settings) then raise exception 'closed' using errcode = 'DS503'; end if;
end $$;

create function app.show_daily_game(p_locale text) returns jsonb
  language plpgsql security definer set search_path = ''
as $$
declare
  v_day date := app.today_in_hong_kong();
  v_subject record;
  v_items jsonb := '[]';
  v_attempt app.attempts;
  v_is_ready boolean;
begin
  perform app.enter_game();
  for v_subject in
    select games.subject, case p_locale when 'en' then name_en else name_zh end as name from app.game_subjects() games join app.subjects on subjects.key = games.subject order by 2, 1
  loop
    v_is_ready := app.fix_game_set(v_subject.subject);
    select * into v_attempt from app.attempts where person_id = app.current_person() and source = 'game' and game_subject = v_subject.subject and game_day = v_day;
    v_items := v_items || (select jsonb_build_object('subject', v_subject.subject, 'subjectName', v_subject.name,
      'state', case when not v_is_ready then 'noSet' when v_attempt.id is null then 'ready' when v_attempt.submitted_at is null then 'open' else 'done' end,
      'questions', case when v_is_ready then (select size from app.game_sets where subject = v_subject.subject and day = v_day) end,
      'attemptId', v_attempt.id, 'streakDays', days, 'bestStreakDays', best) from app.game_streak(app.current_person(), v_subject.subject));
  end loop;
  return jsonb_build_object('day', to_char(v_day, 'YYYY-MM-DD'), 'now', app.iso(clock_timestamp()), 'closesAt', app.iso(app.start_of_day(v_day + 1)), 'items', v_items);
end $$;

-- Two at once get the same one.
create function app.start_game(p_subject text) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.current_person();
  v_day date := app.today_in_hong_kong();
  v_course uuid := (select course_id from app.game_subjects() where subject = p_subject);
  v_id uuid;
begin
  perform app.enter_game();
  if v_course is null then raise exception 'no such game' using errcode = 'DS404'; end if;
  if not app.fix_game_set(p_subject) then raise exception 'no set' using errcode = 'DS403'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('attempts:' || v_person, 0));
  select id into v_id from app.attempts where person_id = v_person and source = 'game' and game_subject = p_subject and game_day = v_day;
  if found then return v_id; end if;
  insert into app.attempts (person_id, source, title, marked_by, extra_percent, ends_at, out_of, self_out_of, game_subject, game_day)
    select v_person, 'game', jsonb_build_object('en', 'Daily game: ' || max(subjects.name_en), 'zh-HK', '每日挑戰：' || max(subjects.name_zh)), 'self', 0, app.start_of_day(v_day + 1),
      sum(app.marks_of(versions.content)), 0, p_subject, v_day
    from app.game_set_questions used join app.game_questions games on games.id = used.game_question_id
    join app.question_versions versions on versions.question_id = games.question_id and versions.number = games.number
    join app.subjects on subjects.key = used.subject
    where used.subject = p_subject and used.day = v_day
    returning id into v_id;
  insert into app.attempt_questions (attempt_id, position, question_id, number, course_id)
    select v_id, used.position, games.question_id, games.number, v_course
    from app.game_set_questions used join app.game_questions games on games.id = used.game_question_id where used.subject = p_subject and used.day = v_day;
  return v_id;
end $$;

-- ---- One address for each: a game is not found among the attempts of tests ----

create function app.is_game(p_attempt uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select exists (select from app.attempts where id = p_attempt and source = 'game');
  end;
create function app.need_game(p_attempt uuid, p_is_game boolean) returns void
  language plpgsql stable security definer set search_path = ''
as $$
begin
  if app.is_game(p_attempt) <> p_is_game then raise exception 'no such attempt' using errcode = 'DS404'; end if;
end $$;

alter function app.attempt_paper(uuid, text) rename to paper_of_attempt;
alter function app.save_answer(uuid, uuid, integer, jsonb, boolean, integer) rename to save_answer_of;
alter function app.submit_attempt(uuid) rename to submit_any_attempt;
revoke execute on function app.paper_of_attempt, app.save_answer_of, app.submit_any_attempt from dse_request;

create function app.attempt_paper(p_attempt uuid, p_locale text) returns jsonb
  language plpgsql stable security definer set search_path = ''
as $$
begin
  perform app.need_game(p_attempt, false);
  return app.paper_of_attempt(p_attempt, p_locale);
end $$;
create function app.save_answer(p_attempt uuid, p_part uuid, p_revision integer, p_answer jsonb, p_flagged boolean, p_seconds integer) returns jsonb
  language plpgsql security definer set search_path = ''
as $$
begin
  perform app.need_game(p_attempt, false);
  return app.save_answer_of(p_attempt, p_part, p_revision, p_answer, p_flagged, p_seconds);
end $$;
create function app.submit_attempt(p_attempt uuid) returns void
  language plpgsql security definer set search_path = ''
as $$
begin
  perform app.need_game(p_attempt, false);
  perform app.submit_any_attempt(p_attempt);
end $$;

create or replace view app.my_attempts with (security_barrier) as
  select id, test_id, title, started_at, ends_at, submitted_at, marks, out_of,
    case when submitted_at is null then 'open'
      when exists (select from app.attempt_answers where attempt_id = attempts.id and outcome = 'waiting') then 'provisional' else 'final' end as state
  from app.attempts where person_id = (select app.current_person()) and source <> 'game';

-- A hint is null until it was asked for. `hasHint` says that there is one.
create function app.game_paper(p_attempt uuid, p_locale text) returns jsonb
  language plpgsql stable security definer set search_path = '' set jit = off
as $$
declare
  v_attempt app.attempts;
  v_paper jsonb;
begin
  perform app.need_game(p_attempt, true);
  v_paper := app.paper_of_attempt(p_attempt, p_locale);
  select * into v_attempt from app.attempts where id = p_attempt;
  return jsonb_build_object('id', p_attempt, 'subject', v_attempt.game_subject,
    'subjectName', (select case p_locale when 'en' then name_en else name_zh end from app.subjects where key = v_attempt.game_subject),
    'day', to_char(v_attempt.game_day, 'YYYY-MM-DD'), 'now', v_paper -> 'now', 'closesAt', v_paper -> 'endsAt',
    'questions', (
      select jsonb_agg(jsonb_build_object('question', question.value, 'topic', games.topic, 'hasHint', games.hint ->> (question.value ->> 'language') is not null,
        'hint', case when opened.question_id is not null then games.hint -> (question.value ->> 'language') end) order by question.place)
      from jsonb_array_elements(v_paper -> 'questions') with ordinality question (value, place)
      join app.game_questions games on games.question_id = (question.value ->> 'id')::uuid
      left join app.game_hints opened on opened.attempt_id = p_attempt and opened.question_id = games.question_id
    ));
end $$;

create function app.lock_open_game(p_attempt uuid) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_attempt app.attempts;
begin
  perform app.need_game(p_attempt, true);
  v_attempt := app.lock_attempt(p_attempt);
  if v_attempt.submitted_at is not null or v_attempt.ends_at <= clock_timestamp() then raise exception 'it is over' using errcode = 'DS409'; end if;
end $$;

create function app.save_game_answer(p_attempt uuid, p_part uuid, p_revision integer, p_answer jsonb) returns jsonb
  language plpgsql security definer set search_path = ''
as $$
begin
  perform app.lock_open_game(p_attempt);
  return app.save_answer_of(p_attempt, p_part, p_revision, p_answer, false, 0);
end $$;

create function app.open_game_hint(p_attempt uuid, p_question uuid, p_locale text) returns text
  language plpgsql security definer set search_path = ''
as $$
declare
  v_hint text;
begin
  perform app.lock_open_game(p_attempt);
  select games.hint ->> app.language_for(versions.content, p_locale) into v_hint
    from app.attempt_questions questions join app.game_questions games on games.question_id = questions.question_id
    join app.question_versions versions on versions.question_id = questions.question_id and versions.number = questions.number
    where questions.attempt_id = p_attempt and questions.question_id = p_question;
  if v_hint is null then raise exception 'no hint' using errcode = 'DS404'; end if;
  insert into app.game_hints (attempt_id, question_id) values (p_attempt, p_question) on conflict do nothing;
  return v_hint;
end $$;

create function app.finish_game(p_attempt uuid) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_attempt app.attempts;
begin
  perform app.need_game(p_attempt, true);
  v_attempt := app.lock_attempt(p_attempt);
  if v_attempt.submitted_at is null then perform app.finish_attempt(p_attempt, v_attempt.ends_at <= clock_timestamp()); end if;
end $$;

create function app.game_result(p_attempt uuid, p_locale text) returns jsonb
  language plpgsql stable security definer set search_path = '' set jit = off
as $$
declare
  v_attempt app.attempts;
  v_result jsonb;
begin
  perform app.need_game(p_attempt, true);
  v_result := app.attempt_result(p_attempt, p_locale);
  select * into v_attempt from app.attempts where id = p_attempt;
  return jsonb_build_object('attemptId', p_attempt, 'subject', v_attempt.game_subject,
    'subjectName', (select case p_locale when 'en' then name_en else name_zh end from app.subjects where key = v_attempt.game_subject),
    'day', to_char(v_attempt.game_day, 'YYYY-MM-DD'), 'finishedAt', v_result -> 'submittedAt', 'endedByMidnight', v_result -> 'endedByTime',
    'marks', v_result -> 'marks', 'outOf', v_result -> 'outOf', 'questions', v_result -> 'questions',
    'hintsUsed', (select count(*) from app.game_hints where attempt_id = p_attempt), 'streakDays', (select days from app.game_streak(v_attempt.person_id, v_attempt.game_subject)));
end $$;

create view app.my_games with (security_barrier) as
  select attempts.id, attempts.game_subject as subject, subjects.name_en, subjects.name_zh, to_char(game_day, 'YYYY-MM-DD') as day, submitted_at, marks, out_of
  from app.attempts join app.subjects on subjects.key = attempts.game_subject
  where person_id = (select app.current_person()) and source = 'game' and submitted_at is not null;

-- ---- Pictures of the questions that staff look at ----

create function app.sees_game_file(p_file uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select app.works_on_games() and exists (
      select from app.file_uses uses join app.question_versions versions on versions.question_id = uses.owner_id and uses.number in (versions.number, versions.corrected_by)
      join app.game_questions games on games.question_id = versions.question_id and games.number = versions.number
      where uses.file_id = p_file and uses.kind = 'question'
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
        where uses.file_id = p_file and uses.kind in ('document', 'task')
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
      select false where app.sees_question_file(p_file) or app.sees_game_file(p_file)
      union all
      -- A picture of a question that was offered for the game, for whoever approves it.
      select false from app.file_uses uses
        join app.question_versions versions on versions.question_id = uses.owner_id and uses.number in (versions.number, versions.corrected_by)
        join app.game_questions games on games.question_id = versions.question_id and games.number = versions.number
        where uses.file_id = p_file and uses.kind = 'question' and app.works_on_games()
      union all
      select true where app.sees_task_file(p_file)
    ) reasons;
  end;

-- ---- The import, with a picture and a day ----

create or replace function app.commit_import(p_id uuid, p_version integer, p_hash text, p_request_id text) returns void
  language plpgsql security definer set search_path = '' set jit = off
as $$
declare
  v_import app.question_imports := app.lock_import(p_id, p_version);
  v_question record;
begin
  if v_import.state <> 'checked' or v_import.hash <> p_hash then raise exception 'not what was checked' using errcode = 'DS409'; end if;
  if (v_import.counts ->> 'rejected')::integer > 0 or v_import.questions = '[]' then
    raise exception 'has rejected rows, or nothing to save' using errcode = 'DS403';
  end if;
  if exists (select from app.questions_in(v_import.questions) questions cross join lateral unnest(questions.external_ids) external (id)
      join app.imported_questions known on known.owner_id = v_import.owner_id and known.external_id = external.id)
    or exists (select from app.questions_in(v_import.questions) questions where not exists (select from app.subjects where key = questions.content ->> 'subject')) then
    raise exception 'something changed since the check' using errcode = 'DS409';
  end if;
  if exists (select from app.questions_in(v_import.questions) questions where questions.is_ready and app.question_problems(questions.content) <> '[]') then
    raise exception 'a question is not complete' using errcode = 'DS403';
  end if;
  insert into app.bank_questions (id, owner_id, content, search_text)
    select id, v_import.owner_id, content, app.search_text_of(content) from app.questions_in(v_import.questions);
  insert into app.question_parts (id, question_id)
    select (part.value ->> 'id')::uuid, questions.id
    from app.questions_in(v_import.questions) questions cross join lateral jsonb_array_elements(questions.content -> 'parts') part;
  insert into app.question_versions (question_id, number, content) select id, 1, content from app.questions_in(v_import.questions) where is_ready;
  update app.bank_questions set latest = 1, version = 2 where id in (select id from app.questions_in(v_import.questions) where is_ready);
  for v_question in select id, is_ready, app.files_of_question(content) as files from app.questions_in(v_import.questions) order by id loop
    continue when v_question.files = '[]';
    if app.use_files('question', v_question.id, 0, v_question.files) <> '{}' then raise exception 'a picture is gone' using errcode = 'DS409'; end if;
    if v_question.is_ready then perform app.use_files('question', v_question.id, 1, v_question.files); end if;
  end loop;
  insert into app.imported_questions (owner_id, external_id, import_id, question_id, version, planned_for)
    select v_import.owner_id, external.value, p_id, (question.value ->> 'id')::uuid, case when (question.value ->> 'isReady')::boolean then 2 else 1 end, (question.value ->> 'plannedFor')::date
    from jsonb_array_elements(v_import.questions) question cross join lateral jsonb_array_elements_text(question.value -> 'externalIds') external (value);
  update app.question_imports set state = 'committed', questions = null, version = version + 1 where id = p_id;
  perform app.record_publishing('question', p_id, null, 'import', jsonb_array_length(v_import.questions), null, p_request_id);
end $$;

-- As before, and none that was offered for the game.
create or replace function app.unused_imported(p_import uuid) returns table (question_id uuid)
  language sql stable security definer set search_path = ''
  begin atomic
    select distinct imported.question_id from app.imported_questions imported
    join app.bank_questions questions on questions.id = imported.question_id
    where imported.import_id = p_import and questions.version = imported.version and not questions.archived
      and not exists (select from app.attempt_questions used where used.question_id = questions.id)
      and not exists (select from app.test_questions named where named.question_id = questions.id)
      and not exists (select from app.game_questions games where games.question_id = questions.id);
  end;

-- The current tutor's own pictures that a question can use.
create function app.ready_pictures(p_ids uuid[]) returns setof uuid
  language sql stable security definer set search_path = ''
  begin atomic
    select id from app.files where id = any (p_ids) and sender_id = app.current_person() and state = 'ready' and removing_at is null and purpose = 'questionPicture';
  end;

-- As before, and midnight, when the sets of the next day are fixed.
create or replace function app.due_moments(p_compare interval) returns table (at timestamptz)
  language sql stable security definer set search_path = ''
  begin atomic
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
    union all
    -- The next time that the clock shows each chosen time. Weekly ones are looked at every day, which costs nothing.
    select times.at + case when times.at <= clock_timestamp() then interval '1 day' else interval '0' end
    from (
      select distinct (app.today_in_hong_kong() + coalesce(daily_at, '09:00')::time) at time zone 'Asia/Hong_Kong'
      from app.study_plans where daily_at is not null or is_weekly
    ) times (at)
    union all
    select app.start_of_day(app.today_in_hong_kong() + 1) where exists (select from app.game_questions where state in ('approved', 'reserve'));
  end;

grant execute on function app.works_on_games, app.game_question_content, app.game_author, app.is_in_test, app.offer_questions, app.save_game_hint, app.decide_questions, app.save_game_set, app.show_game_sets, app.game_supply,
  app.end_games, app.show_daily_game, app.start_game, app.attempt_paper, app.save_answer, app.submit_attempt, app.game_paper, app.save_game_answer, app.open_game_hint, app.finish_game, app.game_result,
  app.ready_pictures to dse_request;
grant select on app.managed_game_questions, app.my_games to dse_request;
grant execute on function app.fix_game_sets to dse_jobs;
