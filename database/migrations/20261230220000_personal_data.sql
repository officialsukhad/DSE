-- Requests of people about their own data: a copy, a correction, or deleting the account. And the yearly list of what may
-- have lost its purpose. Staff decide each time, and nothing here happens by itself (decision 15).

create table app.data_requests (
  id uuid primary key default gen_random_uuid(),
  number text not null unique default app.new_number('DR'),
  version integer not null default 1 check (version > 0),
  person_id uuid not null references identity.users on delete restrict,
  kind text not null check (kind in ('copy', 'correction', 'deletion')),
  state text not null default 'open' check (state in ('open', 'inWork', 'done', 'refused', 'withdrawn')),
  message text not null,
  created_at timestamptz(3) not null default clock_timestamp(),
  assignee_id uuid references identity.users on delete set null,
  answer text check (answer <> ''),
  ended_at timestamptz(3),
  -- The copy is a file in private storage under the identifier of the request, for 7 days.
  copy_asked_at timestamptz(3),
  copy_tried_at timestamptz(3),
  copy_ready_at timestamptz(3),
  copy_ends_at timestamptz(3),
  copy_removed_at timestamptz(3),
  check ((state in ('done', 'refused', 'withdrawn')) = (ended_at is not null)),
  check (state <> 'refused' or answer is not null),
  check ((copy_ready_at is null) = (copy_ends_at is null))
);
create unique index on app.data_requests (person_id, kind) where state in ('open', 'inWork');
create index on app.data_requests (person_id, created_at desc, id desc);
create index on app.data_requests (created_at desc, id desc);
create index on app.data_requests (copy_asked_at) where copy_asked_at is not null and copy_ready_at is null;
create index on app.data_requests (copy_ends_at) where copy_ends_at is not null and copy_removed_at is null;
alter table app.data_requests enable row level security;

create function app.open_data_request(p_kind text, p_message text, p_proved boolean) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  if app.current_person() is null then raise exception 'nobody' using errcode = 'DS403'; end if;
  if not p_proved then raise exception 'needs proof' using errcode = 'DS401'; end if;
  insert into app.data_requests (person_id, kind, message) values (app.current_person(), p_kind, p_message) returning id into v_id;
  return v_id;
exception when unique_violation then
  raise exception 'one is open' using errcode = 'DS409';
end $$;

create view app.my_data_requests with (security_barrier) as
  select id, number, kind, state, message, created_at, (app.day_in_hong_kong(created_at) + 40)::text as answer_by, answer,
    case when copy_ends_at > clock_timestamp() then copy_ready_at end as copy_ready_at, case when copy_ends_at > clock_timestamp() then copy_ends_at end as copy_ends_at,
    state in ('open', 'inWork') as can_withdraw
  from app.data_requests where person_id = (select app.current_person());

create function app.withdraw_data_request(p_id uuid) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_known app.data_requests;
begin
  select * into v_known from app.data_requests where id = p_id and person_id = app.current_person() for update;
  if not found then raise exception 'no such request' using errcode = 'DS404'; end if;
  if v_known.state = 'withdrawn' then return; end if;
  if v_known.state not in ('open', 'inWork') then raise exception 'too late' using errcode = 'DS403'; end if;
  update app.data_requests set state = 'withdrawn', ended_at = clock_timestamp(), copy_asked_at = null, version = version + 1 where id = p_id;
end $$;

-- ---- What belongs to one person ----

-- Until when the law wants the records of money: 7 years after the last of them.
create function app.money_kept_until(p_person uuid) returns date
  language sql stable security definer set search_path = ''
  begin atomic
    select (app.day_in_hong_kong(max(at)) + interval '7 years')::date from (
      select max(created_at) from app.orders where person_id = p_person
      union all select max(entries.recorded_at) from app.ledger_entries entries join app.orders on orders.id = entries.order_id where orders.person_id = p_person
    ) moments (at);
  end;

