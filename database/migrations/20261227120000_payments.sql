-- Paying for an order, and what the payment company tells us.
-- Two logins, with a wall between them. `dse_request`, as a student, starts or cancels a try at paying for their own order.
-- `dse_payments` records what the company said, and gives access. It can read and change nothing else.
-- Locks as in the cart: the student, batches by identifier, the coupon, the order, its payments.

grant usage on schema app to dse_payments;

-- What has to be told to someone, saved with the change itself. Record 0006. The queue comes in the next slice.
create table app.outbox (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz(3) not null default now(),
  kind text not null check (kind in ('orderPaid', 'paymentReview')),
  payment_id uuid not null references app.payments,
  unique (kind, payment_id)
);
create index on app.outbox (payment_id);
alter table app.outbox enable row level security;

-- ---- Paying, as the student ----

-- The try at paying for this order: the one that is open, or a new one. The caller then asks the company for its page.
-- A new try never makes the hold longer. The page closes `p_closes_early` before the places are released, and a new
-- try needs at least `p_least`.
create function app.start_payment(p_order uuid, p_provider text, p_closes_early interval, p_least interval) returns jsonb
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
  if app.order_state(v_order.state, v_order.held_until) <> 'awaitingPayment' or v_payment.state = 'processing'
    or v_payment.closes_at <= clock_timestamp() or (v_payment.id is null and v_order.pay_before < clock_timestamp() + p_least) then
    raise exception 'it cannot be paid now' using errcode = 'DS409';
  end if;
  if v_payment.id is null then
    insert into app.payments (order_id, provider, amount_cents, closes_at)
      values (p_order, p_provider, v_order.total_cents, v_order.pay_before - p_closes_early) returning * into v_payment;
  end if;
  return jsonb_build_object(
    'paymentId', v_payment.id, 'orderId', v_order.id, 'orderNumber', v_order.number, 'amountCents', v_payment.amount_cents,
    'currency', v_payment.currency, 'locale', v_order.locale, 'closesAt', v_payment.closes_at, 'url', v_payment.page_url
  );
end $$;

-- Cancelling again changes nothing. Money that is already on its way cannot be cancelled.
create function app.cancel_order(p_order uuid) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.lock_student();
  v_order app.orders;
begin
  select * into v_order from app.orders where id = p_order and person_id = v_person for update;
  if not found then raise exception 'no such order' using errcode = 'DS404'; end if;
  if v_order.state = 'cancelled' then return; end if;
  if app.order_state(v_order.state, v_order.held_until) <> 'awaitingPayment'
    or exists (select from app.payments where order_id = p_order and state = 'processing') then
    raise exception 'it cannot be cancelled now' using errcode = 'DS409';
  end if;
  update app.payments set state = 'cancelled', updated_at = clock_timestamp() where order_id = p_order and state = 'pending';
  update app.orders set state = 'cancelled', version = version + 1 where id = p_order;
end $$;

-- Pages of the current student that nobody should pay on any more, because their order was just cancelled or replaced.
create function app.pages_to_close() returns setof text
  language sql stable security definer set search_path = ''
  begin atomic
    select payments.reference from app.payments join app.orders on orders.id = payments.order_id
    where orders.person_id = app.current_person() and payments.state = 'cancelled' and payments.reference is not null
      and payments.closes_at > clock_timestamp() and payments.updated_at > clock_timestamp() - interval '1 minute';
  end;

-- The unfinished payment of their order that is due to be asked about, and marks it as asked. Null if none is.
-- Several pages that ask for the order at once cause one question.
create function app.payment_to_check(p_order uuid, p_every interval) returns jsonb
  language sql volatile security definer set search_path = ''
  begin atomic
    update app.payments set checked_at = clock_timestamp()
    where order_id = p_order and state in ('pending', 'processing')
      and coalesce(checked_at, created_at) < clock_timestamp() - p_every
      -- The comparison of our records with the company's finds anything older.
      and closes_at > clock_timestamp() - interval '2 days'
      and exists (select from app.orders where id = p_order and person_id = app.current_person())
    returning jsonb_build_object('paymentId', id, 'reference', reference);
  end;

-- ---- What the company said, as `dse_payments` ----

