-- Courses that one person pays for and another learns with, S17: gifts, group places and school licences.
-- All three are off until the client has written their terms. The server's switches decide that, not this file.
-- Always a named course, never money to spend. Access is given only to whoever accepts, and never to whoever pays.
-- Locks: the person's own lock, then the order or the group, then the invitation.

-- ---- What is written down ----

alter table app.orders
  -- For whom it is. Only `own` gives its buyer access.
  add column purpose text not null default 'own' check (purpose in ('own', 'gift', 'group')),
  add column places integer check (places between 2 and 500),
  add constraint orders_group_places_check check ((places is not null) = (purpose = 'group')),
  -- Neither a subscription nor a coupon can be given away.
  add constraint orders_given_away_check check (purpose = 'own' or subscription_id is null and coupon_id is null);

-- Places that one person looks after. A group was bought here, and a school's licence was agreed on paper.
create table app.course_groups (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1 check (version > 0),
  kind text not null check (kind in ('group', 'school')),
  name text not null check (name <> ''),
  places integer not null check (places between 1 and 500),
  -- Who looks after it. For a school, null until its contact has an account with that verified email.
  owner_id uuid references identity.users on delete set null,
  contact_email text not null check (contact_email = lower(contact_email)),
  order_id uuid unique references app.orders,
  -- The last day to accept a place of a group. Null until it is paid.
  accept_by date,
  starts_on date,
  ends_on date,
  agreement text check (agreement <> ''),
  reason text check (reason <> ''),
  created_by uuid references identity.users on delete set null,
  created_at timestamptz(3) not null default clock_timestamp(),
  -- Of a licence: the day the bank says, and when somebody wrote it down here.
  paid_on date,
  confirmed_at timestamptz(3),
  ended_at timestamptz(3),
  check (case kind when 'group' then order_id is not null and num_nonnulls(starts_on, ends_on, agreement, reason, paid_on, confirmed_at) = 0
    else order_id is null and accept_by is null and num_nulls(starts_on, ends_on, agreement, reason) = 0 and starts_on <= ends_on and num_nulls(paid_on, confirmed_at) in (0, 2) end)
);
create index on app.course_groups (owner_id, created_at desc, id desc);
create index on app.course_groups (contact_email) where owner_id is null;
create index on app.course_groups (created_at desc, id desc);
alter table app.course_groups enable row level security;
create trigger fixed after update or delete on app.course_groups for each row
  execute function app.keep_unchanged('version', 'owner_id', 'contact_email', 'accept_by', 'created_by', 'paid_on', 'confirmed_at', 'ended_at');

-- What each place gives, and what was agreed for each course of a licence, for all places together.
create table app.licence_courses (
  group_id uuid not null references app.course_groups,
  course_id uuid not null references app.courses,
  position integer not null check (position > 0),
  cents integer not null check (cents >= 0),
  primary key (group_id, course_id),
  unique (group_id, position)
);
alter table app.licence_courses enable row level security;
create trigger fixed after update or delete on app.licence_courses for each row execute function app.keep_unchanged();

-- A gift, or a place in a group. It holds nobody's secret: only the verified email decides whose it is.
create table app.course_invitations (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1 check (version > 0),
  order_id uuid unique references app.orders,
  group_id uuid references app.course_groups,
  -- Null once its owner's account was deleted.
  email text check (email = lower(email)),
  -- As whoever invites wrote it.
  typed_email text not null check (typed_email <> ''),
  message text check (message <> ''),
  -- Its last day is looked at each time. `expired` is never written.
  state text not null default 'waiting' check (state in ('waiting', 'accepted', 'declined', 'withdrawn')),
  created_at timestamptz(3) not null default clock_timestamp(),
  -- Both null for a gift that is not paid.
  sent_at timestamptz(3),
  accept_by date,
  person_id uuid references identity.users on delete set null,
  answered_at timestamptz(3),
  -- When the invited person saw it among their notifications, and when the giver heard that it is too late.
  told_at timestamptz(3),
  late_at timestamptz(3),
  check (num_nonnulls(order_id, group_id) = 1),
  check (num_nulls(sent_at, accept_by) in (0, 2)),
  check (state <> 'accepted' or answered_at is not null),
  unique (group_id, email)
);
create index on app.course_invitations (email) where email is not null;
create index on app.course_invitations (person_id) where person_id is not null;
create index on app.course_invitations (group_id, created_at desc, id desc);
create index on app.course_invitations (accept_by) where state = 'waiting' and late_at is null and order_id is not null;
create index on app.course_invitations (created_at) where state = 'waiting' and told_at is null;
alter table app.course_invitations enable row level security;
create trigger fixed after update or delete on app.course_invitations for each row
  execute function app.keep_unchanged('version', 'email', 'typed_email', 'message', 'state', 'sent_at', 'accept_by', 'person_id', 'answered_at', 'told_at', 'late_at');

-- The access that somebody got by accepting.
create table app.invitation_access (
  invitation_id uuid not null references app.course_invitations,
  course_id uuid not null references app.courses,
  access_id uuid not null unique references app.course_access,
  primary key (invitation_id, course_id)
);
alter table app.invitation_access enable row level security;
create trigger fixed after update or delete on app.invitation_access for each row execute function app.keep_unchanged();

-- ---- What it is now ----