create function app.data_groups(p_person uuid) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    select jsonb_agg(jsonb_build_object('group', name, 'records', records, 'outcome', outcome, 'keptUntil', kept_until) order by place) from (values
      (1, 'account', (select count(*) from app.profiles where person_id = p_person) + (select count(*) from app.phones where person_id = p_person) + (select count(*) from app.consents where person_id = p_person)
        + (select count(*) from app.preferences where person_id = p_person) + (select count(*) from app.notice_preferences where person_id = p_person) + (select count(*) from identity.sessions where user_id = p_person)
        + (select count(*) from app.notifications where person_id = p_person) + (select count(*) from app.saved_courses where person_id = p_person) + (select count(*) from app.cart_items where person_id = p_person)
        + (select count(*) from app.learner_notes where person_id = p_person), 'delete', null::date),
      (2, 'parentContact', (select count(*) from app.parent_contacts where person_id = p_person), 'delete', null),
      (3, 'learning', (select count(*) from app.lesson_progress where person_id = p_person) + (select count(*) from app.attempts where person_id = p_person) + (select count(*) from app.mistakes where person_id = p_person)
        + (select count(*) from app.flashcards where person_id = p_person) + (select count(*) from app.playbacks where person_id = p_person) + (select count(*) from app.document_reading where person_id = p_person)
        + (select count(*) from app.study_plans where person_id = p_person) + (select count(*) from app.revision_tasks where person_id = p_person) + (select count(*) from app.study_sessions where person_id = p_person)
        + (select count(*) from app.jupas_plans where person_id = p_person) + (select count(*) from app.certificates where person_id = p_person) + (select count(*) from app.performance_periods where person_id = p_person), 'delete', null),
      (4, 'writtenWork', (select count(*) from app.works where person_id = p_person), 'delete', null),
      (5, 'notes', (select count(*) from app.notes where person_id = p_person) + (select count(*) from app.note_folders where person_id = p_person), 'delete', null),
      -- The words go, and the place of a post stays, so that the answers below still make sense.
      (6, 'community', (select count(*) from app.posts where author_id = p_person) + (select count(*) from app.community_profiles where person_id = p_person), 'anonymise', null),
      (7, 'tickets', (select count(*) from app.tickets where person_id = p_person) + (select count(*) from app.feedback where person_id = p_person), 'delete', null),
      (8, 'aiChats', (select count(*) from app.ai_conversations where person_id = p_person) + (select count(*) from app.ai_drafts where person_id = p_person), 'delete', null),
      (9, 'orders', (select count(*) from app.orders where person_id = p_person), 'keep', app.money_kept_until(p_person)),
      (10, 'audit', (select count(*) from app.audit_events where p_person in (actor_id, subject_id)), 'keep', null)
    ) groups (place, name, records, outcome, kept_until);
  end;