-- Keeps the page that the company made. False if the try has ended meanwhile, so that the page must be closed.
create function app.save_payment_page(p_payment uuid, p_reference text, p_url text) returns boolean
  language plpgsql security definer set search_path = ''
as $$
declare
  v_state text;
begin
  update app.payments set reference = p_reference, page_url = coalesce(page_url, p_url), updated_at = clock_timestamp()
    where id = p_payment and coalesce(reference, p_reference) = p_reference returning state into v_state;
  return coalesce(v_state in ('pending', 'processing', 'paid'), false);
end $$;

-- Whether everything in an order can still be given: its places are free, and none of it is owned already.
create function app.can_give(p_order uuid) returns text
  language sql stable security definer set search_path = ''
  begin atomic
    select case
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

-- Locks everything that giving an order touches, in the one order that every function uses.
create function app.lock_purchase(p_order uuid) returns void
  language plpgsql security definer set search_path = ''
as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('buying:' || person_id, 0)) from app.orders where id = p_order;
  perform from app.content_items
    where id in (
      select courses.batch_id from app.order_courses courses join app.order_lines lines on lines.id = courses.line_id
      where lines.order_id = p_order
    )
    order by id for update;
  perform from app.coupons where id = (select coupon_id from app.orders where id = p_order) for update;
  perform from app.orders where id = p_order for update;
  perform from app.payments where order_id = p_order order by id for update;
end $$;

-- Now also: the message to send, and a cart without what was bought.
create or replace function app.buy_order(p_payment uuid) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_order app.orders;
  v_id uuid;
  v_now timestamptz(3) := clock_timestamp();
begin
  update app.payments set buys_order = true, updated_at = v_now,
      review_ended_at = case when review_reason is not null then v_now end
    where id = p_payment returning order_id into v_id;
  update app.orders set state = 'paid', paid_at = v_now, version = version + 1 where id = v_id and state <> 'paid'
    returning * into v_order;
  if not found then raise exception 'no such order, or already paid' using errcode = 'DS409'; end if;
  insert into app.course_access (person_id, course_id, line_id, starts_at, ends_at)
    select v_order.person_id, courses.course_id, lines.id, start.at, start.at + lines.access_days * interval '24 hours'
    from app.order_lines lines
    join app.order_courses courses on courses.line_id = lines.id
    cross join lateral (select greatest(v_now, courses.starts_at) as at) start
    where lines.order_id = v_id;
  -- A page for another try at the same order must not be paid as well.
  update app.payments set state = 'cancelled', updated_at = v_now where order_id = v_id and state = 'pending';
  delete from app.cart_items where person_id = v_order.person_id and list = 'items'
    and course_id in (select course_id from app.order_lines where order_id = v_id);
  delete from app.cart_coupons where person_id = v_order.person_id and code = v_order.coupon_code;
  insert into app.outbox (kind, payment_id) values ('orderPaid', p_payment);
end $$;

