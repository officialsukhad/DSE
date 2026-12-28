-- Orders, payments, the money record and access to courses.
-- No login of the server can read or change these tables directly. People read through the views below. Changes go
-- through functions, and those that move money or give access are granted to nobody here.
-- The triggers hold for the functions too, so a mistake in one of them cannot lose money or give a course away.

-- ---- Guards ----

-- After an update, only the columns named in the trigger may differ. A delete is always refused.
create function app.keep_unchanged() returns trigger
  language plpgsql
as $$
begin
  if tg_op = 'UPDATE' and to_jsonb(new) - tg_argv = to_jsonb(old) - tg_argv then return null; end if;
  raise exception '% cannot be changed like this', tg_table_name using errcode = '23514';
end $$;

-- What people read out and search for, such as `DSE-7K2M9Q4T`. It says nothing about how many there are.
create function app.new_number(p_prefix text) returns text
  language sql volatile set search_path = ''
  begin atomic
    -- 256 is 8 times 32, so every sign is equally likely. Two bytes of a UUID are not random, and are left out.
    select p_prefix || '-' || string_agg(substr('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', get_byte(random.bytes, place) % 32 + 1, 1), '')
    from (select decode(replace(gen_random_uuid()::text, '-', ''), 'hex') as bytes) random,
      unnest(array[0, 1, 2, 3, 4, 5, 10, 11]) place;
  end;

-- ---- Orders ----

create table app.orders (
  id uuid primary key default gen_random_uuid(),
  number text not null unique default app.new_number('DSE'),
  version integer not null default 1 check (version > 0),
  -- An account with an order cannot simply be removed. S13 decides how one is closed.
  person_id uuid not null references identity.users on delete restrict,
  -- `expired` is written only when a newer checkout needs it. Until then `app.order_state` works it out.
  state text not null default 'awaitingPayment'
    check (state in ('awaitingPayment', 'paid', 'underReview', 'expired', 'cancelled')),
  -- The student at the time of buying.
  first_name text not null check (first_name <> ''),
  last_name text check (last_name <> ''),
  name_order text not null check (name_order in ('firstNameFirst', 'lastNameFirst')),
  email text not null check (email <> ''),
  -- The language of the payment page, and of the messages about this order.
  locale text not null check (locale in ('en', 'zh-HK')),
  -- Whole cents. The lines add up to these.
  currency text not null default 'HKD' check (currency = 'HKD'),
  subtotal_cents integer not null,
  discount_cents integer not null default 0 check (discount_cents >= 0),
  total_cents integer not null generated always as (subtotal_cents - discount_cents) stored check (total_cents >= 100),
  coupon_code text check (coupon_code <> ''),
  -- Which published version of the page `refunds` the student saw.
  refund_terms integer not null check (refund_terms > 0),
  -- The `Idempotency-Key` of the checkout, hashed, and what was sent with it. Kept for ever.
  request_key text not null,
  request_fingerprint text not null,
  created_at timestamptz(3) not null default now(),
  -- When the places are released, unless a payment is being processed.
  pay_before timestamptz(3) not null,
  -- When they are really released. Later than `pay_before` only for a payment that is being processed.
  held_until timestamptz(3) not null,
  paid_at timestamptz(3),
  unique (person_id, request_key),
  check (pay_before > created_at and held_until >= pay_before),
  check ((state = 'paid') = (paid_at is not null))
);
-- One unpaid order for each student.
create unique index on app.orders (person_id) where state = 'awaitingPayment';
create index on app.orders (person_id, created_at desc, id desc);
create index on app.orders (created_at desc, id desc);
alter table app.orders enable row level security;

