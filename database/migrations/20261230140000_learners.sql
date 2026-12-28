-- What staff see of a student, and changes of access that no order made. Money is never touched here.

-- Values before and after, only those that are safe to show: `[{"field", "before", "after"}]`.
alter table app.audit_events add column changes jsonb;

-- ---- Access that no order gave, or that was changed ----

-- `ended_by` says why it ended before its time. Without it, a refund did.
alter table app.course_access
  alter column line_id drop not null,
  drop constraint course_access_line_id_course_id_key,
  add column version integer not null default 1 check (version > 0),
  add column source text not null default 'order' check (source in ('order', 'staff', 'transfer')),
  add column from_id uuid references app.course_access,
  add column ended_by text check (ended_by in ('refund', 'dispute', 'staff', 'transfer')),
  add constraint course_access_origin_check check (
    case source when 'order' then line_id is not null and from_id is null when 'staff' then line_id is null and from_id is null else from_id is not null end
  ),
  add constraint course_access_end_check check (withdrawn_at is not null or ended_by is null);
create unique index on app.course_access (line_id, course_id) where source = 'order';
create index on app.course_access (line_id, course_id);
create index on app.course_access (created_at desc, id desc);
drop trigger fixed on app.course_access;
create trigger fixed after update or delete on app.course_access for each row execute function app.keep_unchanged('withdrawn_at', 'ended_by', 'ends_at', 'version');

-- As before. A new end is one step of its own, so that nothing changes it by accident.
create or replace function app.check_access_step() returns trigger
  language plpgsql set search_path = ''
as $$
begin
  if old.withdrawn_at is not null then raise exception 'this access has ended' using errcode = '23514'; end if;
  if new.ends_at <> old.ends_at and (new.ends_at < old.ends_at or new.version <> old.version + 1) then raise exception 'not an extension' using errcode = '23514'; end if;
  return new;
end $$;

-- As before. Access that staff gave belongs to no order, and access that was moved is not its buyer's any more.
create or replace function app.check_order_at_end() returns trigger
  language plpgsql security definer set search_path = ''
as $$
declare
  v_row jsonb := to_jsonb(new);
begin
  if tg_table_name = 'course_access' and v_row ->> 'source' <> 'order' then return null; end if;
  perform app.check_order(case tg_table_name
    when 'orders' then (v_row ->> 'id')::uuid
    when 'order_courses' then (select order_id from app.order_lines where id = (v_row ->> 'line_id')::uuid)
    when 'course_access' then (select order_id from app.order_lines where id = (v_row ->> 'line_id')::uuid)
    else (v_row ->> 'order_id')::uuid
  end);
  return null;
end $$;
create or replace function app.check_order(p_order uuid) returns void
  language plpgsql stable security definer set search_path = ''
as $$
declare
  v_order app.orders;
  v_problem text;
begin
  select * into v_order from app.orders where id = p_order;
  v_problem := case
    when not exists (
      select from app.order_lines where order_id = p_order
      having (sum(price_cents), sum(discount_cents)) = (v_order.subtotal_cents, v_order.discount_cents)
    ) then 'its lines do not add up'
    when exists (
      select from app.order_lines lines where order_id = p_order
        and not exists (select from app.order_courses courses where courses.line_id = lines.id)
    ) then 'a line gives no course'
    when exists (
      select from app.payments where order_id = p_order and state = 'paid'
        and not exists (select from app.ledger_entries where payment_id = payments.id and kind = 'payment')
    ) then 'a payment is not in the ledger'
    when exists (select from app.payments where order_id = p_order and state = 'paid' and not buys_order and review_reason is null)
      then 'a payment neither buys the order nor waits for a decision'
    when (v_order.state = 'paid') <> exists (select from app.payments where order_id = p_order and buys_order)
      then 'it is paid without a payment, or the other way round'
    when v_order.state = 'underReview' and not exists (
      select from app.payments where order_id = p_order and review_reason is not null and review_ended_at is null
    ) then 'it has nothing to review'
    when exists (
      select from app.order_lines lines join app.order_courses courses on courses.line_id = lines.id
      left join app.course_access access on access.line_id = lines.id and access.course_id = courses.course_id and access.source = 'order'
      where lines.order_id = p_order and (v_order.state = 'paid') <> (access.id is not null)
    ) then 'its courses do not match its state'
    when exists (
      select from app.course_access access join app.order_lines lines on lines.id = access.line_id
      where lines.order_id = p_order and access.source = 'order' and access.person_id <> v_order.person_id
    ) then 'someone else has its access'
  end;
  if v_problem is not null then
    raise exception 'order %: %', p_order, v_problem using errcode = '23514';
  end if;