-- Money is on its way back, or went back. Nobody can accept it then. A refund that is refused gives the gift back.
create function app.is_gift_held(p_order uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select exists (
      select from app.order_lines lines where lines.order_id = p_order and (app.left_to_refund(lines.id) <= 0 or exists (
        select from app.refund_lines parts join app.refunds on refunds.id = parts.refund_id
        where parts.line_id = lines.id and refunds.state in ('requested', 'awaitingSecond', 'processing', 'failed')
      ))
    );
  end;

create function app.group_state(p_group app.course_groups) returns text
  language sql stable security definer set search_path = ''
  begin atomic
    select case
      when p_group.kind = 'school' and p_group.confirmed_at is null then case when p_group.ended_at is null then 'awaitingPayment' else 'cancelled' end
      when p_group.kind = 'group' and p_group.accept_by is null then (
        select case when app.order_state(state, held_until) in ('awaitingPayment', 'underReview') then 'awaitingPayment' else 'cancelled' end from app.orders where id = p_group.order_id
      )
      when p_group.ended_at is not null or coalesce(p_group.accept_by, p_group.ends_on) < app.today_in_hong_kong() then 'ended'
      else 'active' end;
  end;

-- For the person who is invited.
create function app.invitation_state(p_invitation app.course_invitations) returns text
  language sql stable security definer set search_path = ''
  begin atomic
    select case
      when p_invitation.state <> 'waiting' then p_invitation.state
      when p_invitation.order_id is not null and app.is_gift_held(p_invitation.order_id) then 'withdrawn'
      when p_invitation.accept_by < app.today_in_hong_kong() then 'expired'
      else 'waiting' end;
  end;

-- Places that somebody has, or that an invitation still holds.
create function app.places_used(p_group uuid) returns integer
  language sql stable security definer set search_path = ''
  begin atomic
    select count(*)::integer from app.course_invitations where group_id = p_group and (state = 'accepted' or state = 'waiting' and accept_by >= app.today_in_hong_kong());
  end;

-- The current person's verified email.
create function app.own_email() returns text
  language sql stable security definer set search_path = ''
  return (select email from identity.users where id = app.current_person() and email_verified);

create function app.runs_group(p_group app.course_groups) returns boolean
  language sql stable security definer set search_path = ''
  return coalesce(p_group.owner_id = app.current_person(), p_group.contact_email = app.own_email(), false);

-- ---- The price before paying ----

-- One course that can be given away, or an error. `basis` is everything that the buyer agrees to.
create function app.place_quote(p_kind text, p_course uuid, p_places integer) returns jsonb
  language plpgsql stable security definer set search_path = ''
as $$
declare
  v_course record;
  v_terms integer := app.refund_terms();
  -- What the published page says in short, or else its title.
  v_words text := (select coalesce(nullif(content -> 'summary' ->> users.language, ''), nullif(content -> 'title' ->> users.language, '')) from app.public_content, identity.users where kind = 'pages' and slug = 'refunds' and users.id = app.current_person());
begin
  if not app.holds('student') then raise exception 'not a student' using errcode = 'DS403'; end if;
  if v_terms is null or v_words is null then raise exception 'no refund terms' using errcode = 'DS503'; end if;
  select * into v_course from app.public_courses where id = p_course;
  if not found or v_course.type = 'bundle' or app.has_batches(p_course) or app.course_enrolment(p_course, true) <> 'open' then
    raise exception 'not a course to give' using errcode = 'DS403';
  end if;
  -- No order here can be for more than HK$2,000,000.
  if v_course.price_cents::bigint * p_places > 200000000 then
    perform app.refuse_fields(jsonb_build_array(app.field('places', 'OUT_OF_RANGE') || jsonb_build_object('min', 1, 'max', 200000000 / v_course.price_cents)));
  end if;
  return jsonb_build_object(
    'number', v_course.number, 'title', v_course.content -> 'title', 'type', v_course.type, 'artwork', v_course.content ->> 'artwork',
    'eachCents', v_course.price_cents, 'accessDays', (v_course.content ->> 'accessDays')::integer, 'refundTerms', v_terms,
    'acceptBy', (app.today_in_hong_kong() + case p_kind when 'gift' then 60 else 180 end)::text,
    'terms', v_words,
    'basis', jsonb_build_array(p_kind, p_course, v_course.number, v_course.price_cents, p_places, v_course.content -> 'accessDays', v_terms)::text
  );
end $$;

-- An unpaid order for one course and somebody else. It takes the place of any other unpaid order, as a checkout does.
create function app.order_places(
  p_kind text, p_course uuid, p_places integer, p_basis text, p_typed text, p_words text, p_key text, p_fingerprint text, p_hold interval
) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.lock_student();
  v_order uuid := app.earlier_order(p_key, p_fingerprint);
  v_earlier app.orders;
  v_quote jsonb;
  v_line uuid;
  v_until timestamptz(3);
begin
  if v_order is not null then return v_order; end if;
  if p_kind = 'gift' and lower(p_typed) = (select email from identity.users where id = v_person) then
    perform app.refuse_fields(jsonb_build_array(app.field('email', 'INVALID_FORMAT')));
  end if;
  select * into v_earlier from app.orders where person_id = v_person and state = 'awaitingPayment' and subscription_id is null for update;
  if v_earlier.id is not null then
    if v_earlier.held_until > clock_timestamp() and exists (select from app.payments where order_id = v_earlier.id and state = 'processing') then
      raise exception 'the earlier order is being paid' using errcode = 'DS409';
    end if;
    update app.payments set state = 'cancelled', updated_at = clock_timestamp() where order_id = v_earlier.id and state = 'pending';
    update app.orders set version = version + 1, state = case when held_until <= clock_timestamp() then 'expired' else 'cancelled' end where id = v_earlier.id;
  end if;
  v_quote := app.place_quote(p_kind, p_course, p_places);
  if v_quote ->> 'basis' is distinct from p_basis then raise exception 'not what they saw' using errcode = 'DS409'; end if;

  v_until := clock_timestamp() + p_hold;
  insert into app.orders (person_id, first_name, last_name, name_order, email, locale, subtotal_cents, refund_terms, request_key, request_fingerprint, pay_before, held_until, purpose, places)
    select v_person, profiles.first_name, profiles.last_name, profiles.name_order, users.email, users.language, (v_quote ->> 'eachCents')::integer * p_places,
      (v_quote ->> 'refundTerms')::integer, p_key, p_fingerprint, v_until, v_until, p_kind, case p_kind when 'group' then p_places end
    from identity.users join app.profiles on profiles.person_id = users.id where users.id = v_person
    returning id into strict v_order;
  insert into app.order_lines (order_id, position, course_id, course_number, title_en, title_zh, type, artwork, access_days, price_cents)
    values (v_order, 1, p_course, (v_quote ->> 'number')::integer, v_quote -> 'title' ->> 'en', v_quote -> 'title' ->> 'zh-HK', v_quote ->> 'type', v_quote ->> 'artwork',
      (v_quote ->> 'accessDays')::integer, (v_quote ->> 'eachCents')::integer * p_places) returning id into v_line;
  insert into app.order_courses (line_id, course_id, position, title_en, title_zh) values (v_line, p_course, 1, v_quote -> 'title' ->> 'en', v_quote -> 'title' ->> 'zh-HK');
  if p_kind = 'gift' then
    insert into app.course_invitations (order_id, email, typed_email, message) values (v_order, lower(p_typed), p_typed, p_words);
  else
    insert into app.course_groups (kind, name, places, owner_id, contact_email, order_id) select 'group', p_words, p_places, v_person, email, v_order from identity.users where id = v_person;
  end if;
  return v_order;
end $$;

-- The payment arrived. Only this sends a gift, or lets a group invite.
create function app.start_places(p_order app.orders) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_gift app.course_invitations;
begin
  if p_order.purpose = 'gift' then
    update app.course_invitations set sent_at = clock_timestamp(), accept_by = app.today_in_hong_kong() + 60, version = version + 1 where order_id = p_order.id and sent_at is null returning * into strict v_gift;
    -- Whoever deleted their account while it was being paid gets no email.
    if v_gift.email is not null then
      perform app.write_letter('courseWaiting', 'invitation', v_gift.id, v_gift.email, jsonb_build_object('from', 'gift', 'isReminder', false));
    end if;
  elsif p_order.purpose = 'group' then
    update app.course_groups set accept_by = app.today_in_hong_kong() + 180, version = version + 1 where order_id = p_order.id;
  end if;
end $$;

-- Ends what these invitations gave, also for whoever has it now, after it was moved.
create function app.withdraw_given(p_invitations uuid[], p_why text) returns void
  language sql security definer set search_path = ''
  begin atomic
    with recursive given (id) as (
      select access_id from app.invitation_access where invitation_id = any (p_invitations)
      union select moved.id from app.course_access moved join given on moved.from_id = given.id
    )
    update app.course_access set withdrawn_at = clock_timestamp(), ended_by = p_why, version = version + 1 where withdrawn_at is null and id in (select id from given);
  end;

-- All the money of an order went back. An accepted gift ends, and nothing else of that person. Accepted places stay.
create function app.end_places(p_order uuid, p_why text) returns void
  language plpgsql security definer set search_path = ''
as $$
begin
  perform app.withdraw_given(array(select id from app.course_invitations where order_id = p_order), p_why);
  update app.course_invitations set state = 'withdrawn', version = version + 1 where order_id = p_order and state <> 'withdrawn';
  update app.course_groups set ended_at = clock_timestamp(), version = version + 1 where order_id = p_order and ended_at is null;
  update app.course_invitations set state = 'withdrawn', version = version + 1 where state = 'waiting' and group_id = (select id from app.course_groups where order_id = p_order);
end $$;

-- ---- Orders, payments and refunds, as before but for what is for somebody else ----

create or replace function app.check_order_at_end() returns trigger
  language plpgsql security definer set search_path = ''
as $$
declare
  v_row jsonb := to_jsonb(new);
begin
  if tg_table_name = 'course_access' and v_row ->> 'source' <> 'order' then return null; end if;
  -- What a school paid by bank belongs to no order.
  if tg_table_name = 'ledger_entries' and v_row ->> 'order_id' is null then return null; end if;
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
      where lines.order_id = p_order and (v_order.state = 'paid' and v_order.purpose = 'own') <> (access.id is not null)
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

create or replace function app.buy_order(p_payment uuid) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_order app.orders;
  v_payment app.payments;
  v_until timestamptz;
  v_id uuid;
  v_now timestamptz(3) := clock_timestamp();
  v_issuer jsonb := nullif(current_setting('app.receipt_issuer', true), '')::jsonb;
begin
  -- Nothing is saved then. The company sends its message again, and our server logs an error each time.
  if v_issuer is null then raise exception 'no receipt details' using errcode = 'DS503'; end if;
  update app.payments set buys_order = true, updated_at = v_now,
      review_ended_at = case when review_reason is not null then v_now end
    where id = p_payment returning * into v_payment;
  v_id := v_payment.order_id;
  update app.orders set state = 'paid', paid_at = v_now, version = version + 1 where id = v_id and state <> 'paid'
    returning * into v_order;
  if not found then raise exception 'no such order, or already paid' using errcode = 'DS409'; end if;
  v_until := app.start_period(v_payment);
  -- Whoever pays for somebody else gets no access.
  if v_order.purpose <> 'own' then perform app.start_places(v_order); end if;
  insert into app.course_access (person_id, course_id, line_id, starts_at, ends_at)
    select v_order.person_id, courses.course_id, lines.id, start.at, coalesce(v_until, start.at + lines.access_days * interval '24 hours')
    from app.order_lines lines
    join app.order_courses courses on courses.line_id = lines.id
    cross join lateral (select greatest(v_now, courses.starts_at) as at) start
    where lines.order_id = v_id and v_order.purpose = 'own';
  -- A page for another try at the same order must not be paid as well.
  update app.payments set state = 'cancelled', updated_at = v_now where order_id = v_id and state = 'pending';
  delete from app.cart_items where person_id = v_order.person_id and list = 'items' and v_order.purpose = 'own'
    and course_id in (select course_id from app.order_lines where order_id = v_id);
  delete from app.cart_coupons where person_id = v_order.person_id and code = v_order.coupon_code;
  insert into app.receipts (number, order_id, payment_id, issued_at, issuer)
    values (app.new_number('R'), v_id, p_payment, v_now, v_issuer);
  insert into app.notifications (person_id, kind, order_id, cause_id) values (v_order.person_id, 'orderPaid', v_id, p_payment);
  insert into app.outbox (kind, payment_id) values ('orderPaid', p_payment);
end $$;

create or replace function app.can_give(p_order uuid) returns text
  language sql stable security definer set search_path = ''
  begin atomic
    select case
      when exists (select from app.orders join app.subscriptions on subscriptions.id = orders.subscription_id where orders.id = p_order and subscriptions.ended_at is not null) then 'orderEnded'
      when exists (select from app.orders where id = p_order and (subscription_id is not null or purpose <> 'own')) then null
      when exists (
        select from app.order_lines lines join app.orders on orders.id = lines.order_id
        where lines.order_id = p_order and not exists (
          select from app.order_courses courses
          where courses.line_id = lines.id and not app.owns_course(orders.person_id, courses.course_id)
        )
      ) then 'alreadyOwned'
      when exists (
        select from app.order_courses courses join app.order_lines lines on lines.id = courses.line_id
        where lines.order_id = p_order and courses.batch_id is not null and app.places_left(courses.batch_id, p_order) <= 0
      ) then 'placeGone'
    end;
  end;

create or replace function app.start_payment(p_order uuid, p_provider text, p_closes_early interval, p_least interval) returns jsonb
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.lock_student();
  v_order app.orders;
  v_payment app.payments;
begin
  select * into v_order from app.orders where id = p_order and person_id = v_person for update;
  if not found then raise exception 'no such order' using errcode = 'DS404'; end if;
  select * into v_payment from app.payments where order_id = p_order and state in ('pending', 'processing') for update;
  -- Our server is asking for this money by itself.
  if v_payment.id in (select payment_id from app.subscription_charges) then raise exception 'it is being charged' using errcode = 'DS409'; end if;
  if app.order_state(v_order.state, v_order.held_until) <> 'awaitingPayment' or v_payment.state = 'processing'
    or v_payment.closes_at <= clock_timestamp() or (v_payment.id is null and v_order.pay_before < clock_timestamp() + p_least) then
    raise exception 'it cannot be paid now' using errcode = 'DS409';
  end if;
  -- A pause that is being saved is waited for, so that nothing starts after it.
  perform from app.launch for share;
  if not app.may_buy(v_person, app.order_courses_of(p_order), case when v_order.subscription_id is not null then 'subscription' when v_order.purpose = 'own' then 'course' else v_order.purpose end) then
    raise exception 'not for sale at this stage' using errcode = 'DS503';
  end if;
  if v_payment.id is null then
    insert into app.payments (order_id, provider, amount_cents, closes_at)
      values (p_order, p_provider, v_order.total_cents, v_order.pay_before - p_closes_early) returning * into v_payment;
  end if;
  return jsonb_build_object(
    'paymentId', v_payment.id, 'orderId', v_order.id, 'orderNumber', v_order.number, 'amountCents', v_payment.amount_cents,
    'currency', v_payment.currency, 'locale', v_order.locale, 'closesAt', v_payment.closes_at, 'url', v_payment.page_url,
    'renews', v_order.subscription_id is not null
  );
end $$;

create or replace function app.end_access(p_line uuid) returns void
  language sql security definer set search_path = ''
  begin atomic
    update app.course_access set withdrawn_at = clock_timestamp(), ended_by = 'refund', version = version + 1 where line_id = p_line and withdrawn_at is null;
    select app.end_places((select order_id from app.order_lines where id = p_line), 'refund');
  end;

create or replace function app.lose_dispute(p_dispute uuid) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_now timestamptz(3) := clock_timestamp();
  v_payment app.payments;
begin
  perform app.write_loss(p_dispute);
  select payments.* into v_payment from app.payments join app.disputes on disputes.payment_id = payments.id where disputes.id = p_dispute;
  if v_payment.buys_order then
    -- Also for whoever has it now, after it was moved.
    update app.course_access set withdrawn_at = v_now, ended_by = 'dispute', version = version + 1
      where withdrawn_at is null and line_id in (select id from app.order_lines where order_id = v_payment.order_id);
    perform app.end_places(v_payment.order_id, 'dispute');
  elsif v_payment.review_reason is not null and v_payment.review_ended_at is null then
    -- Nothing is left to decide about.
    update app.payments set review_ended_at = v_now, updated_at = v_now where id = v_payment.id;
    update app.orders set state = 'cancelled' where id = v_payment.order_id and state = 'underReview' and not exists (
      select from app.payments where order_id = v_payment.order_id and review_reason is not null and review_ended_at is null
    );
  end if;
end $$;

-- An order for somebody else gives its buyer nothing, and that is right.
create or replace function app.lacks_access(p_order uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select exists (select from app.order_lines lines join app.orders on orders.id = lines.order_id where orders.id = p_order and orders.purpose = 'own' and not exists (select from app.course_access access where access.line_id = lines.id));
  end;

-- For a gift, how whoever accepted it used it since. For places of a group, nothing, because they belong to many.
create or replace function app.refund_usage(p_refund uuid) returns jsonb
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
      select courses.course_id, courses.title_en, courses.title_zh, case orders.purpose when 'own' then orders.person_id else gifts.person_id end as person_id,
        case orders.purpose when 'own' then orders.paid_at else gifts.answered_at end as paid_at,
        (lines.position, courses.position) as place
      from app.refund_lines parts
      join app.order_lines lines on lines.id = parts.line_id
      join app.order_courses courses on courses.line_id = lines.id
      join app.orders on orders.id = lines.order_id
      left join app.course_invitations gifts on gifts.order_id = orders.id and gifts.answered_at is not null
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

-- As before. For a gift it is about whoever accepted it, and for places of a group about nobody.
create or replace function app.dispute_facts(p_payment uuid) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    with known as (select orders.id, case orders.purpose when 'own' then orders.person_id else gifts.person_id end as person_id, orders.created_at, payments.paid_at, gifts.id as gift_id from app.payments join app.orders on orders.id = payments.order_id left join app.course_invitations gifts on gifts.order_id = orders.id where payments.id = p_payment),
      given as (select distinct courses.course_id from app.order_courses courses join app.order_lines lines on lines.id = courses.line_id where lines.order_id = (select id from known))
    select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'value', value) order by place) filter (where value is not null), '[]') from (
      select 1, 'orderedAt', (select app.iso(created_at) from known)
      union all select 2, 'paidAt', (select app.iso(paid_at) from known)
      union all select 3, 'accessFrom', (select app.iso(min(access.starts_at)) from app.course_access access left join app.order_lines lines on lines.id = access.line_id where lines.order_id = (select id from known) and access.source = 'order' or access.id in (select access_id from app.invitation_access where invitation_id = (select gift_id from known)))
      union all select 4, 'lessonsOpened', (select count(*)::text from app.lesson_progress where person_id = (select person_id from known) and course_id in (select course_id from given))
      union all select 5, 'watchedPercent', (
        select app.percent_of((select coalesce(sum(days.seconds), 0)::integer from app.watched_days days where days.person_id = (select person_id from known) and days.course_id in (select course_id from given)), sum(videos.seconds)::integer)::text
        from app.videos where videos.course_id in (select course_id from given) and not videos.archived having sum(videos.seconds) > 0)
      union all select 6, 'refundedCents', (select coalesce(-sum(amount_cents), 0)::text from app.ledger_entries where payment_id = p_payment and kind = 'refund')
    ) facts (place, kind, value) where app.holds('finance');
  end;