create table app.order_lines (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references app.orders,
  position integer not null check (position > 0),
  course_id uuid not null,
  -- The version that was bought.
  course_number integer not null,
  title_en text not null check (title_en <> ''),
  title_zh text not null check (title_zh <> ''),
  type text not null check (type <> ''),
  artwork text not null check (artwork <> ''),
  access_days integer not null check (access_days > 0),
  price_cents integer not null check (price_cents >= 100),
  discount_cents integer not null default 0 check (discount_cents >= 0),
  -- Nothing is ever free.
  paid_cents integer not null generated always as (price_cents - discount_cents) stored check (paid_cents >= 100),
  unique (order_id, position),
  unique (order_id, course_id),
  foreign key (course_id, course_number) references app.course_versions
);
create index on app.order_lines (course_id);
alter table app.order_lines enable row level security;

-- The courses that a line gives: the course itself, or each course of a bundle.
create table app.order_courses (
  line_id uuid not null references app.order_lines,
  course_id uuid not null references app.courses,
  position integer not null check (position > 0),
  title_en text not null check (title_en <> ''),
  title_zh text not null check (title_zh <> ''),
  -- The batch as it was when bought. Moving it later changes nothing here. Null for a course without batches.
  batch_id uuid references app.content_items,
  batch_title_en text,
  batch_title_zh text,
  timetable_en text,
  timetable_zh text,
  starts_at timestamptz(3),
  primary key (line_id, course_id),
  unique (line_id, position),
  check (num_nulls(batch_id, batch_title_en, batch_title_zh, timetable_en, timetable_zh, starts_at) in (0, 6))
);
create index on app.order_courses (course_id);
create index on app.order_courses (batch_id) where batch_id is not null;
alter table app.order_courses enable row level security;

create trigger fixed after update or delete on app.order_lines for each row execute function app.keep_unchanged();
create trigger fixed after update or delete on app.order_courses for each row execute function app.keep_unchanged();
create trigger fixed after update or delete on app.orders for each row
  execute function app.keep_unchanged('version', 'state', 'held_until', 'paid_at');
create trigger kept before truncate on app.orders for each statement execute function app.keep_unchanged();
create trigger kept before truncate on app.order_lines for each statement execute function app.keep_unchanged();
create trigger kept before truncate on app.order_courses for each statement execute function app.keep_unchanged();

create function app.check_order_step() returns trigger
  language plpgsql set search_path = ''
as $$
begin
  if new.state = old.state then return new; end if;
  -- Money can arrive late, so an ended order can still be paid. A paid one stays paid.
  if not (case old.state
    when 'awaitingPayment' then true
    when 'expired' then new.state in ('paid', 'underReview')
    when 'cancelled' then new.state in ('paid', 'underReview')
    when 'underReview' then new.state in ('paid', 'cancelled')
    else false
  end) or (new.state = 'expired' and old.held_until > clock_timestamp()) then
    raise exception 'an order cannot go from % to %', old.state, new.state using errcode = '23514';
  end if;
  return new;
end $$;
create trigger step before update of state on app.orders for each row execute function app.check_order_step();

-- ---- Payments ----