end $$;

-- Also ends it for whoever has it now, after it was moved.
create or replace function app.end_access(p_line uuid) returns void
  language sql security definer set search_path = ''
  begin atomic
    update app.course_access set withdrawn_at = clock_timestamp(), ended_by = 'refund', version = version + 1 where line_id = p_line and withdrawn_at is null;
  end;

-- As before, and with the names of today for a course that no order names.
create or replace view app.my_courses with (security_barrier) as
  select distinct on (access.course_id) access.course_id, access.starts_at, access.ends_at, state.name as state, state.rank,
    coalesce(courses.title_en, version.content -> 'title' ->> 'en') as title_en, coalesce(courses.title_zh, version.content -> 'title' ->> 'zh-HK') as title_zh,
    version.type, version.content ->> 'artwork' as artwork,
    (select slug from app.public_courses public where public.id = access.course_id) as slug,
    courses.batch_title_en, courses.batch_title_zh, courses.timetable_en, courses.timetable_zh, courses.starts_at as batch_starts_at
  from app.course_access access
  left join app.order_courses courses on courses.line_id = access.line_id and courses.course_id = access.course_id
  cross join lateral (select app.access_state(access.starts_at, access.ends_at, access.withdrawn_at) as name) current
  join (values ('active', 1), ('upcoming', 2), ('ended', 3)) state (name, rank) on state.name = current.name
  cross join lateral (
    select type, content from app.course_versions versions
    where versions.course_id = access.course_id and versions.state = 'published' and versions.public_from <= now()
    order by number desc limit 1
  ) version
  where access.person_id = (select app.current_person())
  order by access.course_id, state.rank, access.ends_at desc, access.id;

-- The newest names that were ever public, or of the draft.
create function app.course_title(p_course uuid) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    select content -> 'title' from app.course_versions where course_id = p_course order by number = app.seen_version(p_course) desc nulls last, number desc limit 1;
  end;

create or replace view app.managed_ticket_context with (security_barrier) as
  select tickets.id as ticket_id, profiles.first_name, profiles.last_name, profiles.name_order, users.email,
    (
      select jsonb_build_object(
        'number', orders.number, 'state', app.order_state(orders.state, orders.held_until), 'createdAt', orders.created_at,
        'titles', (
          select jsonb_agg(jsonb_build_object('en', title_en, 'zh-HK', title_zh) order by position)
          from app.order_lines lines where lines.order_id = orders.id
        ),
        'currency', orders.currency, 'totalCents', orders.total_cents,
        'refundedCents', (
          select coalesce(sum(parts.amount_cents), 0) from app.refund_lines parts join app.refunds on refunds.id = parts.refund_id
          where refunds.order_id = orders.id and refunds.state = 'refunded'
        )
      )
      from app.orders where orders.id = tickets.order_id
    ) as "order",
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'title', case when courses.line_id is null then app.course_title(access.course_id) else jsonb_build_object('en', courses.title_en, 'zh-HK', courses.title_zh) end,
        'state', app.access_state(access.starts_at, access.ends_at, access.withdrawn_at),
        'startsAt', access.starts_at, 'endsAt', access.ends_at
      ) order by access.starts_at desc, access.id)
      from app.course_access access
      left join app.order_courses courses on courses.line_id = access.line_id and courses.course_id = access.course_id
      where access.person_id = tickets.person_id
    ), '[]') as access
  from app.tickets
  join identity.users on users.id = tickets.person_id
  join app.profiles on profiles.person_id = tickets.person_id
  where app.has_taken(tickets.id);