create or replace view app.my_orders with (security_barrier) as
  select id, number, version, app.order_state(state, held_until) as state, locale, currency, subtotal_cents, discount_cents,
    total_cents, coupon_code, created_at, pay_before, held_until, paid_at,
    (
      select coalesce(sum(parts.amount_cents), 0)::integer from app.refund_lines parts join app.refunds on refunds.id = parts.refund_id
      where refunds.order_id = orders.id and refunds.state = 'refunded'
    ) as refunded_cents,
    purpose, places
  from app.orders where person_id = (select app.current_person());

create or replace view app.managed_orders with (security_barrier) as
  select id, number, version, person_id, app.order_state(state, held_until) as state, first_name, last_name, name_order, email,
    currency, subtotal_cents, discount_cents, total_cents, coupon_code, created_at, paid_at,
    (
      select coalesce(sum(parts.amount_cents), 0)::integer from app.refund_lines parts join app.refunds on refunds.id = parts.refund_id
      where refunds.order_id = orders.id and refunds.state = 'refunded'
    ) as refunded_cents,
    (
      select method from app.payments where order_id = orders.id and method is not null order by buys_order desc, created_at desc, id desc limit 1
    ) as method,
    exists (
      select from app.payments join app.disputes on disputes.payment_id = payments.id
      where payments.order_id = orders.id and outcome is distinct from 'won'
    ) as is_disputed,
    exists (select from app.payments where order_id = orders.id and review_reason is not null and review_ended_at is null) as needs_review,
    purpose, places
  from app.orders where (select app.views_payments());

