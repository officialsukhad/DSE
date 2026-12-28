-- Support tickets, the coupon page of Marketing, and telling the waitlist.
-- A ticket shows staff nothing about the student until one of them has taken it. A private note is in no view of a
-- student, and also not in the staff view of someone's own ticket.

create table app.tickets (
  id uuid primary key default gen_random_uuid(),
  number text not null unique default app.new_number('T'),
  version integer not null default 1 check (version > 0),
  person_id uuid not null references identity.users on delete cascade,
  order_id uuid references app.orders,
  topic text not null check (topic in ('payment', 'refund', 'access', 'other')),
  subject text not null check (subject <> '' and char_length(subject) <= 150),
  -- `open` waits for staff, and `answered` for the student.
  state text not null default 'open' check (state in ('open', 'answered', 'closed')),
  -- Who has taken it. Only they see whose it is, so nobody has a closed one.
  assignee_id uuid references identity.users on delete set null,
  created_at timestamptz(3) not null default clock_timestamp(),
  -- What the student can see of it changed.
  updated_at timestamptz(3) not null default clock_timestamp(),
  -- Since when it has waited for staff, or did the last time.
  waiting_since timestamptz(3) not null default clock_timestamp(),
  check (state <> 'closed' or assignee_id is null),
  check (assignee_id <> person_id)
);
create index on app.tickets (person_id, updated_at desc, id desc);
create index on app.tickets (waiting_since, id) where state = 'open';
create index on app.tickets (assignee_id) where assignee_id is not null;
create index on app.tickets (order_id) where order_id is not null;
alter table app.tickets enable row level security;

create table app.ticket_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references app.tickets on delete cascade,
  position bigint generated always as identity,
  -- A `note` is only ever for staff.
  sender text not null check (sender in ('student', 'support', 'note')),
  person_id uuid references identity.users on delete set null,
  sent_at timestamptz(3) not null default clock_timestamp(),
  body text not null check (body <> '' and char_length(body) <= 4000)
);
create index on app.ticket_messages (ticket_id, position);
alter table app.ticket_messages enable row level security;
create trigger fixed after update on app.ticket_messages for each row execute function app.keep_unchanged('person_id');

-- ---- Notifications and emails about more than orders ----

alter table app.notifications
  drop constraint notifications_kind_check,
  drop constraint notifications_kind_cause_id_key,
  alter column order_id drop not null,
  add column ticket_id uuid references app.tickets on delete cascade,
  add column course_id uuid references app.courses,
  add constraint notifications_kind_check check (
    case kind
      when 'ticketReply' then ticket_id is not null and num_nonnulls(order_id, course_id) = 0
      when 'enrolmentOpen' then course_id is not null and num_nonnulls(order_id, ticket_id) = 0
      else kind in ('orderPaid', 'orderUnderReview', 'orderExpired', 'refundPaid', 'refundRefused')
        and order_id is not null and num_nonnulls(ticket_id, course_id) = 0
    end
  ),
  -- Enrolment opens for many people at once.
  add unique (kind, cause_id, person_id);
create index on app.notifications (ticket_id) where ticket_id is not null;
create index on app.notifications (course_id) where course_id is not null;

alter table app.outbox
  drop constraint outbox_kind_check,
  alter column payment_id drop not null,
  add column notification_id uuid unique references app.notifications on delete cascade,
  -- The note about a call with a parent.
  add column message_id uuid unique references app.ticket_messages on delete cascade,
  add constraint outbox_kind_check check (
    case kind
      when 'orderPaid' then payment_id is not null and num_nonnulls(refund_id, notification_id, message_id) = 0
      when 'paymentReview' then payment_id is not null and num_nonnulls(refund_id, notification_id, message_id) = 0
      when 'refundPaid' then payment_id is not null and refund_id is not null and num_nonnulls(notification_id, message_id) = 0
      when 'refundRefused' then payment_id is not null and refund_id is not null and num_nonnulls(notification_id, message_id) = 0
      when 'ticketReply' then notification_id is not null and num_nonnulls(payment_id, refund_id, message_id) = 0
      when 'enrolmentOpen' then notification_id is not null and num_nonnulls(payment_id, refund_id, message_id) = 0
      when 'parentCall' then message_id is not null and num_nonnulls(payment_id, refund_id, notification_id) = 0
      else false
    end
  );