-- ---- Blocking ----

-- Made with the first change. Nobody without a row was ever blocked.
create table app.learner_states (
  person_id uuid primary key references identity.users on delete restrict,
  version integer not null default 2 check (version > 1),
  blocked_at timestamptz(3)
);
alter table app.learner_states enable row level security;

create function app.is_blocked(p_person uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select exists (select from app.learner_states where person_id = p_person and blocked_at is not null);
  end;

-- Signing in, registering and recovering all start a session. None is started for someone who is blocked, and the lock
-- keeps one that starts at the same moment from being missed.
create function app.keep_out_blocked() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  perform from identity.users where id = new.user_id for share;
  if app.is_blocked(new.user_id) then return null; end if;
  return new;
end $$;
create trigger not_blocked before insert on identity.sessions for each row execute function app.keep_out_blocked();

-- ---- Learners ----

create table app.learner_notes (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references identity.users on delete restrict,
  author_id uuid references identity.users on delete set null,
  at timestamptz(3) not null default clock_timestamp(),
  text text not null check (char_length(text) between 1 and 1000)
);
create index on app.learner_notes (person_id, at desc);
alter table app.learner_notes enable row level security;

-- A Super admin sees every student, and Support those of tickets that they have taken.
create function app.sees_learner(p_person uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select exists (select from app.workspace_access where person_id = p_person and workspace = 'student') and exists (select from app.profiles where person_id = p_person)
      and (app.holds('admin') or app.holds('support') and exists (select from app.tickets where person_id = p_person and app.has_taken(id)));
  end;

-- The same as `sees_learner` for Support, but asked once and not for each student of a long list.
create function app.helped_learners() returns setof uuid
  language sql stable security definer set search_path = ''
  begin atomic
    select distinct person_id from app.tickets where assignee_id = app.current_person() and person_id <> app.current_person() and state <> 'closed' and app.handles_tickets();
  end;
create view app.managed_learners with (security_barrier) as
  select users.id, users.created_at,
    nullif(btrim(case profiles.name_order when 'lastNameFirst' then concat_ws(' ', profiles.last_name, profiles.first_name) else concat_ws(' ', profiles.first_name, profiles.last_name) end), '') as name, users.email, case when states.blocked_at is null then 'active' else 'blocked' end as state,
    to_char(users.created_at at time zone 'Asia/Hong_Kong', 'YYYY-MM-DD') as joined_on,
    (select count(distinct course_id)::integer from app.course_access where person_id = users.id and withdrawn_at is null and ends_at > now()) as courses,
    coalesce(states.version, 1) as version,
    app.folded(concat_ws(' ', profiles.first_name, profiles.last_name, profiles.last_name || profiles.first_name, users.email)) as words
  from identity.users join app.profiles on profiles.person_id = users.id join app.workspace_access student on student.person_id = users.id and student.workspace = 'student'
  left join app.learner_states states on states.person_id = users.id
  where (select app.holds('admin')) or (select app.holds('support')) and users.id in (select app.helped_learners());

-- The student had it, whatever became of it.
create function app.was_refunded(p_person uuid, p_course uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select exists (select from app.course_access where person_id = p_person and course_id = p_course and withdrawn_at is not null and coalesce(ended_by, 'refund') in ('refund', 'dispute'));
  end;

create function app.sees_enrolments() returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select app.holds('admin') or app.holds('support');
  end;
create view app.managed_enrolments with (security_barrier) as
  select access.id, access.person_id, access.version, access.course_id, app.course_title(access.course_id) as title, access.created_at,
    case app.access_state(access.starts_at, access.ends_at, access.withdrawn_at) when 'withdrawn' then 'ended' else app.access_state(access.starts_at, access.ends_at, access.withdrawn_at) end as state,
    access.starts_at, coalesce(access.withdrawn_at, access.ends_at) as ends_at, access.source,
    (select jsonb_build_object('id', orders.id, 'number', orders.number) from app.order_lines lines join app.orders on orders.id = lines.order_id where lines.id = access.line_id) as "order",
    access.withdrawn_at is null and (select app.holds('admin')) as can_change
  from app.course_access access
  where ((select app.holds('admin')) or (select app.holds('support')) and access.person_id in (select app.helped_learners()))
    and exists (select from app.workspace_access where person_id = access.person_id and workspace = 'student') and exists (select from app.profiles where person_id = access.person_id);

-- Who made an order, and who has a course from it now.
create function app.learners_of_order(p_number text) returns setof uuid
  language sql stable security definer set search_path = ''
  begin atomic
    select orders.person_id from app.orders where orders.number = p_number and app.sees_enrolments()
    union
    select access.person_id from app.orders join app.order_lines lines on lines.order_id = orders.id join app.course_access access on access.line_id = lines.id
      where orders.number = p_number and app.sees_enrolments();
  end;

create function app.learner_actions(p_person uuid) returns text[]
  language sql stable security definer set search_path = ''
  begin atomic
    select array(
      select action from (values ('changeAccess', 1), ('resetDevices', 2), ('block', 3), ('unblock', 4), ('addNote', 5)) possible (action, place)
      where app.sees_learner(p_person) and case action
        when 'addNote' then true
        when 'changeAccess' then app.holds('admin')
        -- Access of staff is taken away on the page for staff.
        else app.holds('admin') and p_person <> app.current_person() and not exists (select from app.workspace_access where person_id = p_person and workspace <> 'student')
          and case action when 'block' then not app.is_blocked(p_person) when 'unblock' then app.is_blocked(p_person) else true end
      end order by place
    );
  end;

-- The rest of the page of one learner. No results, answers, notes, chats or parent contact.
create function app.learner_details(p_person uuid, out notes jsonb, out devices integer, out open_tickets integer, out same_as uuid[], out actions text[])
  language sql stable security definer set search_path = ''
  begin atomic
    select
      (
        select coalesce(jsonb_agg(jsonb_build_object('id', id, 'at', app.iso(at), 'byName', coalesce(app.shown_name(author_id), 'DSE Celestial'), 'text', text) order by at desc, id), '[]')
        from (select * from app.learner_notes notes where notes.person_id = p_person order by at desc, id limit 100) newest
      ),
      (select count(*)::integer from identity.sessions where user_id = p_person and expires_at > now()),
      (select count(*)::integer from app.tickets where person_id = p_person and state <> 'closed'),
      array(
        select others.id from identity.users others
        join app.profiles profile on profile.person_id = others.id join app.profiles own on own.person_id = p_person
        left join app.phones phone on phone.person_id = others.id left join app.phones own_phone on own_phone.person_id = p_person
        left join app.parent_contacts parent on parent.person_id = others.id left join app.parent_contacts own_parent on own_parent.person_id = p_person
        where app.holds('admin') and others.id <> p_person and app.sees_learner(others.id) and (
          phone.number = own_phone.number
          or parent.phone = own_parent.phone and lower(profile.first_name) = lower(own.first_name) and lower(coalesce(profile.last_name, '')) = lower(coalesce(own.last_name, ''))
        ) order by others.created_at, others.id limit 5
      ),
      app.learner_actions(p_person)
    where app.sees_learner(p_person);
  end;

-- Who looked, and how many were found. Not what was typed, because that is often an email address.
create function app.record_look(p_action text, p_person uuid, p_found integer, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
begin
  if not (app.holds('admin') or app.holds('support')) then raise exception 'not staff' using errcode = 'DS403'; end if;
  insert into app.audit_events (action, actor_id, subject_id, record_number, request_id)
    values (case p_action when 'search' then 'account.learnersSearched' when 'enrolments' then 'account.enrolmentsSearched' else 'account.learnerOpened' end, app.current_person(), p_person, p_found, p_request);
end $$;

create function app.add_learner_note(p_person uuid, p_text text, p_request text) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not app.sees_learner(p_person) then raise exception 'no such learner' using errcode = 'DS404'; end if;
  insert into app.learner_notes (person_id, author_id, text) values (p_person, app.current_person(), p_text) returning id into v_id;
  insert into app.audit_events (action, actor_id, subject_id, record_id, request_id) values ('account.noteAdded', app.current_person(), p_person, v_id, p_request);
  return v_id;
end $$;

-- Each of them ends every session.
create function app.act_on_learner(p_person uuid, p_action text, p_version integer, p_reason text, p_proved boolean, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
begin
  perform app.require_super_admin();
  if not app.sees_learner(p_person) then raise exception 'no such learner' using errcode = 'DS404'; end if;
  -- Before the look at what is allowed, so that a session that starts now is found, or refused.
  perform from identity.users where id = p_person for update;
  if coalesce((select version from app.learner_states where person_id = p_person), 1) <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  if not p_action = any (app.learner_actions(p_person)) then raise exception 'not now' using errcode = 'DS403'; end if;
  if not p_proved then raise exception 'needs proof' using errcode = 'DS401'; end if;
  insert into app.learner_states (person_id, blocked_at) values (p_person, case p_action when 'block' then clock_timestamp() end)
    on conflict (person_id) do update set version = learner_states.version + 1,
      blocked_at = case p_action when 'block' then clock_timestamp() when 'unblock' then null else learner_states.blocked_at end;
  delete from identity.sessions where user_id = p_person;
  insert into app.audit_events (action, actor_id, subject_id, reason, request_id)
    values (case p_action when 'block' then 'account.blocked' when 'unblock' then 'account.unblocked' else 'account.devicesReset' end, app.current_person(), p_person, p_reason, p_request);
end $$;

-- ---- Changes of access ----

create table app.access_previews (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references identity.users on delete cascade,
  change jsonb not null,
  learners uuid[] not null,
  result jsonb not null,
  expires_at timestamptz(3) not null default clock_timestamp() + interval '15 minutes',
  done_at timestamptz(3)
);
create index on app.access_previews (expires_at);
alter table app.access_previews enable row level security;

-- What the change would do to each of them now. Whoever is left out has a reason.
create function app.plan_access(p_learners uuid[], p_change jsonb) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    with facts as (
      select asked.id, learner.id is not null as is_learner, learner.name, learner.state = 'blocked' as is_blocked, access.ends_at,
        (p_change ->> 'courseId')::uuid as course_id,
        case when p_change ->> 'endsOn' is not null then app.start_of_day((p_change ->> 'endsOn')::date + 1) end as then_at,
        (p_change ->> 'toLearnerId')::uuid as to_id
      from unnest(p_learners) asked (id)
      left join app.managed_learners learner on learner.id = asked.id
      left join lateral (
        select max(ends_at) as ends_at from app.course_access
        where person_id = asked.id and course_id = (p_change ->> 'courseId')::uuid and withdrawn_at is null
      ) access on true
    ), judged as (
      select *, case
        when not is_learner then 'notFound'
        when p_change ->> 'change' = 'grant' then case when is_blocked then 'blocked' when ends_at > now() then 'alreadyHasIt' when then_at <= now() then 'earlierEnd' end
        when ends_at is null or ends_at <= now() and p_change ->> 'change' <> 'extend' then case when app.was_refunded(id, course_id) then 'refunded' else 'hasNone' end
        when p_change ->> 'change' = 'extend' then case when is_blocked then 'blocked' when then_at <= ends_at or then_at <= now() then 'earlierEnd' end
        when p_change ->> 'change' = 'transfer' then case
          when to_id = id or not app.sees_learner(to_id) then 'notFound'
          when app.is_blocked(to_id) then 'blocked'
          when app.owns_course(to_id, course_id) then 'alreadyHasIt'
        end
      end as why
      from facts
    )
    select jsonb_build_object(
      'willChange', coalesce(jsonb_agg(jsonb_build_object('learnerId', id, 'name', name,
        'endsAtNow', case when p_change ->> 'change' <> 'grant' then app.iso(ends_at) end, 'endsAtThen', app.iso(then_at)) order by id) filter (where why is null), '[]'),
      'skipped', coalesce(jsonb_agg(jsonb_build_object('learnerId', id, 'name', name, 'why', why) order by id) filter (where why is not null), '[]')
    ) from judged;
  end;

create function app.preview_access(p_learners uuid[], p_change jsonb) returns uuid
  language plpgsql security definer set search_path = '' set jit = off
as $$
declare
  v_id uuid;
begin
  perform app.require_super_admin();
  if not exists (select from app.courses where id = (p_change ->> 'courseId')::uuid) or p_change ->> 'change' = 'grant' and app.seen_version((p_change ->> 'courseId')::uuid) is null then
    raise exception 'no such course' using errcode = 'DS404';
  end if;
  -- What is left goes to one account, so it can come from one only.
  if p_change ->> 'change' = 'transfer' and cardinality(p_learners) > 1 then
    perform app.refuse_fields(jsonb_build_array(app.field('learnerIds', 'INVALID_FORMAT')));
  end if;
  delete from app.access_previews where expires_at < clock_timestamp() - interval '1 day';
  insert into app.access_previews (actor_id, change, learners, result) values (app.current_person(), p_change, p_learners, app.plan_access(p_learners, p_change)) returning id into v_id;
  return v_id;
end $$;

create view app.my_access_previews with (security_barrier) as
  select id, app.iso(expires_at) as expires_at, change, app.course_title((change ->> 'courseId')::uuid) as course_title, result -> 'willChange' as will_change, result -> 'skipped' as skipped
  from app.access_previews where actor_id = (select app.current_person()) and (select app.holds('admin'));

-- All of the preview, or nothing. The same preview again changes nothing more. Answers how many were changed.
create function app.change_access(p_preview uuid, p_reason text, p_proved boolean, p_request text) returns integer
  language plpgsql security definer set search_path = '' set jit = off
as $$
declare
  v_preview app.access_previews;
  v_change jsonb;
  v_course uuid;
  v_kind text;
  v_people uuid[];
  v_then timestamptz(3);
begin
  perform app.require_super_admin();
  select * into v_preview from app.access_previews where id = p_preview and actor_id = app.current_person() for update;
  if not found then raise exception 'no such preview' using errcode = 'DS404'; end if;
  if not p_proved then raise exception 'needs proof' using errcode = 'DS401'; end if;
  v_people := array(select (value ->> 'learnerId')::uuid from jsonb_array_elements(v_preview.result -> 'willChange'));
  if v_preview.done_at is not null then return cardinality(v_people); end if;
  if v_preview.expires_at <= clock_timestamp() then raise exception 'too old' using errcode = 'DS409'; end if;
  v_change := v_preview.change;
  v_course := (v_change ->> 'courseId')::uuid;
  v_kind := v_change ->> 'change';
  -- As a purchase and a refund do, in one order.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('buying:' || person.id, 0))
    from (select distinct id from unnest(v_preview.learners || array_remove(array[(v_change ->> 'toLearnerId')::uuid], null)) id order by id) person;
  -- A look of its own, after the locks.
  if app.plan_access(v_preview.learners, v_change) -> 'willChange' <> v_preview.result -> 'willChange' then raise exception 'changed since' using errcode = 'DS409'; end if;

  if v_kind = 'grant' then
    v_then := app.start_of_day((v_change ->> 'endsOn')::date + 1);
    insert into app.course_access (person_id, course_id, source, starts_at, ends_at) select id, v_course, 'staff', clock_timestamp(), v_then from unnest(v_people) id;
  elsif v_kind = 'extend' then
    v_then := app.start_of_day((v_change ->> 'endsOn')::date + 1);
    update app.course_access set ends_at = v_then, version = version + 1 where id in (
      select distinct on (person_id) id from app.course_access
      where person_id = any (v_people) and course_id = v_course and withdrawn_at is null order by person_id, ends_at desc, id
    );
  elsif v_kind = 'end' then
    update app.course_access set withdrawn_at = clock_timestamp(), ended_by = 'staff', version = version + 1
      where person_id = any (v_people) and course_id = v_course and withdrawn_at is null and ends_at > clock_timestamp();
  else
    -- What came from an order stays tied to it, so its refund still ends it.
    insert into app.course_access (person_id, course_id, source, line_id, from_id, starts_at, ends_at)
      select (v_change ->> 'toLearnerId')::uuid, course_id, 'transfer', line_id, id, starts_at, ends_at
      from app.course_access where person_id = any (v_people) and course_id = v_course and withdrawn_at is null and ends_at > clock_timestamp();
    update app.course_access set withdrawn_at = clock_timestamp(), ended_by = 'transfer', version = version + 1
      where person_id = any (v_people) and course_id = v_course and withdrawn_at is null and ends_at > clock_timestamp();
  end if;
  insert into app.notifications (person_id, kind, detail, cause_id)
    select told.id, 'accessChanged', jsonb_build_object('change', told.change, 'title', app.course_title(v_course)), p_preview from (
      select id, case v_kind when 'grant' then 'given' when 'extend' then 'extended' else 'ended' end from unnest(v_people) id
      union all select (v_change ->> 'toLearnerId')::uuid, 'given' where v_kind = 'transfer'
    ) told (id, change);
  update app.access_previews set done_at = clock_timestamp() where id = p_preview;
  insert into app.audit_events (action, actor_id, subject_id, record_id, reason, request_id, changes)
    select case v_kind when 'grant' then 'account.accessGranted' when 'extend' then 'account.accessExtended' when 'end' then 'account.accessEnded' else 'account.accessMoved' end,
      app.current_person(), (changed.value ->> 'learnerId')::uuid, v_course, p_reason, p_request,
      jsonb_build_array(jsonb_build_object('field', 'endsAt', 'before', changed.value -> 'endsAtNow', 'after', changed.value -> 'endsAtThen'))
        || case when v_kind = 'transfer' then jsonb_build_array(jsonb_build_object('field', 'learnerId', 'before', changed.value -> 'learnerId', 'after', v_change -> 'toLearnerId')) else '[]' end
    from jsonb_array_elements(v_preview.result -> 'willChange') changed;
  return cardinality(v_people);
end $$;

-- ---- Files that staff take out ----

create function app.record_export(p_kind text, p_rows integer, p_reason text, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select from app.workspace_access where person_id = app.current_person() and workspace <> 'student') then raise exception 'not staff' using errcode = 'DS403'; end if;
  insert into app.audit_events (action, actor_id, record_key, record_number, reason, request_id) values ('site.exported', app.current_person(), p_kind, p_rows, p_reason, p_request);
end $$;

grant execute on function app.iso, app.course_title, app.helped_learners, app.learners_of_order, app.sees_learner, app.sees_enrolments, app.learner_details, app.record_look, app.add_learner_note, app.act_on_learner,
  app.preview_access, app.change_access, app.record_export to dse_request;
grant select on app.managed_learners, app.managed_enrolments, app.my_access_previews to dse_request;