-- ---- What people see ----

create function app.list_gifts() returns table (id uuid, version integer, course jsonb, email text, state text, "order" jsonb, total_cents integer, accept_by text, created_at timestamptz, can_cancel boolean)
  language sql stable security definer set search_path = ''
  begin atomic
    select gifts.id, gifts.version, jsonb_build_object('id', lines.course_id, 'title', jsonb_build_object('en', lines.title_en, 'zh-HK', lines.title_zh)), gifts.typed_email, now.state,
      jsonb_build_object('id', orders.id, 'number', orders.number), orders.total_cents, coalesce(gifts.accept_by, app.day_in_hong_kong(orders.created_at) + 60)::text, gifts.created_at,
      now.state in ('waiting', 'declined', 'expired')
    from app.course_invitations gifts join app.orders on orders.id = gifts.order_id join app.order_lines lines on lines.order_id = orders.id
    cross join lateral (
      select case
        when gifts.sent_at is null then case when app.order_state(orders.state, orders.held_until) in ('awaitingPayment', 'underReview') then 'awaitingPayment' else 'cancelled' end
        -- A refund that staff started is shown like in the order, once it is on its way.
        when gifts.state = 'withdrawn' or gifts.state <> 'accepted' and app.has_open_refund(lines.id) then 'cancelled'
        when gifts.state = 'waiting' and gifts.accept_by < app.today_in_hong_kong() then 'expired'
        else gifts.state end as state
    ) now
    where orders.person_id = app.current_person();
  end;

create function app.group_courses(p_group app.course_groups) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    select coalesce(
      (select jsonb_agg(jsonb_build_object('id', course_id, 'title', app.course_title(course_id)) order by position) from app.licence_courses where group_id = p_group.id),
      (select jsonb_agg(jsonb_build_object('id', course_id, 'title', jsonb_build_object('en', title_en, 'zh-HK', title_zh))) from app.order_lines where order_id = p_group.order_id));
  end;

-- What waits for the current person's verified email, and what they answered.
create function app.list_invitations() returns table (id uuid, version integer, kind text, "from" text, message text, courses jsonb, access_days integer, ends_on text, accept_by text, state text, already_has_it boolean, sent_at timestamptz)
  language sql stable security definer set search_path = ''
  begin atomic
    select known.id, known.version, coalesce(groups.kind, 'gift'),
      coalesce(groups.name, btrim(case givers.name_order when 'lastNameFirst' then concat_ws(' ', givers.last_name, givers.first_name) else concat_ws(' ', givers.first_name, givers.last_name) end)),
      known.message, given.courses, lines.access_days, groups.ends_on::text, known.accept_by::text, app.invitation_state(known),
      exists (select from jsonb_array_elements(given.courses) course where app.owns_course(app.current_person(), (course ->> 'id')::uuid)), known.sent_at
    from app.course_invitations known
    left join app.course_groups groups on groups.id = known.group_id
    left join app.orders givers on givers.id = known.order_id
    left join app.order_lines lines on lines.order_id = coalesce(known.order_id, groups.order_id)
    cross join lateral (
      select coalesce(app.group_courses(groups), jsonb_build_array(jsonb_build_object('id', lines.course_id, 'title', jsonb_build_object('en', lines.title_en, 'zh-HK', lines.title_zh)))) as courses
    ) given
    where known.sent_at is not null and (known.person_id = app.current_person() or known.person_id is null and known.email = app.own_email());
  end;

-- Granted to nobody.
create function app.show_groups(p_ids uuid[]) returns table (
  id uuid, version integer, kind text, name text, courses jsonb, places integer, used integer, state text, starts_on text, ends_on text, accept_by text, total_cents double precision,
  created_at timestamptz, can_invite boolean, contact_name text, contact_email text, agreement text
)
  language sql stable security definer set search_path = ''
  begin atomic
    select groups.id, groups.version, groups.kind, groups.name, app.group_courses(groups), groups.places, app.places_used(groups.id), now.state, groups.starts_on::text, groups.ends_on::text,
      coalesce(groups.accept_by, groups.ends_on)::text, coalesce(orders.total_cents, (select sum(cents) from app.licence_courses where group_id = groups.id))::double precision, groups.created_at, now.state = 'active',
      case groups.kind when 'group' then btrim(case orders.name_order when 'lastNameFirst' then concat_ws(' ', orders.last_name, orders.first_name) else concat_ws(' ', orders.first_name, orders.last_name) end)
        else app.shown_name(groups.owner_id) end, groups.contact_email, groups.agreement
    from app.course_groups groups left join app.orders on orders.id = groups.order_id cross join lateral (select app.group_state(groups) as state) now where groups.id = any (p_ids);
  end;

create function app.list_groups() returns table (
  id uuid, version integer, kind text, name text, courses jsonb, places integer, used integer, state text, starts_on text, ends_on text, accept_by text, total_cents double precision, created_at timestamptz, can_invite boolean
)
  language sql stable security definer set search_path = ''
  begin atomic
    select id, version, kind, name, courses, places, used, state, starts_on, ends_on, accept_by, total_cents, created_at, can_invite
    from app.show_groups(array(select groups.id from app.course_groups groups where app.runs_group(groups)));
  end;

create function app.list_members(p_group uuid) returns table (id uuid, version integer, email text, state text, invited_at timestamptz, can_remove boolean)
  language sql stable security definer set search_path = ''
  begin atomic
    select known.id, known.version, known.typed_email, now.state, known.sent_at, now.state = 'waiting'
    from app.course_groups groups join app.course_invitations known on known.group_id = groups.id cross join lateral (select app.invitation_state(known) as state) now
    where groups.id = p_group and app.runs_group(groups);
  end;

create function app.list_managed_groups() returns table (
  id uuid, version integer, kind text, name text, courses jsonb, places integer, used integer, state text, starts_on text, ends_on text, accept_by text, total_cents double precision,
  created_at timestamptz, can_invite boolean, contact_name text, contact_email text, agreement text, actions text[]
)
  language sql stable security definer set search_path = ''
  begin atomic
    select shown.*, array(
      select action from (values ('confirmPayment', 1), ('end', 2)) possible (action, place)
      where case action when 'confirmPayment' then shown.kind = 'school' and shown.state = 'awaitingPayment' else shown.state = 'active' or shown.kind = 'school' and shown.state = 'awaitingPayment' end order by place
    )
    from app.show_groups(array(select groups.id from app.course_groups groups where app.manages_subscriptions())) shown;
  end;