-- One try at paying. An order can have several.
create table app.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references app.orders,
  -- The company, or `simulated`.
  provider text not null check (provider ~ '^[a-z][a-zA-Z]*$'),
  state text not null default 'pending' check (state in ('pending', 'processing', 'paid', 'failed', 'cancelled', 'expired')),
  -- What was asked for: always the order's total.
  currency text not null default 'HKD' check (currency = 'HKD'),
  amount_cents integer not null check (amount_cents >= 100),
  -- The company's own. Both are null until it has answered.
  reference text check (reference <> ''),
  page_url text check (page_url ~ '^https://'),
  method text check (method <> ''),
  created_at timestamptz(3) not null default now(),
  updated_at timestamptz(3) not null default now(),
  -- When the company's page closes.
  closes_at timestamptz(3) not null,
  -- When our server last asked the company about it.
  checked_at timestamptz(3),
  -- What really arrived.
  received_currency text check (received_currency ~ '^[A-Z]{3}$'),
  received_cents integer check (received_cents > 0),
  paid_at timestamptz(3),
  -- This is the payment that bought the order. Any other that arrived is only ever paid back.
  buys_order boolean not null default false,
  -- Why it could not simply buy the order. A person decides.
  review_reason text check (review_reason in ('placeGone', 'orderEnded', 'alreadyOwned', 'wrongAmount', 'paidTwice')),
  review_ended_at timestamptz(3),
  unique (id, order_id),
  unique (provider, reference),
  check ((state = 'paid') = (paid_at is not null)),
  check (num_nulls(paid_at, received_currency, received_cents) in (0, 3)),
  check (not buys_order or (state = 'paid' and received_currency = currency and received_cents = amount_cents)),
  check (not buys_order or review_reason is null or (review_reason not in ('wrongAmount', 'paidTwice') and review_ended_at is not null)),
  check (review_reason is null or state = 'paid'),
  check (review_ended_at is null or review_reason is not null)
);
create unique index on app.payments (order_id) where buys_order;
create unique index on app.payments (order_id) where state in ('pending', 'processing');
create index on app.payments (order_id, created_at desc, id desc);
create index on app.payments (created_at desc, id desc);
create index on app.payments (order_id) where review_reason is not null and review_ended_at is null;
alter table app.payments enable row level security;

create trigger fixed after update or delete on app.payments for each row execute function app.keep_unchanged(
  'state', 'reference', 'page_url', 'method', 'updated_at', 'checked_at', 'received_currency', 'received_cents', 'paid_at',
  'buys_order', 'review_reason', 'review_ended_at'
);
create trigger kept before truncate on app.payments for each statement execute function app.keep_unchanged();

create function app.check_payment_step() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.state <> 'pending' or new.amount_cents is distinct from (select total_cents from app.orders where id = new.order_id) then
      raise exception 'a new payment is pending, and asks for the order''s total' using errcode = '23514';
    end if;
    return new;
  end if;
  -- An old message never moves a payment backwards. Any of them can become paid, because late money is real.
  if new.state <> old.state and not (case old.state
    when 'pending' then true
    when 'processing' then new.state <> 'pending'
    when 'paid' then false
    else new.state = 'paid'
  end) then
    raise exception 'a payment cannot go from % to %', old.state, new.state using errcode = '23514';
  end if;
  -- What arrived, and what it bought, is said once.
  if (old.reference is not null and new.reference is distinct from old.reference)
    or (old.buys_order and not new.buys_order)
    or (old.state = 'paid' and (new.received_currency, new.received_cents, new.paid_at) is distinct from (old.received_currency, old.received_cents, old.paid_at))
    or (old.review_reason is not null and new.review_reason is distinct from old.review_reason)
    or (old.review_ended_at is not null and new.review_ended_at is distinct from old.review_ended_at) then
    raise exception 'this part of a payment is final' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger step before insert or update on app.payments for each row execute function app.check_payment_step();

-- Every message from the payment company, once. It holds only what we need, never the message itself.
create table app.provider_events (
  id bigint generated always as identity primary key,
  provider text not null check (provider ~ '^[a-z][a-zA-Z]*$'),
  -- The company's own identifier for the message.
  event_key text not null check (event_key <> ''),
  body_hash text not null check (body_hash ~ '^[0-9a-f]{64}$'),
  -- Null when it fits no payment of ours.
  payment_id uuid references app.payments,
  state text not null check (state <> ''),
  currency text,
  amount_cents bigint,
  happened_at timestamptz(3) not null,
  received_at timestamptz(3) not null default now(),
  -- `late` changed nothing. `contradicts` and `unknown` are for a person to look at.
  result text not null check (result in ('applied', 'late', 'contradicts', 'unknown')),
  unique (provider, event_key),
  check ((result = 'unknown') = (payment_id is null))
);
create index on app.provider_events (payment_id, id);
alter table app.provider_events enable row level security;
create trigger fixed after update or delete on app.provider_events for each row execute function app.keep_unchanged();
create trigger kept before truncate on app.provider_events for each statement execute function app.keep_unchanged();