alter table app.audit_events drop constraint audit_events_action_check;
alter table app.audit_events add constraint audit_events_action_check
  check (action ~ '^(staff|account|course|content|subject|commerce|ticket)\.[a-zA-Z]+$');

-- ---- A student's own tickets ----

create function app.open_ticket(p_order uuid, p_topic text, p_subject text, p_message text) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.current_person();
  v_id uuid;
begin
  if not app.holds('student') then raise exception 'not a student' using errcode = 'DS403'; end if;
  if p_order is not null and not exists (select from app.orders where id = p_order and person_id = v_person) then
    raise exception 'no such order' using errcode = 'DS404';
  end if;
  insert into app.tickets (person_id, order_id, topic, subject) values (v_person, p_order, p_topic, p_subject) returning id into v_id;
  insert into app.ticket_messages (ticket_id, sender, person_id, body) values (v_id, 'student', v_person, p_message);
  return v_id;
end $$;

create function app.lock_own_ticket(p_ticket uuid) returns void
  language plpgsql security definer set search_path = ''
as $$
begin
  if not app.holds('student') then raise exception 'not a student' using errcode = 'DS403'; end if;
  perform from app.tickets where id = p_ticket and person_id = app.current_person() for update;
  if not found then raise exception 'no such ticket' using errcode = 'DS404'; end if;
end $$;

-- Whatever its state was, it waits for staff again.
create function app.write_ticket(p_ticket uuid, p_message text) returns void
  language plpgsql security definer set search_path = ''
as $$
begin
  perform app.lock_own_ticket(p_ticket);
  insert into app.ticket_messages (ticket_id, sender, person_id, body) values (p_ticket, 'student', app.current_person(), p_message);
  update app.tickets set state = 'open', version = version + 1, updated_at = clock_timestamp(),
      waiting_since = case when state = 'open' then waiting_since else clock_timestamp() end
    where id = p_ticket;
end $$;

create function app.close_own_ticket(p_ticket uuid) returns void
  language plpgsql security definer set search_path = ''
as $$
begin
  perform app.lock_own_ticket(p_ticket);
  update app.tickets set state = 'closed', assignee_id = null, version = version + 1, updated_at = clock_timestamp()
    where id = p_ticket and state <> 'closed';
end $$;

-- ---- Staff ----

-- Whoever holds `ticket.view` and `ticket.reply`.
create function app.handles_tickets() returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select app.holds('support') or app.holds('admin');
  end;

-- What this person may do to a ticket now. Nobody handles their own.
create function app.ticket_actions(p_ticket uuid) returns text[]
  language sql stable security definer set search_path = ''
  begin atomic
    select case
      when not app.handles_tickets() or person_id = app.current_person() then '{}'
      when state = 'closed' then array['reopen']
      when assignee_id is null then array['take']
      when assignee_id = app.current_person() then array['release', 'close']
      when app.holds('admin') then array['release']
      else '{}'
    end
    from app.tickets where id = p_ticket;
  end;