-- ---- Taking back a gift, and answering ----

-- Asks for the refund as in S04, and Finance decides. From this moment nobody can accept it.
create function app.cancel_gift(p_gift uuid, p_version integer) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.lock_student();
  v_gift app.course_invitations;
  v_refund uuid;
begin
  select gifts.* into v_gift from app.course_invitations gifts join app.orders on orders.id = gifts.order_id where gifts.id = p_gift and orders.person_id = v_person;
  if not found then raise exception 'no such gift' using errcode = 'DS404'; end if;
  perform app.lock_purchase(v_gift.order_id);
  select * into v_gift from app.course_invitations where id = p_gift for update;
  if v_gift.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  if v_gift.sent_at is null or v_gift.state not in ('waiting', 'declined') then raise exception 'not possible now' using errcode = 'DS403'; end if;
  -- Also while staff are paying it back already.
  if app.is_gift_held(v_gift.order_id) then raise exception 'it is on its way back' using errcode = 'DS409'; end if;
  insert into app.refunds (order_id, payment_id, state, reason) select order_id, id, 'requested', 'changedMind' from app.payments where order_id = v_gift.order_id and buys_order returning id into strict v_refund;
  insert into app.refund_lines (refund_id, line_id) select v_refund, id from app.order_lines where order_id = v_gift.order_id;
  insert into app.refund_history (refund_id, action, person_id) values (v_refund, 'request', v_person);
  update app.course_invitations set version = version + 1 where id = p_gift;
end $$;