-- ---- The money record ----

-- Money that really moved. In is positive and out is negative. A mistake gets a second entry, and nothing is ever changed.
create table app.ledger_entries (
  id uuid primary key default gen_random_uuid(),
  recorded_at timestamptz(3) not null default now(),
  order_id uuid not null,
  payment_id uuid not null,
  kind text not null check (kind in ('payment', 'refund', 'correction')),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  amount_cents integer not null check (amount_cents <> 0),
  -- The payment company's.
  reference text check (reference <> ''),
  foreign key (payment_id, order_id) references app.payments (id, order_id),
  check (case kind when 'payment' then amount_cents > 0 when 'refund' then amount_cents < 0 else true end)
);
create unique index on app.ledger_entries (payment_id) where kind = 'payment';
create index on app.ledger_entries (order_id, recorded_at, id);
create index on app.ledger_entries (payment_id);
alter table app.ledger_entries enable row level security;
create trigger fixed after update or delete on app.ledger_entries for each row execute function app.keep_unchanged();
create trigger kept before truncate on app.ledger_entries for each statement execute function app.keep_unchanged();

-- No payment can ever pay back more than arrived, whatever asks for it.
create function app.check_ledger_entry() returns trigger
  language plpgsql security definer set search_path = ''
as $$
declare
  v_payment app.payments;
begin
  -- Two entries for one payment take turns. The sum below is a statement of its own, so it sees the first one.
  select * into v_payment from app.payments where id = new.payment_id for update;
  if new.currency is distinct from v_payment.received_currency
    or (new.kind = 'payment' and new.amount_cents is distinct from v_payment.received_cents)
    or new.amount_cents + coalesce((select sum(amount_cents) from app.ledger_entries where payment_id = new.payment_id), 0) < 0 then
    raise exception 'the ledger would not add up' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger adds_up before insert on app.ledger_entries for each row execute function app.check_ledger_entry();

-- ---- Access ----

-- One record for each reason that a student has a course. Ending one never ends another.
create table app.course_access (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references identity.users on delete restrict,
  course_id uuid not null references app.courses,
  -- The purchase that gave it.
  line_id uuid not null,
  starts_at timestamptz(3) not null,
  ends_at timestamptz(3) not null,
  created_at timestamptz(3) not null default now(),
  -- Taken away before its time.
  withdrawn_at timestamptz(3),
  unique (line_id, course_id),
  foreign key (line_id, course_id) references app.order_courses,
  check (ends_at > starts_at)
);
create index on app.course_access (person_id, course_id);
create index on app.course_access (course_id);
alter table app.course_access enable row level security;
create trigger fixed after update or delete on app.course_access for each row execute function app.keep_unchanged('withdrawn_at');
create trigger kept before truncate on app.course_access for each statement execute function app.keep_unchanged();

create function app.check_access_step() returns trigger
  language plpgsql set search_path = ''
as $$
begin
  if old.withdrawn_at is not null then raise exception 'this access has ended' using errcode = '23514'; end if;
  return new;
end $$;
create trigger step before update on app.course_access for each row execute function app.check_access_step();

-- ---- Saved together, or not at all ----

-- At the end of each transaction, an order and everything about it must agree. So nobody can be given a course without
-- a payment, or pay without getting it.
create function app.check_order(p_order uuid) returns void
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
      left join app.course_access access on access.line_id = lines.id and access.course_id = courses.course_id
      where lines.order_id = p_order and (v_order.state = 'paid') <> (access.id is not null)
    ) then 'its courses do not match its state'
    when exists (
      select from app.course_access access join app.order_lines lines on lines.id = access.line_id
      where lines.order_id = p_order and access.person_id <> v_order.person_id
    ) then 'someone else has its access'
  end;
  if v_problem is not null then
    raise exception 'order %: %', p_order, v_problem using errcode = '23514';
  end if;