-- Whether this person has taken it and it is not closed. Everything about the student depends on this.
create function app.has_taken(p_ticket uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select exists (
      select from app.tickets
      where id = p_ticket and assignee_id = app.current_person() and person_id <> app.current_person() and state <> 'closed'
        and app.handles_tickets()
    );
  end;

create function app.lock_ticket(p_ticket uuid) returns void
  language plpgsql security definer set search_path = ''
as $$
begin
  if not app.handles_tickets() then raise exception 'not allowed' using errcode = 'DS403'; end if;
  perform from app.tickets where id = p_ticket for update;
  if not found then raise exception 'no such ticket' using errcode = 'DS404'; end if;
end $$;

create function app.lock_taken_ticket(p_ticket uuid) returns void
  language plpgsql security definer set search_path = ''
as $$
begin
  perform app.lock_ticket(p_ticket);
  if not app.has_taken(p_ticket) then raise exception 'taken by nobody or by someone else' using errcode = 'DS403'; end if;
end $$;

create function app.act_on_ticket(p_ticket uuid, p_action text, p_version integer) returns void
  language plpgsql security definer set search_path = ''
as $$
begin
  perform app.lock_ticket(p_ticket);
  if not exists (select from app.tickets where id = p_ticket and version = p_version) then
    raise exception 'changed meanwhile' using errcode = 'DS409';
  end if;
  if not p_action = any (app.ticket_actions(p_ticket)) then raise exception 'not possible' using errcode = 'DS403'; end if;
  update app.tickets set version = version + 1,
      assignee_id = case when p_action = 'take' then app.current_person() end,
      state = case p_action when 'close' then 'closed' when 'reopen' then 'open' else state end,
      updated_at = case when p_action in ('close', 'reopen') then clock_timestamp() else updated_at end,
      waiting_since = case when p_action = 'reopen' then clock_timestamp() else waiting_since end
    where id = p_ticket;
end $$;

-- A reply tells the student. A note changes nothing that they could see.
create function app.answer_ticket(p_ticket uuid, p_kind text, p_message text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_message uuid;
  v_notice uuid;
begin
  perform app.lock_taken_ticket(p_ticket);
  insert into app.ticket_messages (ticket_id, sender, person_id, body)
    values (p_ticket, case p_kind when 'reply' then 'support' else 'note' end, app.current_person(), p_message) returning id into v_message;
  update app.tickets set version = version + 1 where id = p_ticket;
  if p_kind <> 'reply' then return; end if;
  update app.tickets set state = 'answered', updated_at = clock_timestamp() where id = p_ticket;
  insert into app.notifications (person_id, kind, ticket_id, cause_id)
    select person_id, 'ticketReply', id, v_message from app.tickets where id = p_ticket returning id into v_notice;
  insert into app.outbox (kind, notification_id) values ('ticketReply', v_notice);
end $$;

-- ---- The parent contact ----

create function app.record_parent_contact(p_ticket uuid, p_action text, p_request text) returns void
  language sql security definer set search_path = ''
  begin atomic
    insert into app.audit_events (actor_id, action, subject_id, record_id, request_id)
      select app.current_person(), 'ticket.' || p_action, person_id, id, p_request from app.tickets where id = p_ticket;
  end;

-- From when the contact can be relied on. Someone who got into the account may have just changed it.
create function app.contact_usable_from(p_ticket uuid) returns timestamptz
  language sql stable security definer set search_path = ''
  begin atomic
    select contacts.changed_at + interval '7 days'
    from app.tickets join app.parent_contacts contacts on contacts.person_id = tickets.person_id where tickets.id = p_ticket;
  end;

-- Each look is recorded, also one that finds nothing, and also when the same request arrives again.
create function app.see_parent_contact(p_ticket uuid, p_request text) returns jsonb
  language plpgsql security definer set search_path = ''
as $$
declare
  v_from timestamptz;
begin
  perform app.lock_taken_ticket(p_ticket);
  perform app.record_parent_contact(p_ticket, 'parentContactSeen', p_request);
  v_from := app.contact_usable_from(p_ticket);
  return case
    when v_from is null then jsonb_build_object('state', 'none')
    when v_from > clock_timestamp() then jsonb_build_object('state', 'tooNew', 'usableFrom', v_from)
    else (
      select jsonb_build_object('state', 'usable', 'name', contacts.name, 'phone', contacts.phone)
      from app.tickets join app.parent_contacts contacts on contacts.person_id = tickets.person_id where tickets.id = p_ticket
    )
  end;
end $$;

-- A call changes nothing on the account. The student is told that it took place, in case nobody should have called.
create function app.save_parent_call(p_ticket uuid, p_summary text, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_note uuid;
begin
  perform app.lock_taken_ticket(p_ticket);
  if coalesce(app.contact_usable_from(p_ticket) > clock_timestamp(), true) then
    raise exception 'the contact is not usable' using errcode = 'DS403';
  end if;
  insert into app.ticket_messages (ticket_id, sender, person_id, body) values (p_ticket, 'note', app.current_person(), p_summary)
    returning id into v_note;
  update app.tickets set version = version + 1 where id = p_ticket;
  insert into app.outbox (kind, message_id) values ('parentCall', v_note);
  perform app.record_parent_contact(p_ticket, 'parentCalled', p_request);
end $$;

-- ---- What people may read of tickets ----

create view app.my_tickets with (security_barrier) as
  select tickets.id, tickets.number, subject, topic, tickets.state, tickets.created_at, tickets.updated_at, order_id,
    orders.number as order_number
  from app.tickets left join app.orders on orders.id = tickets.order_id
  where tickets.person_id = (select app.current_person());

create view app.my_ticket_messages with (security_barrier) as
  select id, ticket_id, position, sent_at, sender, body from app.ticket_messages messages
  where sender <> 'note' and exists (select from app.tickets where id = messages.ticket_id and person_id = (select app.current_person()));

-- It does not say whose it is.
create view app.managed_tickets with (security_barrier) as
  select tickets.id, number, version, subject, topic, state, tickets.created_at, tickets.updated_at, waiting_since,
    assignee_id is not null as is_taken, coalesce(assignee_id = (select app.current_person()), false) as is_mine,
    profiles.first_name, profiles.last_name, profiles.name_order
  from app.tickets left join app.profiles on profiles.person_id = tickets.assignee_id
  where (select app.handles_tickets());

-- Someone who works here and is also the student sees only what every student sees.
create view app.managed_ticket_messages with (security_barrier) as
  select messages.id, ticket_id, position, sent_at, sender, body, profiles.first_name, profiles.last_name, profiles.name_order
  from app.ticket_messages messages
  join app.tickets on tickets.id = messages.ticket_id
  left join app.profiles on profiles.person_id = messages.person_id and messages.sender <> 'student'
  where (select app.handles_tickets()) and (sender <> 'note' or tickets.person_id <> (select app.current_person()));

-- Only for whoever has taken the ticket. Nothing about payments.
create view app.managed_ticket_context with (security_barrier) as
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
        'title', jsonb_build_object('en', courses.title_en, 'zh-HK', courses.title_zh),
        'state', app.access_state(access.starts_at, access.ends_at, access.withdrawn_at),
        'startsAt', access.starts_at, 'endsAt', access.ends_at
      ) order by access.starts_at desc, access.id)
      from app.course_access access
      join app.order_courses courses on courses.line_id = access.line_id and courses.course_id = access.course_id
      where access.person_id = tickets.person_id
    ), '[]') as access
  from app.tickets
  join identity.users on users.id = tickets.person_id
  join app.profiles on profiles.person_id = tickets.person_id
  where app.has_taken(tickets.id);