create or replace function app.review_payment(p_payment uuid, p_reason text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_order uuid;
begin
  update app.payments set review_reason = p_reason, updated_at = clock_timestamp() where id = p_payment returning order_id into v_order;
  update app.orders set state = 'underReview', version = version + 1 where id = v_order and state not in ('paid', 'underReview');
  insert into app.outbox (kind, payment_id) values ('paymentReview', p_payment);
end $$;

-- Applies what the company says about one payment, from a signed message or from our own question.
-- Everything happens here in one transaction: the payment, the ledger entry, the access, the outbox row and the message.
-- A message has a `p_event_key` and is kept once. The answer to a question has none.
-- `p_hold` is how long after the order an unfinished payment can keep its places.
-- Answers `applied`, `late` (nothing to change), `repeated`, `contradicts` or `unknown`.
create function app.apply_payment_report(
  p_provider text, p_payment uuid, p_reference text, p_state text, p_currency text, p_cents bigint, p_method text,
  p_event_key text, p_body_hash text, p_happened_at timestamptz, p_hold interval
) returns text
  language plpgsql security definer set search_path = ''
as $$
declare
  v_payment app.payments;
  v_order app.orders;
  v_result text;
  v_matches boolean;
  v_reason text;
begin
  select * into v_payment from app.payments where id = p_payment and provider = p_provider;
  if v_payment.id is not null then
    perform app.lock_purchase(v_payment.order_id);
    -- Statements of their own, after the locks.
    select * into v_payment from app.payments where id = p_payment;
    select * into v_order from app.orders where id = v_payment.order_id;
  end if;
  if exists (select from app.provider_events where provider = p_provider and event_key = p_event_key) then return 'repeated'; end if;
  v_matches := p_currency = v_payment.currency and p_cents = v_payment.amount_cents;

  if v_payment.id is null or v_payment.reference is distinct from coalesce(p_reference, v_payment.reference)
    and v_payment.reference is not null then
    -- Not a payment of ours, or it speaks of another one.
    v_result := 'unknown';
  elsif v_payment.state = 'paid' then
    v_result := case
      when p_state = 'paid' and p_currency = v_payment.received_currency and p_cents = v_payment.received_cents then 'late'
      when p_state in ('pending', 'processing') then 'late'
      else 'contradicts'
    end;
  elsif p_state = 'paid' then
    perform app.receive_payment(p_payment, p_currency, p_cents::integer, p_reference, p_method);
    v_reason := case
      when not v_matches then 'wrongAmount'
      when v_order.state = 'paid' then 'paidTwice'
      else app.can_give(v_order.id)
    end;
    if v_reason is null then perform app.buy_order(p_payment); else perform app.review_payment(p_payment, v_reason); end if;
    v_result := 'applied';
  elsif not v_matches then
    v_result := 'contradicts';
  elsif v_payment.state = p_state or v_payment.state not in ('pending', 'processing') or p_state = 'pending' then
    v_result := 'late';
  else
    update app.payments set state = p_state, updated_at = clock_timestamp(), method = coalesce(p_method, method),
        reference = coalesce(reference, p_reference)
      where id = p_payment;
    -- An ended hold is never taken up again, because someone else may have the place.
    update app.orders set version = version + 1,
        held_until = case when p_state = 'processing' then greatest(held_until, created_at + p_hold) else pay_before end
      where id = v_order.id and app.order_state(state, held_until) = 'awaitingPayment';
    v_result := 'applied';
  end if;

  if p_event_key is not null then
    insert into app.provider_events (provider, event_key, body_hash, payment_id, state, currency, amount_cents, happened_at, result)
      values (p_provider, p_event_key, p_body_hash, case when v_result <> 'unknown' then p_payment end, p_state, p_currency,
        p_cents, p_happened_at, v_result);
  end if;
  return v_result;
end $$;

-- ---- My Courses ----

-- One row for each course that they can open now, will be able to, or could: the best of their purchases.
-- The titles are those of the purchase. The type and picture are of the newest version that was ever public, because a
-- course that staff withdrew stays with those who bought it.
create view app.my_courses with (security_barrier) as
  select distinct on (access.course_id) access.course_id, access.starts_at, access.ends_at, state.name as state, state.rank,
    courses.title_en, courses.title_zh, version.type, version.content ->> 'artwork' as artwork,
    (select slug from app.public_courses public where public.id = access.course_id) as slug,
    courses.batch_title_en, courses.batch_title_zh, courses.timetable_en, courses.timetable_zh, courses.starts_at as batch_starts_at
  from app.course_access access
  join app.order_courses courses on courses.line_id = access.line_id and courses.course_id = access.course_id
  cross join lateral (select app.access_state(access.starts_at, access.ends_at, access.withdrawn_at) as name) current
  join (values ('active', 1), ('upcoming', 2), ('ended', 3)) state (name, rank) on state.name = current.name
  cross join lateral (
    select type, content from app.course_versions versions
    where versions.course_id = access.course_id and versions.state = 'published' and versions.public_from <= now()
    order by number desc limit 1
  ) version
  where access.person_id = (select app.current_person())
  order by access.course_id, state.rank, access.ends_at desc, access.id;

grant execute on function app.start_payment, app.cancel_order, app.pages_to_close, app.payment_to_check to dse_request;
grant select on app.my_courses to dse_request;
grant execute on function app.save_payment_page, app.apply_payment_report to dse_payments;
