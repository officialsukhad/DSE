-- The question bank and tests. A question belongs to its tutor and can be used in any of their courses. It has a draft
-- and numbered versions that never change. A test is an item of one course and names numbered questions.
-- A wrong answer key is repaired by a correction: a newer version that differs only in the right answers and explanations.
-- From then on, the older versions are marked and explained with it.

create table app.bank_questions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references identity.users on delete restrict,
  version integer not null default 1 check (version > 0),
  -- The draft, in the shape of the shared contract.
  content jsonb not null,
  -- Made from the content, in lower case: what a tutor can search for.
  search_text text not null,
  latest integer check (latest > 0),
  archived boolean not null default false,
  -- The last save, and which version it replaced. A repeated save is recognised by them.
  saved_by uuid,
  saved_from integer,
  created_at timestamptz(3) not null default clock_timestamp(),
  updated_at timestamptz(3) not null default clock_timestamp()
);
create index on app.bank_questions (owner_id, updated_at desc, id desc);
alter table app.bank_questions enable row level security;
create trigger fixed after update on app.bank_questions for each row execute function
  app.keep_unchanged('version', 'content', 'search_text', 'latest', 'archived', 'saved_by', 'saved_from', 'updated_at');

create table app.question_versions (
  question_id uuid not null references app.bank_questions,
  number integer not null check (number > 0),
  content jsonb not null,
  finished_at timestamptz(3) not null default clock_timestamp(),
  -- The version with the repaired answer key, always the newest of them.
  corrected_by integer check (corrected_by > number),
  primary key (question_id, number),
  foreign key (question_id, corrected_by) references app.question_versions
);
alter table app.question_versions enable row level security;
create trigger fixed after update or delete on app.question_versions for each row execute function app.keep_unchanged('corrected_by');
create trigger kept before truncate on app.question_versions for each statement execute function app.keep_unchanged();
alter table app.bank_questions add foreign key (id, latest) references app.question_versions (question_id, number);

-- A part belongs to one question for ever, also when a draft no longer has it. Answers and mistakes are found by it.
create table app.question_parts (
  id uuid primary key,
  question_id uuid not null references app.bank_questions
);
create index on app.question_parts (question_id);
alter table app.question_parts enable row level security;
create trigger fixed after update or delete on app.question_parts for each row execute function app.keep_unchanged();

-- Why an answer key was repaired, and by whom. A job then marks the submitted attempts again.
create table app.question_corrections (
  question_id uuid not null,
  number integer not null,
  person_id uuid not null references identity.users on delete restrict,
  reason text not null check (char_length(reason) between 1 and 1000),
  created_at timestamptz(3) not null default clock_timestamp(),
  done_at timestamptz(3),
  primary key (question_id, number),
  foreign key (question_id, number) references app.question_versions
);
create index on app.question_corrections (created_at) where done_at is null;
alter table app.question_corrections enable row level security;
create trigger fixed after update or delete on app.question_corrections for each row execute function app.keep_unchanged('done_at');

alter table app.audit_events drop constraint audit_events_action_check;
alter table app.audit_events add constraint audit_events_action_check
  check (action ~ '^(staff|account|course|content|subject|commerce|ticket|question)\.[a-zA-Z]+$');

-- What each finished test names, made from its content.
create table app.test_questions (
  test_id uuid not null,
  test_number integer not null,
  position integer not null check (position > 0),
  question_id uuid not null,
  question_number integer not null,
  primary key (test_id, test_number, position),
  unique (test_id, test_number, question_id),
  foreign key (test_id, test_number) references app.item_versions (item_id, number),
  foreign key (question_id, question_number) references app.question_versions
);
create index on app.test_questions (question_id, question_number);
alter table app.test_questions enable row level security;
create trigger fixed after update or delete on app.test_questions for each row execute function app.keep_unchanged();

create function app.keep_test_questions() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  insert into app.test_questions (test_id, test_number, position, question_id, question_number)
    select new.item_id, new.number, named.place, (named.value ->> 'id')::uuid, (named.value ->> 'number')::integer
    from jsonb_array_elements(new.content -> 'questions') with ordinality as named (value, place)
    where exists (select from app.course_items where id = new.item_id and kind = 'test');
  return null;
end $$;
create trigger questions after insert on app.item_versions for each row execute function app.keep_test_questions();

-- ---- Reading the content of a question ----