-- For whoever gave it. An email too, unless it was accepted, because only then nothing is left to do.
create function app.tell_giver(p_gift app.course_invitations, p_answer text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_notice uuid;
begin
  insert into app.notifications (person_id, kind, detail, cause_id)
    select orders.person_id, 'giftAnswered', jsonb_build_object('answer', p_answer, 'title', jsonb_build_object('en', lines.title_en, 'zh-HK', lines.title_zh)), p_gift.id
    from app.orders join app.order_lines lines on lines.order_id = orders.id where orders.id = p_gift.order_id
    on conflict do nothing returning id into v_notice;
  if v_notice is not null and p_answer <> 'accepted' then insert into app.outbox (kind, notification_id) values ('giftAnswered', v_notice); end if;
end $$;

-- The same answer again changes nothing.
create function app.answer_invitation(p_invitation uuid, p_version integer, p_accepts boolean, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.lock_student();
  v_known app.course_invitations;
  v_group app.course_groups;
  v_course record;
  v_access uuid;
begin
  -- An account that is being deleted has ended this first.
  perform from identity.users where id = v_person for share;
  if not exists (select from app.list_invitations() where id = p_invitation) then raise exception 'nothing waits' using errcode = 'DS404'; end if;
  select * into v_known from app.course_invitations where id = p_invitation;
  -- A refund, or an end by staff, goes first or waits.
  perform from app.orders where id = v_known.order_id for update;
  select * into v_group from app.course_groups where id = v_known.group_id for update;
  select * into v_known from app.course_invitations where id = p_invitation for update;
  if v_known.state = (case when p_accepts then 'accepted' else 'declined' end) then return; end if;
  if v_known.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  if app.invitation_state(v_known) <> 'waiting' or v_group.id is not null and app.group_state(v_group) <> 'active' then raise exception 'too late' using errcode = 'DS403'; end if;
  if p_accepts then
    -- Whoever gave it cannot take it, not even with another email.
    if exists (select from app.orders where id = v_known.order_id and person_id = v_person) then raise exception 'their own gift' using errcode = 'DS403'; end if;
    for v_course in
      select courses.course_id, greatest(clock_timestamp(), app.start_of_day(v_group.starts_on)) as starts_at, app.start_of_day(v_group.ends_on + 1) as ends_at from app.licence_courses courses where courses.group_id = v_group.id
      union all
      -- The new days start when the present ones end.
      select lines.course_id, start.at, start.at + lines.access_days * interval '24 hours' from app.order_lines lines
        cross join lateral (select greatest(clock_timestamp(), max(ends_at)) as at from app.course_access where person_id = v_person and course_id = lines.course_id and withdrawn_at is null) start
        where lines.order_id = coalesce(v_known.order_id, v_group.order_id)
    loop
      insert into app.course_access (person_id, course_id, source, starts_at, ends_at) values (v_person, v_course.course_id, case when v_group.id is null then 'gift' else 'group' end, v_course.starts_at, v_course.ends_at) returning id into v_access;
      insert into app.invitation_access (invitation_id, course_id, access_id) values (p_invitation, v_course.course_id, v_access);
    end loop;
  end if;
  update app.course_invitations set state = case when p_accepts then 'accepted' else 'declined' end, version = version + 1, person_id = v_person, answered_at = clock_timestamp() where id = p_invitation returning * into v_known;
  if v_known.order_id is not null then perform app.tell_giver(v_known, v_known.state); end if;
  insert into app.audit_events (action, actor_id, subject_id, record_id, request_id) values (case when p_accepts then 'account.invitationAccepted' else 'account.invitationDeclined' end, v_person, v_person, p_invitation, p_request);
end $$;

-- ---- Whoever looks after places ----

-- Locks the group. An error unless the current person looks after it and has seen it as it is now.
create function app.take_group(p_group uuid) returns app.course_groups
  language plpgsql security definer set search_path = ''
as $$
declare
  v_group app.course_groups;
begin
  if not app.holds('student') then raise exception 'not a student' using errcode = 'DS403'; end if;
  select * into v_group from app.course_groups where id = p_group for update;
  if not found or not app.runs_group(v_group) then raise exception 'no such group' using errcode = 'DS404'; end if;
  -- From now on it is theirs, whatever becomes of their email.
  update app.course_groups set owner_id = app.current_person() where id = p_group and owner_id is null;
  return v_group;
end $$;

-- All or none. Whoever has a place, or an invitation that still holds one, is left as they are.
create function app.invite_members(p_group uuid, p_version integer, p_emails text[]) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_group app.course_groups := app.take_group(p_group);
  v_new text[];
  v_free integer;
  v_invited record;
begin
  if v_group.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  if app.group_state(v_group) <> 'active' then raise exception 'not possible now' using errcode = 'DS403'; end if;
  v_new := array(select typed from unnest(p_emails) typed where not exists (
    select from app.course_invitations known where known.group_id = p_group and known.email = lower(typed) and (known.state = 'accepted' or known.state = 'waiting' and known.accept_by >= app.today_in_hong_kong())
  ));
  if cardinality(v_new) = 0 then return; end if;
  v_free := v_group.places - app.places_used(p_group);
  if cardinality(v_new) > v_free then
    perform app.refuse_fields(jsonb_build_array(app.field('emails', 'OUT_OF_RANGE') || jsonb_build_object('min', least(1, v_free), 'max', v_free)));
  end if;
  for v_invited in
    insert into app.course_invitations as known (group_id, email, typed_email, sent_at, accept_by)
      select p_group, lower(typed), typed, clock_timestamp(), least(app.today_in_hong_kong() + 30, v_group.accept_by, v_group.ends_on) from unnest(v_new) typed
      on conflict (group_id, email) do update set version = known.version + 1, typed_email = excluded.typed_email, state = 'waiting', sent_at = excluded.sent_at, accept_by = excluded.accept_by,
        person_id = null, answered_at = null, told_at = null
      returning id, email
  loop
    perform app.write_letter('courseWaiting', 'invitation', v_invited.id, v_invited.email, jsonb_build_object('from', v_group.kind, 'isReminder', false));
  end loop;
  update app.course_groups set version = version + 1 where id = p_group;
end $$;

-- Taking it back again changes nothing. A place that somebody accepted stays with them.
create function app.remove_member(p_group uuid, p_member uuid, p_version integer) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_group app.course_groups := app.take_group(p_group);
  v_known app.course_invitations;
begin
  select * into v_known from app.course_invitations where id = p_member and group_id = v_group.id for update;
  if not found then raise exception 'no such place' using errcode = 'DS404'; end if;
  if v_known.state = 'withdrawn' then return; end if;
  if v_known.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  if app.invitation_state(v_known) <> 'waiting' then raise exception 'nothing to take back' using errcode = 'DS403'; end if;
  update app.course_invitations set state = 'withdrawn', version = version + 1 where id = p_member;
  update app.course_groups set version = version + 1 where id = p_group;
end $$;

-- ---- Licences for schools, by staff ----

create function app.add_licence(p_licence jsonb, p_proved boolean, p_request text) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not app.manages_subscriptions() then raise exception 'not allowed' using errcode = 'DS403'; end if;
  if not p_proved then raise exception 'needs proof' using errcode = 'DS401'; end if;
  if (p_licence ->> 'endsOn')::date < app.today_in_hong_kong() then perform app.refuse_fields(jsonb_build_array(app.field('endsOn', 'INVALID_FORMAT'))); end if;
  if exists (
    select from jsonb_array_elements(p_licence -> 'courses') sent left join app.public_courses courses on courses.id = (sent ->> 'courseId')::uuid
    where courses.id is null or courses.type = 'bundle' or app.has_batches(courses.id) or app.course_enrolment(courses.id, true) <> 'open'
  ) then raise exception 'not a course to give' using errcode = 'DS403'; end if;
  insert into app.course_groups (kind, name, places, contact_email, starts_on, ends_on, agreement, reason, created_by)
    values ('school', p_licence ->> 'name', (p_licence ->> 'places')::integer, lower(p_licence ->> 'contactEmail'), (p_licence ->> 'startsOn')::date, (p_licence ->> 'endsOn')::date, p_licence ->> 'agreement', p_licence ->> 'reason', app.current_person())
    returning id into v_id;
  insert into app.licence_courses (group_id, course_id, position, cents)
    select v_id, (sent ->> 'courseId')::uuid, place, (sent ->> 'cents')::integer from jsonb_array_elements(p_licence -> 'courses') with ordinality list (sent, place);
  insert into app.audit_events (action, actor_id, record_id, reason, request_id) values ('commerce.licenceAdded', app.current_person(), v_id, p_licence ->> 'reason', p_request);
  return v_id;
end $$;

-- What a school paid by bank, one entry for each course. It belongs to no order.
alter table app.ledger_entries
  alter column order_id drop not null,
  alter column payment_id drop not null,
  add column licence_id uuid,
  add column licence_course_id uuid,
  add foreign key (licence_id, licence_course_id) references app.licence_courses (group_id, course_id),
  add constraint ledger_entries_origin_check check (
    case when licence_id is null then num_nulls(order_id, payment_id) = 0 and licence_course_id is null
      else num_nonnulls(order_id, payment_id, refund_id, dispute_id) = 0 and licence_course_id is not null and kind = 'payment' and currency = 'HKD' and reference is not null end
  );
create unique index on app.ledger_entries (licence_id, licence_course_id) where licence_id is not null;
create or replace function app.check_ledger_entry() returns trigger
  language plpgsql security definer set search_path = ''
as $$
declare
  v_payment app.payments;
begin
  if new.licence_id is not null then
    if new.amount_cents is distinct from (select cents from app.licence_courses where group_id = new.licence_id and course_id = new.licence_course_id) then
      raise exception 'not what was agreed' using errcode = '23514';
    end if;
    return new;
  end if;
  -- Two entries for one payment take turns. The sum below is a statement of its own, so it sees the first one.
  select * into v_payment from app.payments where id = new.payment_id for update;
  if new.currency is distinct from v_payment.received_currency
    or (new.kind = 'payment' and new.amount_cents is distinct from v_payment.received_cents)
    or new.amount_cents + coalesce((select sum(amount_cents) from app.ledger_entries where payment_id = new.payment_id), 0) < 0 then
    raise exception 'the ledger would not add up' using errcode = '23514';
  end if;
  return new;
end $$;

create function app.act_on_group(p_group uuid, p_action text, p_version integer, p_paid_on date, p_reference text, p_reason text, p_proved boolean, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_group app.course_groups;
  v_owner uuid;
  v_owners uuid[];
  v_at timestamptz(3);
  v_now timestamptz(3) := clock_timestamp();
begin
  if not app.manages_subscriptions() then raise exception 'not allowed' using errcode = 'DS403'; end if;
  select * into v_group from app.course_groups where id = p_group;
  if not found then raise exception 'no such group' using errcode = 'DS404'; end if;
  if app.runs_group(v_group) then raise exception 'their own group' using errcode = 'DS403'; end if;
  if not p_proved then raise exception 'needs proof' using errcode = 'DS401'; end if;
  -- The month of a tutor who is being paid is not changed at the same moment.
  v_owners := array(select distinct owner_id from app.course_owners where owner_id is not null and course_id in (select course_id from app.licence_courses where group_id = p_group) order by 1);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('earnings:' || tutor, 0)) from unnest(v_owners) tutor;
  select * into v_group from app.course_groups where id = p_group for update;
  if v_group.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  if not exists (select from app.list_managed_groups() where id = p_group and p_action = any (actions)) then raise exception 'not possible now' using errcode = 'DS403'; end if;

  if p_action = 'confirmPayment' then
    if p_paid_on > app.today_in_hong_kong() then perform app.refuse_fields(jsonb_build_array(app.field('paidOn', 'INVALID_FORMAT'))); end if;
    -- On the day it was paid. If what a tutor gets for that month is settled already, it counts today, so that it is not lost.
    v_at := case when exists (select from app.approved_earnings where tutor_id = any (v_owners) and month = to_char(p_paid_on, 'YYYY-MM')) then v_now else least(app.start_of_day(p_paid_on) + interval '12 hours', v_now) end;
    insert into app.ledger_entries (recorded_at, kind, currency, amount_cents, reference, licence_id, licence_course_id)
      select v_at, 'payment', 'HKD', cents, p_reference, group_id, course_id from app.licence_courses where group_id = p_group and cents > 0;
    select users.id into v_owner from identity.users where users.email = v_group.contact_email and users.email_verified and exists (select from app.workspace_access where person_id = users.id and workspace = 'student');
    update app.course_groups set paid_on = p_paid_on, confirmed_at = v_now, owner_id = coalesce(owner_id, v_owner), version = version + 1 where id = p_group;
    perform app.write_letter('courseWaiting', 'group', p_group, v_group.contact_email, jsonb_build_object('from', 'school', 'isReminder', false));
    if v_owner is not null then insert into app.notifications (person_id, kind, detail, cause_id) values (v_owner, 'courseWaiting', '{"from": "school"}', gen_random_uuid()); end if;
  else
    update app.course_groups set ended_at = v_now, version = version + 1 where id = p_group;
    if v_group.kind = 'school' then perform app.withdraw_given(array(select id from app.course_invitations where group_id = p_group), 'group'); end if;
    update app.course_invitations set state = 'withdrawn', version = version + 1 where group_id = p_group and state = 'waiting';
  end if;
  insert into app.audit_events (action, actor_id, subject_id, record_id, reason, request_id)
    values (case p_action when 'confirmPayment' then 'commerce.licencePaid' else 'commerce.groupEnded' end, app.current_person(), v_group.owner_id, p_group, p_reason, p_request);
end $$;

-- ---- Money ----

create or replace function app.money_parts(p_from timestamptz, p_to timestamptz) returns table (
  entry_id uuid, recorded_at timestamptz, kind text, order_id uuid, payment_id uuid, sold_at timestamptz, method text, course_id uuid,
  sales_cents integer, discount_cents integer, refunded_cents integer, disputed_cents integer, other_cents integer, fee_cents integer, is_settled boolean
)
  language sql stable security definer set search_path = ''
  begin atomic
    with entries as (
      select ledger.id, ledger.recorded_at, ledger.kind, ledger.order_id, ledger.payment_id, ledger.refund_id, ledger.amount_cents, payments.method, payments.buys_order, payments.paid_at, settled.fee_cents
      from app.ledger_entries ledger join app.payments on payments.id = ledger.payment_id
      left join (select lines.entry_id, lines.fee_cents from app.settlement_lines lines join app.settlements on settlements.id = lines.settlement_id where settlements.accepted_at is not null) settled on settled.entry_id = ledger.id
      where ledger.recorded_at >= p_from and ledger.recorded_at < p_to and ledger.currency = 'HKD'
    ), amounts as (
      select entries.id, lines.id as line_id, lines.position, lines.price_cents as sales, lines.discount_cents as discount, 0 as refunded, 0 as disputed
        from entries join app.order_lines lines on lines.order_id = entries.order_id where entries.kind = 'payment' and entries.buys_order
      union all select entries.id, lines.id, lines.position, 0, 0, parts.amount_cents, 0
        from entries join app.refund_lines parts on parts.refund_id = entries.refund_id join app.order_lines lines on lines.id = parts.line_id where parts.amount_cents is not null
      union all select entries.id, lines.id, lines.position, 0, 0, 0, parts.amount_cents
        from entries join app.dispute_lines parts on parts.entry_id = entries.id join app.order_lines lines on lines.id = parts.line_id
    ), weights as (
      -- Courses that had no price count alike.
      select shares.line_id, shares.course_id, courses.position, case when sum(shares.weight) over (partition by shares.line_id) = 0 then 1 else shares.weight end as weight
      from app.course_shares shares join app.order_courses courses using (line_id, course_id) where shares.line_id in (select line_id from amounts)
    ), placed as (
      select amounts.*, weights.course_id, weights.position as course_position, weights.weight,
        sum(weights.weight) over (partition by amounts.id, amounts.line_id order by weights.position) as until, sum(weights.weight) over (partition by amounts.id, amounts.line_id) as whole
      from amounts join weights using (line_id)
    ), shared as (
      select id, position, course_position, course_id, app.share_of(sales, until - weight, until, whole) as sales, app.share_of(discount, until - weight, until, whole) as discount,
        app.share_of(refunded, until - weight, until, whole) as refunded, app.share_of(disputed, until - weight, until, whole) as disputed
      from placed
    ), summed as (
      -- For the fee, by what each part paid.
      select shared.*, sales - discount + refunded + disputed as size, sum(sales - discount + refunded + disputed) over (partition by id order by position, course_position) as until,
        sum(sales - discount + refunded + disputed) over (partition by id) as whole
      from shared
    )
    select entries.id, entries.recorded_at, entries.kind, entries.order_id, entries.payment_id, entries.paid_at, entries.method, summed.course_id,
      coalesce(summed.sales, 0), coalesce(summed.discount, 0), coalesce(summed.refunded, 0), coalesce(summed.disputed, 0), case when summed.id is null then entries.amount_cents else 0 end,
      case when summed.whole > 0 then app.share_of(entries.fee_cents, summed.until - summed.size, summed.until, summed.whole) else entries.fee_cents end, entries.fee_cents is not null
    from entries left join summed on summed.id = entries.id
    union all
    -- What a school paid by bank. No company took a fee, and there is nothing to compare it with.
    select id, recorded_at, kind, null, null, recorded_at, null, licence_course_id, amount_cents, 0, 0, 0, 0, 0, true from app.ledger_entries where licence_id is not null and recorded_at >= p_from and recorded_at < p_to;
  end;

-- As before. The bank's own money was never part of a statement of the payment company.
create or replace function app.finance_report(p_from date, p_to date) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    with parts as materialized (
      select *, app.day_in_hong_kong(recorded_at) as day from app.money_parts(app.start_of_day(p_from), app.start_of_day(p_to + 1))
    ), sums as (
      select grouping(day, course_id, method) as level, day, course_id, method, jsonb_build_object(
          'orders', count(distinct order_id) filter (where sales_cents > 0),
          'salesCents', coalesce(sum(sales_cents), 0), 'discountCents', coalesce(sum(discount_cents), 0), 'refundedCents', coalesce(sum(refunded_cents), 0),
          'disputedCents', coalesce(sum(disputed_cents), 0), 'otherCents', coalesce(sum(other_cents), 0), 'feesCents', sum(fee_cents),
          'netCents', coalesce(sum(sales_cents - discount_cents - refunded_cents - disputed_cents + other_cents - coalesce(fee_cents, 0)), 0)
        ) as money, sum(sales_cents) as sales
      from parts group by grouping sets ((), (day), (course_id), (method))
    ), nothing as (
      select jsonb_build_object('orders', 0, 'salesCents', 0, 'discountCents', 0, 'refundedCents', 0, 'disputedCents', 0, 'otherCents', 0, 'feesCents', null, 'netCents', 0) as money
    )
    select jsonb_build_object(
      'total', (select money from sums where level = 7),
      'unsettledCents', (select coalesce(sum(ledger.amount_cents), 0) from app.ledger_entries ledger where ledger.currency = 'HKD' and ledger.licence_id is null and not exists (
        select from app.settlement_lines lines join app.settlements on settlements.id = lines.settlement_id where lines.entry_id = ledger.id and settlements.accepted_at is not null)),
      'days', (select jsonb_agg(jsonb_build_object('day', days.day::date::text) || coalesce(sums.money, nothing.money) order by days.day)
        from generate_series(p_from::timestamp, p_to::timestamp, '1 day') days (day) cross join nothing left join sums on sums.level = 3 and sums.day = days.day::date),
      'courses', (select coalesce(jsonb_agg(jsonb_build_object('courseId', best.course_id, 'title', app.course_title(best.course_id)) || best.money order by best.sales desc, best.course_id), '[]')
        from (select * from sums where level = 5 and course_id is not null order by sales desc, course_id limit 300) best),
      'methods', (select coalesce(jsonb_agg(jsonb_build_object('method', method) || money order by method), '[]') from sums where level = 6 and method is not null)
    ) where app.holds('finance');
  end;

create or replace function app.export_money(p_from date, p_to date) returns table (
  entry_id uuid, recorded_at timestamptz, kind text, order_id uuid, order_number text, payment text, method text, course_id uuid, title jsonb,
  sales_cents integer, discount_cents integer, refunded_cents integer, disputed_cents integer, other_cents integer, fee_cents integer, net_cents integer
)
  language sql stable security definer set search_path = ''
  begin atomic
    select parts.entry_id, parts.recorded_at, parts.kind, parts.order_id, orders.number, coalesce(payments.reference, (select reference from app.ledger_entries where id = parts.entry_id)), parts.method, parts.course_id, app.course_title(parts.course_id),
      parts.sales_cents, parts.discount_cents, parts.refunded_cents, parts.disputed_cents, parts.other_cents, parts.fee_cents,
      parts.sales_cents - parts.discount_cents - parts.refunded_cents - parts.disputed_cents + parts.other_cents - coalesce(parts.fee_cents, 0)
    from app.money_parts(app.start_of_day(p_from), app.start_of_day(p_to + 1)) parts left join app.orders on orders.id = parts.order_id left join app.payments on payments.id = parts.payment_id
    where app.holds('finance');
  end;

-- As before, and a school counts as one buyer.
create or replace function app.analytics(p_area text, p_from date, p_to date) returns jsonb
  language plpgsql stable security definer set search_path = '' set jit = off
as $$
declare
  v_days integer := p_to - p_from + 1;
  v_figures jsonb;
  v_courses jsonb := '[]';
  v_returning jsonb;
begin
  if not app.sees_area(p_area) then return null; end if;
  if p_area in ('overview', 'learning') then
    -- Those of the days before who came back. `before` is the same, one step earlier.
    with active as materialized (
      select person_id, (p_to - day) / v_days as step from app.active_days(null, null, p_from - 2 * v_days, p_to) group by 1, 2
    ), counts as (
      select earlier.step, count(*) as whole, count(later.person_id) as again from active earlier left join active later on later.person_id = earlier.person_id and later.step = earlier.step - 1
      where earlier.step > 0 group by earlier.step
    )
    select jsonb_build_object('value', max(100.0 * again / whole) filter (where step = 1 and whole >= 20), 'before', max(100.0 * again / whole) filter (where step = 2 and whole >= 20), 'of', coalesce(max(whole) filter (where step = 1), 0))
      into v_returning from counts;
    v_returning := v_returning || jsonb_build_object('value', round((v_returning ->> 'value')::numeric, 1), 'before', round((v_returning ->> 'before')::numeric, 1));
  end if;

  with now as materialized (select * from app.counted_figures(p_area, p_from, p_to)),
    earlier as materialized (select * from app.counted_figures(p_area, p_from - v_days, p_from - 1) where day is null)
  select jsonb_agg(jsonb_build_object('key', figures.key) || case
      when figures.how = 'other' then v_returning || '{"days": []}'
      -- The tickets that are open at this moment. Nobody kept how many there were earlier.
      when figures.how = 'now' then jsonb_build_object('value', (select count(*) from app.tickets where state = 'open'), 'before', null, 'of', null, 'days', '[]'::jsonb)
      else jsonb_build_object('value', total.value, 'before', earlier.value, 'of', total.whole, 'days', (
        select jsonb_agg(jsonb_build_object('day', days.day::date::text, 'value', case when figures.how in ('count', 'sum') then coalesce(one.value, 0) else one.value end) order by days.day)
        from generate_series(p_from::timestamp, p_to::timestamp, '1 day') days (day) left join now one on one.key = figures.key and one.day = days.day::date)) end order by figures.place) into v_figures
  from app.area_figures(p_area) figures left join now total on total.key = figures.key and total.day is null left join earlier on earlier.key = figures.key;

  if p_area in ('overview', 'sales', 'learning') then
    with sold as (
      select parts.course_id, count(distinct parts.order_id) as orders, count(distinct coalesce(orders.person_id, entries.licence_id)) as people, sum(parts.sales_cents - parts.discount_cents) as cents
      from app.money_parts(app.start_of_day(p_from), app.start_of_day(p_to + 1)) parts join app.ledger_entries entries on entries.id = parts.entry_id left join app.orders on orders.id = parts.order_id where parts.kind = 'payment' and parts.course_id is not null group by parts.course_id
    ), learned as (
      select course_id, count(distinct person_id) as people, count(*) as lessons, count(done_at) as done from app.lesson_progress
      where opened_at >= app.start_of_day(p_from) and opened_at < app.start_of_day(p_to + 1) group by course_id
    ), courses as (
      select course_id, case when coalesce(sold.people, 0) not between 1 and 4 then coalesce(sold.orders, 0) end as orders, case when coalesce(sold.people, 0) not between 1 and 4 then coalesce(sold.cents, 0) end as cents, case when learned.people >= 5 and learned.lessons >= 20 then round(100.0 * learned.done / learned.lessons, 1) end as completion, learned.people as learners
      from sold full join learned using (course_id)
      -- What fewer than 5 students did in one course is for nobody, so it says only that there were some.
      where sold.people > 0 or (p_area = 'learning' and learned.people >= 5)
    )
    select coalesce(jsonb_agg(jsonb_build_object('courseId', best.course_id, 'title', app.course_title(best.course_id), 'sold', orders, 'revenueCents', cents, 'completion', completion) order by place), '[]') into v_courses
    from (select *, row_number() over (order by case when p_area = 'learning' then learners end desc nulls last, cents desc nulls last, course_id) as place from courses order by place limit 100) best;
  end if;
  return jsonb_build_object('figures', v_figures, 'courses', v_courses);
end $$;

-- ---- Jobs ----

-- Tells people with an account that something waits, also those who registered after the email, and givers that it is too late.
-- It is a job of its own, so that nothing about an account shows in how long an invitation takes.
create function app.tell_about_invitations() returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_known record;
  v_gift app.course_invitations;
begin
  for v_known in
    select known.id, users.id as person_id, coalesce((select kind from app.course_groups where id = known.group_id), 'gift') as "from"
    from app.course_invitations known join identity.users on users.email = known.email and users.email_verified
    where known.state = 'waiting' and known.told_at is null and known.sent_at is not null and known.accept_by >= app.today_in_hong_kong()
      and exists (select from app.workspace_access where person_id = users.id and workspace = 'student')
    order by known.created_at limit 200 for update of known skip locked
  loop
    update app.course_invitations set told_at = clock_timestamp() where id = v_known.id;
    -- One that they have not read says the same.
    if not exists (select from app.notifications where person_id = v_known.person_id and kind = 'courseWaiting' and read_at is null and detail ->> 'from' = v_known."from") then
      insert into app.notifications (person_id, kind, detail, cause_id) values (v_known.person_id, 'courseWaiting', jsonb_build_object('from', v_known."from"), gen_random_uuid());
    end if;
  end loop;
  for v_gift in
    select * from app.course_invitations where order_id is not null and state = 'waiting' and late_at is null and accept_by < app.today_in_hong_kong() and not app.is_gift_held(order_id) order by accept_by limit 200 for update skip locked
  loop
    update app.course_invitations set late_at = clock_timestamp() where id = v_gift.id;
    perform app.tell_giver(v_gift, 'expired');
  end loop;
end $$;

create or replace function app.later_moments() returns table (at timestamptz)
  language sql stable security definer set search_path = ''
  begin atomic
    select at from app.former_moments()
    union all
    select started_at + interval '30 minutes' from app.site_alerts where state = 'open' and reminded_at is null
    union all
    select app.start_of_day(accept_by + 1) from app.course_invitations where order_id is not null and state = 'waiting' and late_at is null and accept_by is not null and not app.is_gift_held(order_id);
  end;

create or replace function app.is_letter_wanted(p_letter uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select email is not null and case about
      when 'former' then exists (
        select from app.former_records records left join identity.users on users.id = records.learner_id
        where coalesce(records.email, users.email) = letters.email and records.acceptance = 'waiting' and records.removed_at is null and records.answer_by > clock_timestamp()
      )
      when 'invitation' then exists (select from app.course_invitations known where known.id = letters.record_id and known.email = letters.email and app.invitation_state(known) = 'waiting')
      when 'group' then exists (select from app.course_groups groups where groups.id = letters.record_id and groups.contact_email = letters.email and app.group_state(groups) = 'active')
      else true end
    from app.letters where id = p_letter;
  end;

-- ---- Personal data ----

-- The order of a gift stays with the other orders. The words on it go, and so does the address of whoever was invited.
create or replace function app.erase_later_records(p_person uuid, p_email text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_known app.course_invitations;
begin
  perform app.erase_from_former_shop(p_person, p_email);
  delete from app.pilot_learners where person_id = p_person;
  update app.course_invitations set message = null where message is not null and order_id in (select id from app.orders where person_id = p_person);
  for v_known in select * from app.course_invitations where person_id = p_person or email = p_email for update loop
    update app.course_invitations set email = null, typed_email = 'deleted-account@example.invalid', message = null, person_id = null, version = version + 1, state = case state when 'waiting' then 'declined' else state end where id = v_known.id;
    -- So that the giver can have the money back.
    if v_known.state = 'waiting' and v_known.order_id is not null and v_known.sent_at is not null then perform app.tell_giver(v_known, 'declined'); end if;
  end loop;
  update app.course_groups set owner_id = null, contact_email = 'deleted-account@example.invalid', version = version + 1 where owner_id = p_person or owner_id is null and contact_email = p_email;
end $$;
create or replace function app.copy_of_later_records(p_person uuid) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    select app.copy_of_former_orders(p_person) || jsonb_build_object(
      'pilot', (select jsonb_build_object('addedAt', added_at) from app.pilot_learners where person_id = p_person),
      -- Never what the other person did with it. The page says only that it was answered, and so does this.
      'giftsGiven', (select jsonb_agg(jsonb_build_object('orderNumber', orders.number, 'email', gifts.typed_email, 'message', gifts.message, 'state', gifts.state, 'createdAt', gifts.created_at) order by gifts.created_at)
        from app.course_invitations gifts join app.orders on orders.id = gifts.order_id where orders.person_id = p_person),
      'invitations', (select jsonb_agg(jsonb_build_object('kind', coalesce(groups.kind, 'gift'), 'group', groups.name, 'message', known.message, 'state', known.state, 'sentAt', known.sent_at, 'answeredAt', known.answered_at) order by known.sent_at)
        from app.course_invitations known left join app.course_groups groups on groups.id = known.group_id
        where known.sent_at is not null and (known.person_id = p_person or known.person_id is null and known.email = (select email from identity.users where id = p_person and email_verified))),
      'groups', (select jsonb_agg(jsonb_build_object('kind', kind, 'name', name, 'places', places, 'createdAt', created_at) order by created_at) from app.course_groups where owner_id = p_person)
    );
  end;

grant execute on function app.place_quote, app.order_places, app.list_gifts, app.cancel_gift, app.list_invitations, app.answer_invitation, app.list_groups, app.list_members, app.invite_members, app.remove_member,
  app.list_managed_groups, app.add_licence, app.act_on_group to dse_request;
grant execute on function app.tell_about_invitations to dse_jobs;