-- Something is open, was paid for and still runs, or belongs to staff.
create function app.blocks_deletion(p_person uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select exists (select from app.workspace_access where person_id = p_person and workspace <> 'student')
      or exists (select from app.courses where owner_id = p_person)
      or exists (select from app.orders where person_id = p_person and state in ('awaitingPayment', 'underReview'))
      or exists (select from app.refunds join app.orders on orders.id = refunds.order_id where orders.person_id = p_person and refunds.ended_at is null)
      or exists (select from app.payments join app.orders on orders.id = payments.order_id where orders.person_id = p_person and payments.review_reason is not null and payments.review_ended_at is null)
      or exists (select from app.disputes join app.payments on payments.id = disputes.payment_id join app.orders on orders.id = payments.order_id where orders.person_id = p_person and disputes.outcome is null)
      -- Whoever gives it up says so, and staff end the access first. That is a change of access with a reason.
      or exists (select from app.course_access where person_id = p_person and source <> 'staff' and withdrawn_at is null and ends_at > clock_timestamp());
  end;

-- The next run of the jobs removes the bytes of their files, and then the rows.
create function app.erase_works(p_works uuid[]) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_files uuid[] := array(select distinct file_id from app.file_uses where owner_id = any (p_works) and kind = 'work');
begin
  delete from app.file_uses where owner_id = any (p_works) and kind = 'work';
  delete from app.works where id = any (p_works);
  update app.files set unused_since = '-infinity' where id = any (v_files) and unused_since is not null;
end $$;

create or replace trigger fixed after update on app.certificates for each row execute function app.keep_unchanged('version', 'revoked_at', 'revoked_reason');

-- Everything that no law and no other person needs. The row of the account stays, empty, because orders point to it.
create function app.erase_person(p_person uuid) returns void
  language plpgsql security definer set search_path = ''
as $$
begin
  delete from app.notifications where person_id = p_person;
  update app.outbox set done_at = clock_timestamp(), was_unwanted = true, held = false, problem = null
    where done_at is null and payment_id in (select payments.id from app.payments join app.orders on orders.id = payments.order_id where orders.person_id = p_person);

  delete from app.study_sessions where person_id = p_person;
  delete from app.revision_tasks where person_id = p_person;
  delete from app.plan_proposals where person_id = p_person;
  delete from app.plan_refusals where person_id = p_person;
  delete from app.study_plans where person_id = p_person;
  delete from app.jupas_plans where person_id = p_person;
  delete from app.mistakes where person_id = p_person;
  delete from app.flashcards where person_id = p_person;
  delete from app.notes where person_id = p_person;
  delete from app.note_folders where person_id = p_person;
  delete from app.attempts where person_id = p_person;
  delete from app.performance_periods where person_id = p_person;
  delete from app.lesson_progress where person_id = p_person;
  delete from app.playbacks where person_id = p_person;
  delete from app.video_watching where person_id = p_person;
  delete from app.watched_days where person_id = p_person;
  delete from app.document_reading where person_id = p_person;
  delete from app.certificates where person_id = p_person;
  perform app.erase_works(array(select id from app.works where person_id = p_person));

  -- The title of a thread is words of whoever began it.
  update app.threads set title = '(deleted)', tags = '{}' where id in (select thread_id from app.posts where author_id = p_person and is_first);
  update app.threads set answer_id = null where answer_id in (select id from app.posts where author_id = p_person);
  update app.moderation_cases set state = 'closed', version = version + 1 where kind = 'held' and state = 'open' and post_id in (select id from app.posts where author_id = p_person);
  delete from app.post_revisions where post_id in (select id from app.posts where author_id = p_person);
  update app.posts set body = null, state = 'deleted', is_hidden_by_reports = false, deleted_at = coalesce(deleted_at, clock_timestamp()) where author_id = p_person;
  update app.moderation_cases set appeal = '–' where appeal is not null and post_id in (select id from app.posts where author_id = p_person);
  update app.post_reports set note = null where person_id = p_person;
  delete from app.post_helpful where person_id = p_person;
  delete from app.thread_marks where person_id = p_person;
  delete from app.board_members where person_id = p_person;
  delete from app.blocks where p_person in (person_id, blocked_id);
  delete from app.community_profiles where person_id = p_person;

  delete from app.tickets where person_id = p_person;
  delete from app.feedback where person_id = p_person;
  delete from app.ai_conversations where person_id = p_person;
  delete from app.ai_drafts where person_id = p_person;

  -- Nothing is charged any more, and their codes are worth nothing.
  update app.subscriptions set ended_at = clock_timestamp(), charge_at = null, version = version + 1 where person_id = p_person and ended_at is null;
  update app.coupons set is_paused = true, version = version + 1 where p_person in (referrer_id, holder_id) and not is_paused;
  delete from app.cart_coupons where person_id = p_person;
  delete from app.cart_items where person_id = p_person;
  delete from app.saved_courses where person_id = p_person;
  delete from app.hidden_banners where person_id = p_person;
  update app.banner_showings set person_id = null where person_id = p_person;
  delete from app.learner_notes where person_id = p_person;
  delete from app.learner_states where person_id = p_person;
  -- Also those of staff that name this person.
  delete from app.access_previews where actor_id = p_person or p_person = any (learners) or change ->> 'toLearnerId' = p_person::text;
  delete from app.publishing_requests where person_id = p_person;
  delete from app.parent_contacts where person_id = p_person;
  delete from app.phones where person_id = p_person;
  delete from app.consents where person_id = p_person;
  delete from app.preferences where person_id = p_person;
  delete from app.notice_preferences where person_id = p_person;
  delete from app.profiles where person_id = p_person;
  delete from app.workspace_access where person_id = p_person;
  -- What staff gave for nothing.
  update app.course_access set withdrawn_at = clock_timestamp(), ended_by = 'staff', version = version + 1 where person_id = p_person and withdrawn_at is null and ends_at > clock_timestamp();
  -- Files that they sent and never used.
  update app.files set unused_since = '-infinity' where sender_id = p_person and unused_since is not null;

  delete from identity.sessions where user_id = p_person;
  delete from identity.credentials where user_id = p_person;
  delete from identity.second_steps where user_id = p_person;
  delete from identity.codes where user_id = p_person;
  update identity.users set email = 'deleted-' || p_person || '@account.invalid', email_verified = false, name = '', image = null, updated_at = clock_timestamp() where id = p_person;
  -- What else they asked for has nobody to answer. A copy that is being made now counts as one that has ended, so its bytes go.
  update app.data_requests set state = 'withdrawn', ended_at = clock_timestamp(), version = version + 1,
      copy_ready_at = case when copy_asked_at is not null then clock_timestamp() end, copy_ends_at = case when copy_asked_at is not null then clock_timestamp() end
    where person_id = p_person and kind <> 'deletion' and state in ('open', 'inWork');
  -- What they wrote in their requests, and the copies. That there were requests stays.
  update app.data_requests set message = '', copy_ends_at = case when copy_ends_at > clock_timestamp() then clock_timestamp() else copy_ends_at end where person_id = p_person;
end $$;

-- ---- Work on the requests ----

create function app.requires_data_role() returns void
  language plpgsql stable security definer set search_path = ''
as $$
begin
  if not app.holds('admin') then raise exception 'not allowed' using errcode = 'DS403'; end if;
end $$;

create function app.data_request_actions(p_request app.data_requests) returns text[]
  language sql stable security definer set search_path = ''
  begin atomic
    select case p_request.state when 'open' then array['take'] when 'inWork' then case p_request.kind
        when 'copy' then case when p_request.copy_asked_at is null then array['makeCopy', 'refuse'] else '{}'::text[] end
        when 'correction' then array['finish', 'refuse']
        else case when app.blocks_deletion(p_request.person_id) then array['refuse'] else array['delete', 'refuse'] end end
      else '{}'::text[] end;
  end;

create function app.show_data_requests(p_id uuid) returns table (
  id uuid, number text, version integer, person_id uuid, person_name text, person_email text, kind text, state text, message text, created_at timestamptz, answer_by text, assignee text, answer text,
  copy_ready_at timestamptz, copy_ends_at timestamptz, groups jsonb, actions text[]
)
  language sql stable security definer set search_path = ''
  begin atomic
    select known.id, known.number, known.version, known.person_id, app.shown_name(known.person_id), case when users.email not like 'deleted-%@account.invalid' then users.email end, known.kind, known.state, known.message, known.created_at,
      (app.day_in_hong_kong(known.created_at) + 40)::text, app.shown_name(known.assignee_id), known.answer,
      case when known.copy_ends_at > clock_timestamp() then known.copy_ready_at end, case when known.copy_ends_at > clock_timestamp() then known.copy_ends_at end,
      case when known.kind = 'deletion' and p_id is not null then app.data_groups(known.person_id) else '[]' end, app.data_request_actions(known)
    from app.data_requests known join identity.users on users.id = known.person_id where (p_id is null or known.id = p_id) and app.holds('admin');
  end;

create function app.tell_about_data(p_request app.data_requests) returns void
  language sql security definer set search_path = ''
  begin atomic
    insert into app.notifications (person_id, kind, cause_id, detail) values (p_request.person_id, 'dataRequestAnswered', p_request.id, jsonb_build_object('requestId', p_request.id)) on conflict do nothing;
  end;

-- For `delete`, the address and the language of the person, so that our server can tell them once it is done.
create function app.act_on_data_request(p_id uuid, p_action text, p_version integer, p_answer text, p_confirm text, p_proved boolean, p_request text) returns jsonb
  language plpgsql security definer set search_path = ''
as $$
declare
  v_known app.data_requests;
  v_told jsonb;
begin
  perform app.requires_data_role();
  select * into v_known from app.data_requests where id = p_id for update;
  if not found then raise exception 'no such request' using errcode = 'DS404'; end if;
  if v_known.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  if p_action = 'delete' then
    if not p_proved then raise exception 'needs proof' using errcode = 'DS401'; end if;
    -- An order that begins now waits, and then finds nobody.
    perform from identity.users where id = v_known.person_id for update;
  end if;
  if not p_action = any (app.data_request_actions(v_known)) then raise exception 'not now' using errcode = 'DS403'; end if;
  if p_action = 'refuse' and p_answer is null then perform app.refuse_fields(jsonb_build_array(app.field('answer', 'REQUIRED'))); end if;
  if p_action = 'delete' and p_confirm is distinct from v_known.number then perform app.refuse_fields(jsonb_build_array(app.field('confirm', 'INVALID_FORMAT'))); end if;

  if p_action = 'delete' then
    select jsonb_build_object('to', email, 'language', language) into v_told from identity.users where id = v_known.person_id;
    perform app.erase_person(v_known.person_id);
  end if;
  update app.data_requests set version = version + 1, answer = coalesce(p_answer, answer), assignee_id = app.current_person(),
      state = case p_action when 'finish' then 'done' when 'delete' then 'done' when 'refuse' then 'refused' else 'inWork' end,
      ended_at = case when p_action in ('finish', 'delete', 'refuse') then clock_timestamp() end,
      copy_asked_at = case when p_action = 'makeCopy' then clock_timestamp() else copy_asked_at end
    where id = p_id returning * into v_known;
  if p_action in ('finish', 'refuse') then perform app.tell_about_data(v_known); end if;
  insert into app.audit_events (action, actor_id, subject_id, record_id, record_key, request_id)
    values ('personalData.' || case p_action when 'take' then 'requestTaken' when 'makeCopy' then 'copyAsked' when 'delete' then 'deleted' when 'finish' then 'requestFinished' else 'requestRefused' end,
      app.current_person(), v_known.person_id, p_id, v_known.number, p_request);
  return v_told;
end $$;

-- ---- The copy ----

-- A row for reading: names as in our formats, and without what is empty or only means something inside our server.
create function app.readable(p_row jsonb, variadic p_without text[] default '{}') returns jsonb
  language sql immutable
  begin atomic
    select coalesce(jsonb_object_agg(lower(left(names.name, 1)) || substr(names.name, 2), value), '{}')
    from (select replace(initcap(replace(key, '_', ' ')), ' ', '') as name, value from jsonb_each(p_row)
      where value not in ('null', '""', '[]', '{}') and not key = any (p_without || array['person_id', 'version', 'revision', 'sequence', 'is_kept', 'rank'])) names;
  end;

-- Everything about one person, and nothing about another. What others wrote to them is named by its time only.
create function app.personal_copy(p_person uuid) returns jsonb
  language sql stable security definer set search_path = '' set jit = off
  begin atomic
    select jsonb_build_object(
      'account', (select jsonb_build_object('id', id, 'email', email, 'language', language, 'createdAt', created_at) from identity.users where id = p_person)
        || coalesce((select app.readable(to_jsonb(profiles)) from app.profiles where person_id = p_person), '{}') || jsonb_build_object(
          'phone', (select number from app.phones where person_id = p_person),
          'workspaces', (select jsonb_agg(workspace) from app.workspace_access where person_id = p_person),
          'preferences', (select app.readable(to_jsonb(known)) from app.preferences known where person_id = p_person),
          'noticePreferences', (select app.readable(to_jsonb(known)) from app.notice_preferences known where person_id = p_person),
          'consents', (select jsonb_agg(app.readable(to_jsonb(known), 'id') order by id) from app.consents known where person_id = p_person),
          'devices', (select jsonb_agg(jsonb_build_object('signedInAt', created_at, 'lastUsedAt', last_used_at, 'browser', user_agent) order by created_at) from identity.sessions where user_id = p_person),
          'notifications', (select jsonb_agg(jsonb_build_object('at', created_at, 'kind', kind, 'readAt', read_at) order by created_at) from app.notifications where person_id = p_person),
          'notesByStaff', (select jsonb_agg(jsonb_build_object('at', at, 'text', text) order by at) from app.learner_notes where person_id = p_person),
          'savedCourses', (select jsonb_agg(jsonb_build_object('list', list, 'course', app.course_title(course_id), 'savedAt', saved_at) order by saved_at) from app.saved_courses where person_id = p_person),
          'cart', (select jsonb_agg(jsonb_build_object('course', app.course_title(course_id), 'addedAt', added_at) order by added_at) from app.cart_items where person_id = p_person)),
      'parentContact', (select app.readable(to_jsonb(known)) from app.parent_contacts known where person_id = p_person),
      'learning', jsonb_build_object(
        'courses', (select jsonb_agg(jsonb_build_object('course', app.course_title(course_id), 'from', starts_at, 'until', ends_at, 'endedAt', withdrawn_at, 'source', source) order by starts_at) from app.course_access where person_id = p_person),
        'lessons', (select jsonb_agg(app.readable(to_jsonb(known)) order by opened_at) from app.lesson_progress known where person_id = p_person),
        'videos', (select jsonb_agg(jsonb_build_object('videoId', video_id, 'day', day, 'seconds', seconds) order by day) from app.watched_days where person_id = p_person),
        'documents', (select jsonb_agg(app.readable(to_jsonb(known)) order by opened_at) from app.document_reading known where person_id = p_person),
        'tests', (select jsonb_agg(app.readable(to_jsonb(known)) || jsonb_build_object('answers', (select jsonb_agg(app.readable(to_jsonb(given), 'attempt_id') order by given.saved_at) from app.attempt_answers given where given.attempt_id = known.id)) order by known.started_at)
          from app.attempts known where person_id = p_person),
        'mistakes', (select jsonb_agg(app.readable(to_jsonb(known)) order by created_at) from app.mistakes known where person_id = p_person),
        'flashcards', (select jsonb_agg(app.readable(to_jsonb(known)) order by created_at) from app.flashcards known where person_id = p_person),
        'studyPlan', (select app.readable(to_jsonb(known)) from app.study_plans known where person_id = p_person),
        'planned', (select jsonb_agg(app.readable(to_jsonb(known), 'thing') order by due_on) from app.revision_tasks known where person_id = p_person),
        'studyTimes', (select jsonb_agg(app.readable(to_jsonb(known), 'counted') order by ended_at) from app.study_sessions known where person_id = p_person),
        'periods', (select jsonb_agg(app.readable(to_jsonb(known)) order by key) from app.performance_periods known where person_id = p_person),
        'jupas', (select app.readable(to_jsonb(known)) from app.jupas_plans known where person_id = p_person),
        'certificates', (select jsonb_agg(jsonb_build_object('course', title, 'name', holder_name, 'completedOn', completed_on, 'issuedAt', issued_at, 'code', code, 'revokedAt', revoked_at) order by issued_at) from app.certificates where person_id = p_person)),
      'writtenWork', (select jsonb_agg(app.readable(to_jsonb(known), 'file_ids') || jsonb_build_object(
          'task', (select content -> 'title' from app.course_items where id = known.task_id),
          'submitted', (select jsonb_agg(app.readable(to_jsonb(sent), 'work_id', 'file_ids') order by sent.number) from app.work_versions sent where sent.work_id = known.id),
          'files', (select jsonb_agg(distinct jsonb_build_object('name', files.name, 'type', files.type, 'bytes', files.bytes)) from app.file_uses uses join app.files on files.id = uses.file_id where uses.owner_id = known.id and uses.kind = 'work' and files.sender_id = p_person)
        ) order by known.changed_at) from app.works known where person_id = p_person),
      'notes', jsonb_build_object(
        'folders', (select jsonb_agg(name order by name) from app.note_folders where person_id = p_person),
        'notes', (select jsonb_agg(app.readable(to_jsonb(known)) order by created_at) from app.notes known where person_id = p_person)),
      'community', jsonb_build_object(
        'profile', (select app.readable(to_jsonb(known), 'pseudonym_key') from app.community_profiles known where person_id = p_person),
        'posts', (select jsonb_agg(jsonb_build_object('at', posts.created_at, 'state', posts.state, 'text', posts.body, 'title', case when posts.is_first then threads.title end,
            'earlier', (select jsonb_agg(jsonb_build_object('at', at, 'text', body, 'title', title) order by revision) from app.post_revisions where post_id = posts.id)) order by posts.created_at)
          from app.posts join app.threads on threads.id = posts.thread_id where posts.author_id = p_person),
        'reports', (select jsonb_agg(jsonb_build_object('at', reported_at, 'reason', reason, 'note', note) order by reported_at) from app.post_reports where person_id = p_person),
        'decisions', (select jsonb_agg(jsonb_build_object('at', at, 'kind', kind, 'reason', reason, 'until', until, 'appeal', appeal) order by at) from app.decisions where person_id = p_person)),
      'tickets', (select jsonb_agg(jsonb_build_object('number', known.number, 'topic', known.topic, 'subject', known.subject, 'state', known.state, 'createdAt', known.created_at,
          'stars', (select stars from app.ticket_cases where ticket_id = known.id), 'comment', (select comment from app.ticket_cases where ticket_id = known.id),
          'messages', (select jsonb_agg(jsonb_build_object('at', sent_at, 'from', sender) || case when person_id = p_person then jsonb_build_object('text', body) else '{}' end order by position) from app.ticket_messages where ticket_id = known.id)) order by known.created_at)
        from app.tickets known where person_id = p_person),
      'feedback', (select jsonb_agg(jsonb_build_object('at', at, 'kind', kind, 'about', about, 'message', message, 'stars', stars, 'state', state) order by at) from app.feedback where person_id = p_person),
      'aiChats', (select jsonb_agg(jsonb_build_object('title', known.title, 'createdAt', known.created_at,
          'messages', (select jsonb_agg(jsonb_build_object('at', at, 'from', case when question_id is null then 'you' else 'ai' end, 'text', text, 'rating', rating) order by position) from app.ai_messages where conversation_id = known.id)) order by known.created_at)
        from app.ai_conversations known where person_id = p_person),
      'orders', (select jsonb_agg(jsonb_build_object('number', known.number, 'state', known.state, 'createdAt', known.created_at, 'paidAt', known.paid_at, 'firstName', known.first_name, 'lastName', known.last_name, 'email', known.email, 'currency', known.currency,
          'subtotalCents', known.subtotal_cents, 'discountCents', known.discount_cents, 'totalCents', known.total_cents, 'couponCode', known.coupon_code,
          'courses', (select jsonb_agg(jsonb_build_object('title', jsonb_build_object('en', title_en, 'zh-HK', title_zh), 'priceCents', price_cents, 'discountCents', discount_cents) order by position) from app.order_lines where order_id = known.id),
          'payments', (select jsonb_agg(jsonb_build_object('at', paid_at, 'method', method, 'amountCents', received_cents) order by created_at) from app.payments where order_id = known.id and paid_at is not null),
          'refunds', (select jsonb_agg(jsonb_build_object('askedAt', requested_at, 'state', state, 'reason', reason, 'details', details, 'amountCents', amount_cents, 'message', message) order by requested_at) from app.refunds where order_id = known.id),
          'receipts', (select jsonb_agg(jsonb_build_object('number', number, 'kind', kind, 'issuedAt', issued_at) order by issued_at) from app.receipts where order_id = known.id)) order by known.created_at)
        from app.orders known where person_id = p_person),
      'dataRequests', (select jsonb_agg(jsonb_build_object('number', number, 'kind', kind, 'state', state, 'message', message, 'createdAt', created_at, 'answer', answer) order by created_at) from app.data_requests where person_id = p_person),
      -- What was recorded about the account: by them, or by someone whom it does not name.
      'records', (select jsonb_agg(jsonb_build_object('at', recorded_at, 'action', action, 'byYou', actor_id is not distinct from p_person) order by id) from app.audit_events where p_person in (actor_id, subject_id))
    );
  end;

-- For the jobs. One copy at a time, as text, and again after ten minutes if nobody said that it was saved.
create function app.take_copy() returns table (id uuid, content text)
  language plpgsql security definer set search_path = ''
as $$
declare
  v_known app.data_requests;
begin
  select * into v_known from app.data_requests requests
    where requests.copy_asked_at is not null and requests.copy_ready_at is null and requests.state = 'inWork' and (requests.copy_tried_at is null or requests.copy_tried_at < clock_timestamp() - interval '10 minutes')
    order by requests.copy_asked_at limit 1 for update skip locked;
  if not found then return; end if;
  update app.data_requests requests set copy_tried_at = clock_timestamp() where requests.id = v_known.id;
  return query select v_known.id, jsonb_pretty(jsonb_build_object('madeAt', clock_timestamp()) || app.personal_copy(v_known.person_id));
end $$;

-- False if it was withdrawn or the account was deleted in between. Its bytes are then removed again.
create function app.copy_is_ready(p_id uuid) returns boolean
  language plpgsql security definer set search_path = ''
as $$
declare
  v_known app.data_requests;
begin
  -- The account first, as in a deletion, so that neither waits for the other.
  perform from identity.users where id = (select person_id from app.data_requests where id = p_id) for key share;
  update app.data_requests set copy_ready_at = clock_timestamp(), copy_ends_at = clock_timestamp() + interval '7 days', state = 'done', ended_at = clock_timestamp(), version = version + 1
    where id = p_id and state = 'inWork' and copy_asked_at is not null and copy_ready_at is null returning * into v_known;
  if not found then return false; end if;
  perform app.tell_about_data(v_known);
  return true;
end $$;

create function app.ended_copies() returns table (id uuid)
  language sql stable security definer set search_path = ''
  begin atomic
    select requests.id from app.data_requests requests where requests.copy_ends_at <= clock_timestamp() and requests.copy_removed_at is null order by requests.copy_ends_at limit 50;
  end;
create function app.copy_was_removed(p_id uuid) returns void
  language sql security definer set search_path = ''
  begin atomic
    update app.data_requests set copy_removed_at = clock_timestamp() where id = p_id and copy_ends_at <= clock_timestamp();
  end;

-- The number of one's own request whose copy can be opened now. It is recorded.
create function app.open_copy(p_id uuid, p_proved boolean, p_request text) returns text
  language plpgsql security definer set search_path = ''
as $$
declare
  v_known app.data_requests;
begin
  select * into v_known from app.data_requests where id = p_id and person_id = app.current_person() and copy_ends_at > clock_timestamp();
  if not found then raise exception 'no such copy' using errcode = 'DS404'; end if;
  if not p_proved then raise exception 'needs proof' using errcode = 'DS401'; end if;
  insert into app.audit_events (action, actor_id, subject_id, record_id, record_key, request_id) values ('personalData.copyOpened', app.current_person(), app.current_person(), p_id, v_known.number, p_request);
  return v_known.number;
end $$;

-- As before, and copies that wait or have ended.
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
    select app.start_of_day(app.today_in_hong_kong() + 1) where exists (select from app.game_questions where state in ('approved', 'reserve'))
    union all
    select send_at from app.announcements where state = 'scheduled'
    union all
    select case when copy_tried_at is null then copy_asked_at else copy_tried_at + interval '10 minutes' end from app.data_requests where copy_asked_at is not null and copy_ready_at is null and state = 'inWork'
    union all
    select copy_ends_at from app.data_requests where copy_ends_at is not null and copy_removed_at is null
    union all
    -- What belonged to someone who is gone.
    select clock_timestamp() where exists (select from app.files where unused_since = '-infinity' and removing_at is null);
  end;

-- ---- The yearly list ----

create table app.kept_records (
  kind text not null,
  record_id uuid not null,
  kept_until timestamptz(3) not null,
  reason text not null check (reason <> ''),
  kept_by uuid references identity.users on delete set null,
  primary key (kind, record_id)
);
alter table app.kept_records enable row level security;

-- The last thing that this person did, or the end of their last access.
create function app.last_use(p_person uuid) returns timestamptz
  language sql stable security definer set search_path = ''
  begin atomic
    select greatest(
      (select created_at from identity.users where id = p_person), (select max(last_used_at) from identity.sessions where user_id = p_person),
      (select max(least(ends_at, withdrawn_at)) from app.course_access where person_id = p_person), (select max(created_at) from app.orders where person_id = p_person),
      (select max(started_at) from app.attempts where person_id = p_person), (select max(last_at) from app.lesson_progress where person_id = p_person), (select max(changed_at) from app.works where person_id = p_person),
      (select max(updated_at) from app.tickets where person_id = p_person), (select max(created_at) from app.posts where author_id = p_person), (select max(created_at) from app.data_requests where person_id = p_person));
  end;

create function app.retention_items(p_kind text, p_id uuid) returns table (id uuid, kind text, label text, last_used_at timestamptz, records integer)
  language sql stable security definer set search_path = '' set jit = off
  begin atomic
    with old as (select clock_timestamp() - interval '1 year' as moment), found as (
      select users.id, 'account' as kind, users.email as label, uses.at, 1 as records from identity.users cross join old cross join lateral (select app.last_use(users.id) as at) uses
        where users.created_at < old.moment and uses.at < old.moment and exists (select from app.profiles where person_id = users.id) and not exists (select from app.workspace_access where person_id = users.id and workspace <> 'student')
      union all select invitations.id, 'endedInvitation', invitations.email, least(invitations.ended_at, invitations.expires_at), 1 from app.staff_invitations invitations, old where least(invitations.ended_at, invitations.expires_at) < old.moment
      union all select tickets.id, 'closedTicket', tickets.number, tickets.updated_at, (select count(*)::integer from app.ticket_messages where ticket_id = tickets.id) from app.tickets, old where tickets.state = 'closed' and tickets.updated_at < old.moment
      union all select works.id, 'writtenWork', (select content -> 'title' ->> 'en' from app.course_items where id = works.task_id), works.changed_at, 1 + (select count(*)::integer from app.work_versions where work_id = works.id)
        from app.works join app.course_items items on items.id = works.task_id, old where works.changed_at < old.moment
          and not exists (select from app.course_access access where access.person_id = works.person_id and access.course_id = items.course_id and access.withdrawn_at is null and access.ends_at > clock_timestamp())
      union all select conversations.id, 'oldChat', coalesce(conversations.title ->> 'en', '–'), conversations.updated_at, greatest(1, (select count(*)::integer from app.ai_messages where conversation_id = conversations.id))
        from app.ai_conversations conversations, old where conversations.updated_at < old.moment
    )
    select found.id, found.kind, found.label, found.at, greatest(found.records, 1) from found
    where app.holds('admin') and (p_kind is null or found.kind = p_kind) and (p_id is null or found.id = p_id)
      and not exists (select from app.kept_records kept where kept.kind = found.kind and kept.record_id = found.id and kept.kept_until > clock_timestamp());
  end;

-- `p_id` is unique over all kinds. For an account, the address and the language of the person as above.
create function app.decide_retention(p_id uuid, p_decision text, p_reason text, p_proved boolean, p_request text) returns jsonb
  language plpgsql security definer set search_path = ''
as $$
declare
  v_kind text;
  v_told jsonb;
begin
  perform app.requires_data_role();
  if not p_proved then raise exception 'needs proof' using errcode = 'DS401'; end if;
  -- Of two at once, the second finds nothing. Then it is looked at again as it is now.
  perform pg_advisory_xact_lock(hashtextextended('retention:' || p_id, 0));
  perform from identity.users where id = p_id for update;
  select kind into v_kind from app.retention_items(null, p_id);
  if not found then raise exception 'not on the list' using errcode = 'DS404'; end if;
  if p_decision = 'keep' then
    insert into app.kept_records (kind, record_id, kept_until, reason, kept_by) values (v_kind, p_id, clock_timestamp() + interval '1 year', p_reason, app.current_person())
      on conflict (kind, record_id) do update set kept_until = excluded.kept_until, reason = excluded.reason, kept_by = excluded.kept_by;
  else
    case v_kind
      when 'account' then
        if app.blocks_deletion(p_id) then raise exception 'something is open' using errcode = 'DS403'; end if;
        select jsonb_build_object('to', email, 'language', language) into v_told from identity.users where id = p_id;
        update app.data_requests set state = 'withdrawn', ended_at = clock_timestamp(), version = version + 1 where person_id = p_id and state in ('open', 'inWork');
        perform app.erase_person(p_id);
      when 'endedInvitation' then delete from app.staff_invitations where id = p_id;
      when 'closedTicket' then delete from app.tickets where id = p_id;
      when 'writtenWork' then perform app.erase_works(array[p_id]);
      else delete from app.ai_conversations where id = p_id;
    end case;
  end if;
  insert into app.audit_events (action, actor_id, subject_id, record_id, record_key, reason, request_id)
    values (case p_decision when 'keep' then 'personalData.kept' else 'personalData.deleted' end, app.current_person(), case when v_kind = 'account' then p_id end, p_id, v_kind, p_reason, p_request);
  return v_told;
end $$;

grant select on app.my_data_requests to dse_request;
grant execute on function app.open_data_request, app.withdraw_data_request, app.show_data_requests, app.act_on_data_request, app.open_copy, app.retention_items, app.decide_retention to dse_request;
grant execute on function app.take_copy, app.copy_is_ready, app.ended_copies, app.copy_was_removed to dse_jobs;