-- Every text in it, with its path. A needed one must be there in each language that the question has.
create function app.pieces_of(p_content jsonb) returns table (path text, value jsonb, is_needed boolean, is_answer boolean, place integer)
  language sql immutable
  begin atomic
    select 'stem', p_content -> 'stem', false, false, 0
    union all
    select 'parts.' || part.place - 1 || '.' || piece.name, part.value -> piece.name, piece.is_needed, piece.is_answer, part.place::integer
      from jsonb_array_elements(p_content -> 'parts') with ordinality as part (value, place)
      cross join (values ('prompt', true, false), ('explanation', false, true), ('guide', true, true)) piece (name, is_needed, is_answer)
      where piece.name <> 'guide' or part.value ->> 'kind' = 'written'
    union all
    select 'parts.' || part.place - 1 || '.options.' || option.place - 1 || '.content', option.value -> 'content', true, false, part.place::integer
      from jsonb_array_elements(p_content -> 'parts') with ordinality as part (value, place)
      cross join lateral jsonb_array_elements(part.value -> 'options') with ordinality as option (value, place)
      where part.value ->> 'kind' = 'choice';
  end;

create function app.has_words(p_piece jsonb, p_language text) returns boolean
  language sql immutable
  return coalesce(jsonb_typeof(p_piece -> p_language) = 'array' and p_piece -> p_language <> '[]', false);

-- The languages that a question is written in. A finished one is complete in each of them.
create function app.languages_of(p_content jsonb) returns text[]
  language sql immutable
  begin atomic
    select array(
      select language from (values ('en', 1), ('zh-HK', 2)) languages (language, place)
      where exists (select from app.pieces_of(p_content) pieces where app.has_words(pieces.value, language)) order by place
    );
  end;

create function app.marks_of(p_content jsonb) returns integer
  language sql immutable
  return (select coalesce(sum((value ->> 'marks')::integer), 0)::integer from jsonb_array_elements(p_content -> 'parts'));

-- The first words, for a list.
create function app.excerpt_of(p_content jsonb, p_language text) returns text
  language sql immutable
  begin atomic
    select left(block.value ->> 'text', 200)
    from app.pieces_of(p_content) pieces
    cross join lateral jsonb_array_elements(case when app.has_words(pieces.value, p_language) then pieces.value -> p_language else '[]' end)
      with ordinality as block (value, place)
    where block.value ->> 'kind' = 'text' and not pieces.is_answer
    order by pieces.place, pieces.path like '%options%', pieces.path, block.place limit 1;
  end;

create function app.search_text_of(p_content jsonb) returns text
  language sql immutable
  begin atomic
    select lower(concat_ws(' ', p_content ->> 'topic', p_content ->> 'paper', string_agg(block.value ->> 'text', ' ')))
    from app.pieces_of(p_content) pieces
    cross join (values ('en'), ('zh-HK')) languages (language)
    cross join lateral jsonb_array_elements(case when app.has_words(pieces.value, language) then pieces.value -> language else '[]' end) block
    where not pieces.is_answer;
  end;

create function app.files_of_question(p_content jsonb) returns jsonb
  language sql immutable
  begin atomic
    select coalesce(jsonb_agg(jsonb_build_object('id', block.value -> 'fileId', 'purpose', 'questionPicture', 'isAnswer', pieces.is_answer,
      'path', pieces.path || '.' || language || '.' || block.place - 1 || '.fileId')), '[]')
    from app.pieces_of(p_content) pieces
    cross join (values ('en'), ('zh-HK')) languages (language)
    cross join lateral jsonb_array_elements(case when app.has_words(pieces.value, language) then pieces.value -> language else '[]' end)
      with ordinality as block (value, place)
    where block.value ->> 'kind' = 'picture';
  end;