-- ---- Coupons, for whoever holds `coupon.manage` ----

create function app.manages_coupons() returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select app.holds('marketing') or app.holds('admin');
  end;

-- Makes one, or changes the one with this identifier. A checkout holds the same lock while it counts uses.
create function app.save_coupon(p_coupon uuid, p_version integer, p_settings jsonb, p_proved boolean, p_request text) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_old app.coupons;
  v_new app.coupons;
begin
  if not app.manages_coupons() then raise exception 'not allowed' using errcode = 'DS403'; end if;
  if not p_proved then raise exception 'needs proof' using errcode = 'DS401'; end if;
  if p_coupon is not null then
    select * into v_old from app.coupons where id = p_coupon for update;
    if not found then raise exception 'no such coupon' using errcode = 'DS404'; end if;
    if v_old.version <> p_version then raise exception 'changed meanwhile' using errcode = 'DS409'; end if;
    -- The page does not let anyone change it, so this is an old page or someone's own request.
    if v_old.code <> p_settings ->> 'code' and exists (select from app.orders where coupon_id = p_coupon) then
      raise exception 'the code was used' using errcode = 'DS409';
    end if;
  end if;
  perform app.refuse_fields((
    select coalesce(jsonb_agg(app.field('courseIds.' || place - 1, 'INVALID_FORMAT') order by place), '[]')
    from jsonb_array_elements_text(nullif(p_settings -> 'courseIds', 'null')) with ordinality as course (id, place)
    where not exists (select from app.courses where courses.id = course.id::uuid)
  ));
  v_new.code := p_settings ->> 'code';
  v_new.name := p_settings ->> 'name';
  v_new.percent := (p_settings #>> '{discount,percent}')::integer;
  v_new.amount_cents := (p_settings #>> '{discount,amountCents}')::integer;
  v_new.starts_at := (p_settings ->> 'startsAt')::timestamptz;
  v_new.ends_at := (p_settings ->> 'endsAt')::timestamptz;
  v_new.maximum_uses := (p_settings ->> 'maximumUses')::integer;
  v_new.maximum_uses_each := (p_settings ->> 'maximumUsesEach')::integer;
  v_new.course_ids := (
    select array_agg(id::uuid order by place)
    from jsonb_array_elements_text(nullif(p_settings -> 'courseIds', 'null')) with ordinality as course (id, place)
  );
  v_new.works_on_bundles := (p_settings ->> 'worksOnBundles')::boolean;
  v_new.is_paused := (p_settings ->> 'isPaused')::boolean;
  begin
    if p_coupon is null then
      insert into app.coupons (
          code, name, percent, amount_cents, starts_at, ends_at, maximum_uses, maximum_uses_each, course_ids, works_on_bundles, is_paused)
        values (v_new.code, v_new.name, v_new.percent, v_new.amount_cents, v_new.starts_at, v_new.ends_at, v_new.maximum_uses,
          v_new.maximum_uses_each, v_new.course_ids, v_new.works_on_bundles, v_new.is_paused)
        returning id into v_new.id;
    else
      update app.coupons set version = version + 1, code = v_new.code, name = v_new.name, percent = v_new.percent,
          amount_cents = v_new.amount_cents, starts_at = v_new.starts_at, ends_at = v_new.ends_at, maximum_uses = v_new.maximum_uses,
          maximum_uses_each = v_new.maximum_uses_each, course_ids = v_new.course_ids, works_on_bundles = v_new.works_on_bundles,
          is_paused = v_new.is_paused
        where id = p_coupon returning id into v_new.id;
    end if;
  exception when unique_violation then
    perform app.refuse_fields(jsonb_build_array(app.field('code', 'ALREADY_USED')));
  end;
  insert into app.audit_events (actor_id, action, record_id, request_id)
    values (app.current_person(), case when p_coupon is null then 'commerce.couponCreated' else 'commerce.couponChanged' end, v_new.id, p_request);
  return v_new.id;
end $$;

create view app.managed_coupons with (security_barrier) as
  select coupons.*, uses.count as used_count, exists (select from app.orders where coupon_id = coupons.id) as code_fixed,
    case
      when ends_at <= clock_timestamp() then 'ended'
      when is_paused then 'paused'
      when starts_at > clock_timestamp() then 'scheduled'
      when uses.count >= maximum_uses then 'usedUp'
      else 'active'
    end as state
  from app.coupons
  cross join lateral (
    select count(*)::integer from app.orders where coupon_id = coupons.id and app.holds_places(orders.state, orders.held_until)
  ) uses
  where (select app.manages_coupons());

-- ---- Telling the waitlist ----

-- Whether each course that someone waits for was open at the last look. A new `opening_id` tells everyone again.
create table app.waitlist_openings (
  course_id uuid primary key references app.courses on delete cascade,
  is_open boolean not null,
  -- It closes by itself then, also if nobody looks.
  closes_at timestamptz not null,
  opening_id uuid not null default gen_random_uuid()
);
alter table app.waitlist_openings enable row level security;

-- When an open course closes by itself. A course without batches never does.
create function app.open_until(p_course uuid) returns timestamptz
  language sql stable security definer set search_path = ''
  begin atomic
    select min(case when app.has_batches(part.id) then coalesce((
      select max(closes_at) from app.live_content batches where batches.kind = 'batches' and batches.course_id = part.id and app.places_left(batches.id) > 0
    ), '-infinity') else 'infinity' end)
    from unnest(coalesce(
      (select live.bundled_ids from app.live_courses live where live.id = p_course and live.type = 'bundle'), array[p_course]
    )) part (id);
  end;

-- Looks at every course that someone waits for, and tells each of them once for each opening. Whoever has waited
-- longest gets their email first.
create function app.tell_waitlist(p_selling boolean) returns integer
  language plpgsql security definer set search_path = ''
as $$
declare
  v_count integer;
  v_now timestamptz(3) := clock_timestamp();
begin
  -- Two jobs at once take turns, so that they agree about which opening it is.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('waitlist', 0));
  delete from app.waitlist_openings openings
    where not exists (select from app.saved_courses saved where saved.list = 'waitlist' and saved.course_id = openings.course_id);
  insert into app.waitlist_openings as known (course_id, is_open, closes_at)
    select waited.course_id,
      exists (select from app.public_courses courses where courses.id = waited.course_id)
        and app.course_enrolment(waited.course_id, p_selling) = 'open',
      app.open_until(waited.course_id)
    from (select distinct course_id from app.saved_courses where list = 'waitlist') waited
    on conflict (course_id) do update set is_open = excluded.is_open, closes_at = excluded.closes_at,
      opening_id = case when excluded.is_open and (not known.is_open or known.closes_at <= v_now) then gen_random_uuid() else known.opening_id end
      where (known.is_open, known.closes_at) is distinct from (excluded.is_open, excluded.closes_at);
  with told as (
    insert into app.notifications (person_id, kind, course_id, cause_id)
      select saved.person_id, 'enrolmentOpen', saved.course_id, openings.opening_id
      from app.saved_courses saved join app.waitlist_openings openings on openings.course_id = saved.course_id
      where saved.list = 'waitlist' and openings.is_open and not app.owns_course(saved.person_id, saved.course_id)
      on conflict do nothing
      returning id, person_id, course_id
  )
  insert into app.outbox (kind, notification_id, due_at)
    select 'enrolmentOpen', told.id, v_now + row_number() over (order by saved.saved_at, told.id) * interval '1 millisecond'
    from told join app.saved_courses saved
      on saved.person_id = told.person_id and saved.course_id = told.course_id and saved.list = 'waitlist';
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- ---- The job, now with emails about tickets and enrolment ----

create or replace function app.take_job(p_lease interval, p_most integer) returns jsonb
  language plpgsql security definer set search_path = ''
as $$
declare
  v_job app.outbox;
begin
  loop
    -- The waitlist comes last, because everything else is about something that a person did.
    select * into v_job from app.outbox
      where done_at is null and set_aside_at is null and due_at <= clock_timestamp()
      order by kind = 'enrolmentOpen', due_at, id limit 1 for update skip locked;
    if not found then return null; end if;
    if v_job.kind = 'enrolmentOpen' and not exists (
      select from app.notifications notices
      join app.waitlist_openings openings on openings.opening_id = notices.cause_id and openings.is_open
      join app.saved_courses saved on saved.person_id = notices.person_id and saved.course_id = notices.course_id and saved.list = 'waitlist'
      where notices.id = v_job.notification_id
    ) then
      -- It closed again, or they no longer wait. An email would only disappoint them.
      update app.outbox set done_at = clock_timestamp(), problem = null where id = v_job.id;
      continue;
    end if;
    exit when v_job.attempts < p_most;
    update app.outbox set set_aside_at = clock_timestamp(), problem = coalesce(problem, 'cutShort') where id = v_job.id;
  end loop;
  update app.outbox set attempts = attempts + 1, due_at = clock_timestamp() + p_lease where id = v_job.id returning * into v_job;
  return jsonb_build_object('id', v_job.id, 'attempt', v_job.attempts) || case
    when v_job.payment_id is not null then (
      select jsonb_build_object('to', users.email, 'language', orders.locale, 'content', jsonb_build_object(
        'kind', case v_job.kind when 'paymentReview' then 'orderUnderReview' else v_job.kind end,
        'orderId', orders.id, 'orderNumber', orders.number
      ))
      from app.payments join app.orders on orders.id = payments.order_id join identity.users on users.id = orders.person_id
      where payments.id = v_job.payment_id
    )
    when v_job.kind = 'enrolmentOpen' then (
      select jsonb_build_object('to', users.email, 'language', users.language, 'content', jsonb_build_object(
        'kind', v_job.kind, 'slug', courses.slug, 'title', courses.content -> 'title' ->> users.language
      ))
      from app.notifications notices join identity.users on users.id = notices.person_id
      join app.public_courses courses on courses.id = notices.course_id
      where notices.id = v_job.notification_id
    )
    else (
      select jsonb_build_object('to', users.email, 'language', users.language, 'content', jsonb_build_object(
        'kind', v_job.kind, 'ticketId', tickets.id, 'ticketNumber', tickets.number
      ))
      from app.tickets join identity.users on users.id = tickets.person_id
      where tickets.id = coalesce(
        (select ticket_id from app.notifications where id = v_job.notification_id),
        (select ticket_id from app.ticket_messages where id = v_job.message_id)
      )
    )
  end;
end $$;

-- As before, and when a batch, a course or the refund terms that were planned for later appear while someone waits.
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
        ) due (at) having count(*) > 0
      ) next
      where wake_at is null or wake_at <= clock_timestamp() or wake_at > next.at
      returning ceil(extract(epoch from wake_at - clock_timestamp()))::integer;
  end;