end $$;

create function app.check_order_at_end() returns trigger
  language plpgsql security definer set search_path = ''
as $$
declare
  v_row jsonb := to_jsonb(new);
begin
  perform app.check_order(case tg_table_name
    when 'orders' then (v_row ->> 'id')::uuid
    when 'order_courses' then (select order_id from app.order_lines where id = (v_row ->> 'line_id')::uuid)
    when 'course_access' then (select order_id from app.order_lines where id = (v_row ->> 'line_id')::uuid)
    else (v_row ->> 'order_id')::uuid
  end);
  return null;
end $$;
create constraint trigger agrees after insert or update on app.orders
  deferrable initially deferred for each row execute function app.check_order_at_end();
create constraint trigger agrees after insert on app.order_lines
  deferrable initially deferred for each row execute function app.check_order_at_end();
create constraint trigger agrees after insert on app.order_courses
  deferrable initially deferred for each row execute function app.check_order_at_end();
create constraint trigger agrees after insert or update on app.payments
  deferrable initially deferred for each row execute function app.check_order_at_end();
create constraint trigger agrees after insert on app.course_access
  deferrable initially deferred for each row execute function app.check_order_at_end();

-- ---- Changes. Granted to nobody: later slices call them, after their own checks and locks. ----

-- Records money that arrived. The caller then says what it bought, with `buy_order` or `review_payment`.
create function app.receive_payment(p_payment uuid, p_currency text, p_cents integer, p_reference text, p_method text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_payment app.payments;
begin
  update app.payments set state = 'paid', paid_at = clock_timestamp(), updated_at = clock_timestamp(),
      received_currency = p_currency, received_cents = p_cents,
      reference = coalesce(reference, p_reference), method = coalesce(p_method, method)
    where id = p_payment and state <> 'paid' returning * into v_payment;
  if not found then raise exception 'no such payment, or already paid' using errcode = 'DS409'; end if;
  insert into app.ledger_entries (order_id, payment_id, kind, currency, amount_cents, reference)
    values (v_payment.order_id, p_payment, 'payment', p_currency, p_cents, v_payment.reference);
end $$;

-- Makes the order paid by this payment, and gives its courses. Access lasts from the payment, or from the start of the
-- batch if that is later.
create function app.buy_order(p_payment uuid) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_order uuid;
  v_now timestamptz(3) := clock_timestamp();
begin
  update app.payments set buys_order = true, updated_at = v_now,
      review_ended_at = case when review_reason is not null then v_now end
    where id = p_payment returning order_id into v_order;
  update app.orders set state = 'paid', paid_at = v_now, version = version + 1 where id = v_order and state <> 'paid';
  if not found then raise exception 'no such order, or already paid' using errcode = 'DS409'; end if;
  insert into app.course_access (person_id, course_id, line_id, starts_at, ends_at)
    select orders.person_id, courses.course_id, lines.id, start.at, start.at + lines.access_days * interval '24 hours'
    from app.orders
    join app.order_lines lines on lines.order_id = orders.id
    join app.order_courses courses on courses.line_id = lines.id
    cross join lateral (select greatest(v_now, courses.starts_at) as at) start
    where orders.id = v_order;
end $$;

-- Leaves the money for a person to decide about. A paid order stays paid.
create function app.review_payment(p_payment uuid, p_reason text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_order uuid;
begin
  update app.payments set review_reason = p_reason, updated_at = clock_timestamp() where id = p_payment returning order_id into v_order;
  update app.orders set state = 'underReview', version = version + 1 where id = v_order and state not in ('paid', 'underReview');
end $$;

-- Ends the access that one line of an order gave. Other purchases of the same course keep theirs.
create function app.end_access(p_line uuid) returns void
  language sql security definer set search_path = ''
  begin atomic
    update app.course_access set withdrawn_at = clock_timestamp() where line_id = p_line and withdrawn_at is null;
  end;

-- ---- What people may read ----

-- An order whose time has passed is over, whether or not anything has written that down.
create function app.order_state(p_state text, p_held_until timestamptz) returns text
  language sql stable
  return case when p_state = 'awaitingPayment' and p_held_until <= clock_timestamp() then 'expired' else p_state end;

create function app.access_state(p_starts_at timestamptz, p_ends_at timestamptz, p_withdrawn_at timestamptz) returns text
  language sql stable
  return case
    when p_withdrawn_at is not null then 'withdrawn'
    when p_ends_at <= clock_timestamp() then 'ended'
    when p_starts_at <= clock_timestamp() then 'active'
    else 'upcoming'
  end;

-- May the current person open this course now? Every later stage asks this.
create function app.has_course_access(p_course uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select exists (
      select from app.course_access
      where person_id = app.current_person() and course_id = p_course
        and app.access_state(starts_at, ends_at, withdrawn_at) = 'active'
    );
  end;

create view app.my_orders with (security_barrier) as
  select id, number, version, app.order_state(state, held_until) as state, locale, currency, subtotal_cents, discount_cents,
    total_cents, coupon_code, created_at, pay_before, held_until, paid_at
  from app.orders where person_id = (select app.current_person());

create view app.my_order_lines with (security_barrier) as
  select lines.* from app.order_lines lines
  where exists (select from app.orders where orders.id = lines.order_id and person_id = (select app.current_person()));

create view app.my_order_courses with (security_barrier) as
  select courses.* from app.order_courses courses
  where exists (
    select from app.order_lines lines join app.orders on orders.id = lines.order_id
    where lines.id = courses.line_id and person_id = (select app.current_person())
  );

-- Without the reason of a review, which is for staff.
create view app.my_payments with (security_barrier) as
  select id, order_id, state, method, currency, amount_cents, page_url, created_at, closes_at
  from app.payments
  where exists (select from app.orders where orders.id = payments.order_id and person_id = (select app.current_person()));

create view app.my_access with (security_barrier) as
  select id, course_id, line_id, app.access_state(starts_at, ends_at, withdrawn_at) as state, starts_at, ends_at
  from app.course_access where person_id = (select app.current_person());

-- Finance and Super admins, who hold `payment.view`.
create function app.views_payments() returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select app.holds('finance') or app.holds('admin');
  end;

create view app.managed_orders with (security_barrier) as
  select id, number, version, person_id, app.order_state(state, held_until) as state, first_name, last_name, name_order, email,
    currency, subtotal_cents, discount_cents, total_cents, coupon_code, created_at, paid_at
  from app.orders where (select app.views_payments());

create view app.managed_order_lines with (security_barrier) as
  select * from app.order_lines where (select app.views_payments());

create view app.managed_order_courses with (security_barrier) as
  select * from app.order_courses where (select app.views_payments());

-- Without the address of the payment page, which only the student may open.
create view app.managed_payments with (security_barrier) as
  select id, order_id, provider, state, method, currency, amount_cents, reference, created_at, updated_at, paid_at,
    received_currency, received_cents, buys_order, review_reason, review_ended_at
  from app.payments where (select app.views_payments());

create view app.managed_ledger with (security_barrier) as
  select * from app.ledger_entries where (select app.views_payments());

create view app.managed_access with (security_barrier) as
  select id, person_id, course_id, line_id, app.access_state(starts_at, ends_at, withdrawn_at) as state, starts_at, ends_at
  from app.course_access where (select app.views_payments());

grant execute on function app.order_state, app.access_state, app.has_course_access, app.views_payments to dse_request;
grant select on app.my_orders, app.my_order_lines, app.my_order_courses, app.my_payments, app.my_access,
  app.managed_orders, app.managed_order_lines, app.managed_order_courses, app.managed_payments, app.managed_ledger,
  app.managed_access to dse_request;