-- What keeps a question from being finished.
create function app.question_problems(p_content jsonb) returns jsonb
  language sql immutable set jit = off
  begin atomic
    select coalesce(jsonb_agg(app.field(path, code) order by path), '[]') from (
      select pieces.path || '.' || language as path, 'REQUIRED' as code
        from app.pieces_of(p_content) pieces
        cross join unnest(case when app.languages_of(p_content) = '{}' then array['en'] else app.languages_of(p_content) end) language
        where not app.has_words(pieces.value, language)
          and (pieces.is_needed or app.has_words(pieces.value, case language when 'en' then 'zh-HK' else 'en' end))
      union all
      select 'parts.' || part.place - 1 || '.correctIds', 'INVALID_FORMAT'
        from jsonb_array_elements(p_content -> 'parts') with ordinality as part (value, place)
        where part.value ->> 'kind' = 'choice' and exists (
          select from jsonb_array_elements_text(part.value -> 'correctIds') correct (id)
          where not exists (select from jsonb_array_elements(part.value -> 'options') option where option.value ->> 'id' = correct.id)
        )
      union all
      select 'parts.' || part.place - 1 || '.tolerance', 'INVALID_FORMAT'
        from jsonb_array_elements(p_content -> 'parts') with ordinality as part (value, place)
        where part.value ->> 'kind' = 'number' and (part.value ->> 'tolerance')::numeric < 0
      union all
      select 'rights.note', 'REQUIRED' where p_content -> 'rights' ->> 'kind' <> 'ownWork' and p_content -> 'rights' ->> 'note' = ''
    ) problems;
  end;

-- Everything that a correction may not change.
create function app.without_answers(p_content jsonb) returns jsonb
  language sql immutable
  return jsonb_set(p_content, '{parts}', (
    select jsonb_agg(value - array['correctIds', 'answer', 'tolerance', 'explanation'] order by place)
    from jsonb_array_elements(p_content -> 'parts') with ordinality as part (value, place)
  ));

-- ---- Questions: changes ----

-- Someone has answered this version. The next slice fills it.
create function app.is_used_question(p_question uuid, p_number integer) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select false;
  end;

-- Checks what the content refers to, and takes its parts and files for this question.
create function app.keep_question(p_id uuid, p_content jsonb) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_files jsonb := app.files_of_question(p_content);
  v_refused uuid[];
begin
  if not exists (select from app.subjects where key = p_content ->> 'subject') then
    perform app.refuse_fields(jsonb_build_array(app.field('subject', 'INVALID_FORMAT')));
  end if;
  insert into app.question_parts (id, question_id)
    select (value ->> 'id')::uuid, p_id from jsonb_array_elements(p_content -> 'parts') order by 1 on conflict do nothing;
  perform app.refuse_fields((
    select coalesce(jsonb_agg(app.field('parts.' || part.place - 1 || '.id', 'ALREADY_USED') order by part.place), '[]')
    from jsonb_array_elements(p_content -> 'parts') with ordinality as part (value, place)
    join app.question_parts known on known.id = (part.value ->> 'id')::uuid where known.question_id <> p_id
  ));
  v_refused := app.use_files('question', p_id, 0, v_files);
  perform app.refuse_fields((
    select coalesce(jsonb_agg(app.field(value ->> 'path', 'INVALID_FORMAT')), '[]')
    from jsonb_array_elements(v_files) where (value ->> 'id')::uuid = any (v_refused)
  ));
end $$;

create function app.create_question(p_content jsonb) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not app.holds('tutor') then raise exception 'needs a tutor' using errcode = 'DS403'; end if;
  insert into app.bank_questions (owner_id, content, search_text) values (app.current_person(), p_content, app.search_text_of(p_content))
    returning id into v_id;
  perform app.keep_question(v_id, p_content);
  return v_id;
end $$;

create function app.lock_question(p_id uuid) returns app.bank_questions
  language plpgsql security definer set search_path = ''
as $$
declare
  v_question app.bank_questions;
begin
  select * into v_question from app.bank_questions where id = p_id and owner_id = app.current_person() for update;
  if not found or not app.holds('tutor') then raise exception 'no such question' using errcode = 'DS404'; end if;
  return v_question;
end $$;

create function app.save_question(p_id uuid, p_version integer, p_content jsonb) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_question app.bank_questions := app.lock_question(p_id);
begin
  if v_question.saved_by = app.current_person() and v_question.saved_from = p_version and v_question.content = p_content then return; end if;
  if v_question.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  if v_question.archived then raise exception 'archived' using errcode = 'DS403'; end if;
  perform app.keep_question(p_id, p_content);
  update app.bank_questions set content = p_content, search_text = app.search_text_of(p_content), version = version + 1,
      updated_at = clock_timestamp(), saved_by = app.current_person(), saved_from = p_version
    where id = p_id;
end $$;