create or replace view app.managed_jobs with (security_barrier) as
  select outbox.id, case outbox.kind when 'paymentReview' then 'orderUnderReview' else outbox.kind end as kind,
    outbox.created_at, outbox.set_aside_at, outbox.attempts, outbox.problem,
    orders.id as order_id, orders.number as order_number
  from app.outbox left join app.payments on payments.id = outbox.payment_id left join app.orders on orders.id = payments.order_id
  where outbox.set_aside_at is not null and (select app.holds('admin'));

create or replace view app.my_notifications with (security_barrier) as
  select notices.id, notices.created_at, notices.read_at, notices.kind, notices.order_id, orders.number as order_number,
    notices.ticket_id, tickets.number as ticket_number, courses.slug,
    -- The name that visitors saw last, also when the course is hidden now.
    (
      select versions.content -> 'title' from app.course_versions versions
      where versions.course_id = notices.course_id and versions.state = 'published' and versions.public_from <= now()
      order by versions.number desc limit 1
    ) as title
  from app.notifications notices
  left join app.orders on orders.id = notices.order_id
  left join app.tickets on tickets.id = notices.ticket_id
  left join app.courses on courses.id = notices.course_id
  where notices.person_id = (select app.current_person());

-- As before, but someone in Finance who buys courses too does not read what colleagues wrote about their own refund.
create or replace view app.managed_refund_history with (security_barrier) as
  select history.id, history.refund_id, history.at, history.action,
    case when orders.person_id <> (select app.current_person()) then history.note end as note,
    profiles.first_name, profiles.last_name, profiles.name_order
  from app.refund_history history
  join app.refunds on refunds.id = history.refund_id join app.orders on orders.id = refunds.order_id
  left join app.profiles on profiles.person_id = history.person_id
  where (select app.views_payments());

grant execute on function app.open_ticket, app.write_ticket, app.close_own_ticket, app.handles_tickets, app.ticket_actions, app.has_taken,
  app.act_on_ticket, app.answer_ticket, app.see_parent_contact, app.save_parent_call, app.manages_coupons, app.save_coupon,
  app.holds_places to dse_request;
grant select on app.my_tickets, app.my_ticket_messages, app.managed_tickets, app.managed_ticket_messages, app.managed_ticket_context,
  app.managed_coupons to dse_request;
grant execute on function app.tell_waitlist to dse_jobs;