create function app.act_on_question(p_id uuid, p_action text, p_version integer, p_reason text, p_proved boolean, p_request_id text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_question app.bank_questions := app.lock_question(p_id);
  v_number integer := coalesce(v_question.latest, 0) + 1;
  v_latest jsonb;
begin
  if v_question.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  if p_action in ('finish', 'correct') then
    if v_question.archived then raise exception 'archived' using errcode = 'DS403'; end if;
    select content into v_latest from app.question_versions where question_id = p_id and number = v_question.latest;
    if v_question.content = v_latest or (p_action = 'correct' and v_latest is null) then
      raise exception 'nothing changed' using errcode = 'DS409';
    end if;
    perform app.refuse_fields(app.question_problems(v_question.content));
    if p_action = 'correct' then
      if app.without_answers(v_question.content) <> app.without_answers(v_latest) then
        raise exception 'more than the answers changed' using errcode = 'DS403';
      end if;
      if not p_proved then raise exception 'needs proof' using errcode = 'DS401'; end if;
    end if;
    insert into app.question_versions (question_id, number, content) values (p_id, v_number, v_question.content);
    insert into app.file_uses (file_id, kind, owner_id, number, is_answer)
      select file_id, kind, owner_id, v_number, is_answer from app.file_uses where owner_id = p_id and number = 0;
    update app.bank_questions set latest = v_number where id = p_id;
    if p_action = 'correct' then
      update app.question_versions set corrected_by = v_number
        where question_id = p_id and (number = v_question.latest or corrected_by = v_question.latest);
      insert into app.question_corrections (question_id, number, person_id, reason) values (p_id, v_number, app.current_person(), p_reason);
      perform app.record_publishing('question', p_id, null, 'correct', v_number, p_reason, p_request_id);
    end if;
  elsif p_action = 'archive' and not v_question.archived then
    update app.bank_questions set archived = true where id = p_id;
  elsif p_action = 'unarchive' and v_question.archived then
    update app.bank_questions set archived = false where id = p_id;
  else
    raise exception 'not possible now' using errcode = 'DS409';
  end if;
  update app.bank_questions set version = version + 1, updated_at = clock_timestamp() where id = p_id;
end $$;

-- A tutor's own.
create view app.managed_questions with (security_barrier) as
  select questions.id, questions.version, questions.content, questions.search_text, questions.latest, questions.archived, questions.updated_at,
    questions.content is distinct from latest.content as has_changes,
    questions.latest is not null and app.is_used_question(questions.id, questions.latest) as is_used
  from app.bank_questions questions
  left join app.question_versions latest on latest.question_id = questions.id and latest.number = questions.latest
  where (select app.holds('tutor')) and questions.owner_id = (select app.current_person());

-- ---- Tests ----

-- The marks of the questions that a draft or a version names. Those that do not exist count nothing.
create function app.marks_of_test(p_content jsonb) returns integer
  language sql stable security definer set search_path = ''
  begin atomic
    select coalesce(sum(app.marks_of(versions.content)), 0)::integer
    from jsonb_array_elements(p_content -> 'questions') named
    join app.question_versions versions on versions.question_id = (named.value ->> 'id')::uuid and versions.number = (named.value ->> 'number')::integer;
  end;

-- As before, and a test: it needs questions, and all of them finished, not archived, and this tutor's. One that the test
-- had already stays allowed, also after the course went to another tutor.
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
            and (questions.owner_id = app.current_person() and not questions.archived or exists (
              select from app.test_questions known where known.test_id = p_item and known.question_id = versions.question_id
            ))
        )
    ) problems;
  end;

-- The questions of one finished test with their answers, for its tutor and for whoever approves the course. An answer key
-- that was corrected is shown as students meet it.
create function app.review_questions(p_test uuid, p_number integer) returns table (id uuid, number integer, content jsonb, place integer)
  language sql stable security definer set search_path = ''
  begin atomic
    select named.question_id, named.question_number, answers.content, named.position
    from app.test_questions named
    join app.course_items items on items.id = named.test_id
    join app.question_versions versions on versions.question_id = named.question_id and versions.number = named.question_number
    join app.question_versions answers on answers.question_id = named.question_id and answers.number = coalesce(versions.corrected_by, versions.number)
    where named.test_id = p_test and named.test_number = p_number and (app.teaches(items.course_id) or app.reviews_material(p_test, p_number));
  end;

-- As before, and also the pictures of a question for its tutor, and for whoever approves a course with a test that names it.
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
    ) reasons;
  end;

grant execute on function app.create_question, app.save_question, app.act_on_question, app.marks_of_test, app.review_questions,
  app.marks_of, app.excerpt_of, app.pieces_of, app.has_words, app.is_used_question to dse_request;
grant select on app.managed_questions to dse_request;
