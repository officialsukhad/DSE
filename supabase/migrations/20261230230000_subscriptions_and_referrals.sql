-- Subscriptions and referrals. Both are off until the client has written the policy, and were tried with the stand-in only.
-- Every period of a subscription is an ordinary order with its own receipt, so that the ledger, refunds, disputes,
-- reports and earnings need nothing new.

create table app.subscription_plans (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1 check (version > 0),
  title jsonb not null,
  description jsonb not null,
  price_cents integer not null check (price_cents >= 100),
  every text not null check (every in ('month', 'year')),
  course_ids uuid[] not null check (cardinality(course_ids) between 1 and 50),
  -- Closed to new people. Those who have it keep it.
  is_open boolean not null default false,
  created_at timestamptz(3) not null default clock_timestamp()
);
create index on app.subscription_plans (created_at desc, id desc);

create table app.subscriptions (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1 check (version > 0),
  person_id uuid not null references identity.users (id) on delete restrict,
  plan_id uuid not null references app.subscription_plans (id),
  -- What was agreed to, whatever the plan becomes later.
  title jsonb not null,
  price_cents integer not null check (price_cents >= 100),
  every text not null check (every in ('month', 'year')),
  course_ids uuid[] not null,
  created_at timestamptz(3) not null default clock_timestamp(),
  started_at timestamptz(3),
  -- Periods are counted from here, so that one that began on the 31st comes back to the 31st.
  anchor_at timestamptz(3),
  periods integer not null default 0,
  paid_until timestamptz(3),
  -- The payment company's name for the first payment. Later ones are charged by it. No card is known to us.
  provider text,
  agreement text,
  charge_at timestamptz(3),
  tries integer not null default 0,
  cancelled_at timestamptz(3),
  ended_at timestamptz(3),
  check (num_nulls(started_at, anchor_at, paid_until) in (0, 3)),
  check (charge_at is null or (started_at is not null and cancelled_at is null and ended_at is null))
);
create unique index on app.subscriptions (person_id, plan_id) where ended_at is null;
create index on app.subscriptions (person_id, created_at desc, id desc);
create index on app.subscriptions (created_at desc, id desc);
create index on app.subscriptions (charge_at) where charge_at is not null;
create index on app.subscriptions (plan_id);
create trigger fixed after update or delete on app.subscriptions for each row execute function
  app.keep_unchanged('version', 'started_at', 'anchor_at', 'periods', 'paid_until', 'provider', 'agreement', 'charge_at', 'tries', 'cancelled_at', 'ended_at');

alter table app.orders add column subscription_id uuid references app.subscriptions (id);
create index on app.orders (subscription_id, created_at desc) where subscription_id is not null;
-- A renewal can wait for its money while the student buys something else.
drop index app.orders_person_id_idx;
create unique index orders_person_id_idx on app.orders (person_id) where state = 'awaitingPayment' and subscription_id is null;
create unique index on app.orders (subscription_id) where state = 'awaitingPayment' and subscription_id is not null;

-- Payments that our server asked for by itself, without a page.
create table app.subscription_charges (
  payment_id uuid primary key references app.payments (id),
  created_at timestamptz(3) not null default clock_timestamp()
);
create trigger fixed after update or delete on app.subscription_charges for each row execute function app.keep_unchanged();

alter table app.subscription_plans enable row level security;
alter table app.subscriptions enable row level security;
alter table app.subscription_charges enable row level security;

-- ---- Periods ----

-- By the calendar of Hong Kong. From 31 January a month goes to 28 February, and two go to 31 March.
create function app.period_end(p_anchor timestamptz, p_every text, p_count integer) returns timestamptz
  language sql stable
  return ((p_anchor at time zone 'Asia/Hong_Kong') + p_count * case p_every when 'year' then interval '1 year' else interval '1 month' end) at time zone 'Asia/Hong_Kong';

create function app.subscription_state(p_subscription app.subscriptions) returns text
  language sql stable security definer set search_path = ''
  begin atomic
    select case
      when p_subscription.ended_at is not null then 'ended'
      when p_subscription.started_at is null then case when exists (
        select from app.orders where subscription_id = p_subscription.id and app.order_state(state, held_until) in ('awaitingPayment', 'underReview')
      ) then 'awaitingPayment' else 'ended' end
      when p_subscription.paid_until <= clock_timestamp() and (p_subscription.cancelled_at is not null or p_subscription.charge_at is null) then 'ended'
      when p_subscription.paid_until <= clock_timestamp() - interval '3 days' then 'ended'
      when p_subscription.cancelled_at is not null then 'ending'
      when p_subscription.tries > 0 then 'paymentFailed'
      else 'active'
    end;
  end;

-- The order for the next period, with the price shared out among the courses by what they cost alone.
create function app.order_period(p_subscription app.subscriptions, p_key text, p_fingerprint text, p_locale text, p_hold interval) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_order uuid;
  v_until timestamptz(3) := clock_timestamp() + p_hold;
  v_from timestamptz := greatest(coalesce(p_subscription.paid_until, clock_timestamp()), clock_timestamp());
  v_terms integer := app.refund_terms();
begin
  if v_terms is null then raise exception 'no refund terms' using errcode = 'DS503'; end if;
  insert into app.orders (person_id, first_name, last_name, name_order, email, locale, subtotal_cents, refund_terms, request_key, request_fingerprint, pay_before, held_until, subscription_id)
    select users.id, profiles.first_name, profiles.last_name, profiles.name_order, users.email, coalesce(p_locale, users.language), p_subscription.price_cents, v_terms,
      p_key, p_fingerprint, v_until, v_until, p_subscription.id
    from identity.users join app.profiles on profiles.person_id = users.id where users.id = p_subscription.person_id
    returning id into strict v_order;
  with bought as (
    -- As they are now, also when nobody else can buy them any more.
    select wanted.place, latest.*, greatest(coalesce(latest.price_cents, 1), 1)::bigint as weight
    from unnest(p_subscription.course_ids) with ordinality wanted (id, place)
    cross join lateral (
      select course_id, number, content, type, price_cents from app.course_versions
      where course_id = wanted.id and state = 'published' and public_from <= clock_timestamp() order by number desc limit 1
    ) latest
  ), weighed as (
    select *, sum(weight) over (order by place) as until, sum(weight) over () as whole from bought
  ), lines as (
    insert into app.order_lines (order_id, position, course_id, course_number, title_en, title_zh, type, artwork, access_days, price_cents)
      select v_order, place, course_id, number, content -> 'title' ->> 'en', content -> 'title' ->> 'zh-HK', type, content ->> 'artwork',
        greatest(1, ceil(extract(epoch from app.period_end(v_from, p_subscription.every, 1) - v_from) / 86400))::integer,
        100 + app.share_of(p_subscription.price_cents - 100 * cardinality(p_subscription.course_ids), (until - weight)::bigint, until::bigint, whole::bigint)
      from weighed returning id, course_id, title_en, title_zh
  )
  insert into app.order_courses (line_id, course_id, position, title_en, title_zh) select id, course_id, 1, title_en, title_zh from lines;
  return v_order;
end $$;

-- Called when an order was paid. Null for an ordinary one, otherwise the end of what was paid for.
create function app.start_period(p_payment app.payments) returns timestamptz
  language plpgsql security definer set search_path = ''
as $$
declare
  v_known app.subscriptions;
  v_now timestamptz(3) := clock_timestamp();
begin
  select subscriptions.* into v_known from app.subscriptions join app.orders on orders.subscription_id = subscriptions.id where orders.id = p_payment.order_id for update of subscriptions;
  if not found then return null; end if;
  -- Paid after the end: the new period begins now, so that no paid day is lost.
  if v_known.paid_until is null or v_known.paid_until <= v_now then v_known.anchor_at := v_now; v_known.periods := 0; end if;
  v_known.periods := v_known.periods + 1;
  v_known.paid_until := app.period_end(v_known.anchor_at, v_known.every, v_known.periods);
  update app.subscriptions set started_at = coalesce(started_at, v_now), anchor_at = v_known.anchor_at, periods = v_known.periods, paid_until = v_known.paid_until,
      tries = 0, charge_at = case when cancelled_at is null then v_known.paid_until - interval '1 day' end, version = version + 1,
      -- Whoever paid on a page agreed there, perhaps with another card.
      provider = case when is_page then p_payment.provider else provider end, agreement = case when is_page then p_payment.reference else agreement end
    from (select not exists (select from app.subscription_charges where payment_id = p_payment.id)) paid (is_page)
    where id = v_known.id;
  return v_known.paid_until;
end $$;

-- ---- Referrals ----

alter table app.coupons add column referrer_id uuid references identity.users (id), add column holder_id uuid references identity.users (id), add check (num_nonnulls(referrer_id, holder_id) <= 1);
-- The code that a student gives to friends, one each.
create unique index on app.coupons (referrer_id) where referrer_id is not null;
-- What they got for it. Only they can use it.
create index on app.coupons (holder_id) where holder_id is not null;

create table app.referral_rewards (
  order_id uuid primary key references app.orders (id),
  coupon_id uuid not null unique references app.coupons (id),
  at timestamptz(3) not null default clock_timestamp()
);
alter table app.referral_rewards enable row level security;

-- Longer than a refund can be asked for.
create function app.referral_wait() returns interval language sql immutable return interval '14 days';

create function app.coupon_is_for(p_coupon app.coupons, p_person uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select case
      when num_nonnulls(p_coupon.referrer_id, p_coupon.holder_id) = 0 then true
      when coalesce(current_setting('app.referrals', true), '') <> 'on' then false
      when p_coupon.holder_id is not null then p_coupon.holder_id = p_person
      -- Only for a first purchase, and never for oneself.
      else p_coupon.referrer_id <> p_person and not exists (select from app.orders where person_id = p_person and state in ('paid', 'underReview'))
    end;
  end;

create function app.counts_for_referral(p_order uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select not exists (select from app.refunds where order_id = p_order and state not in ('refused', 'withdrawn'))
      and not exists (select from app.disputes join app.payments on payments.id = disputes.payment_id where payments.order_id = p_order and disputes.outcome is distinct from 'won');
  end;

-- As before. The access of a subscription ends with its period.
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
  insert into app.course_access (person_id, course_id, line_id, starts_at, ends_at)
    select v_order.person_id, courses.course_id, lines.id, start.at, coalesce(v_until, start.at + lines.access_days * interval '24 hours')
    from app.order_lines lines
    join app.order_courses courses on courses.line_id = lines.id
    cross join lateral (select greatest(v_now, courses.starts_at) as at) start
    where lines.order_id = v_id;
  -- A page for another try at the same order must not be paid as well.
  update app.payments set state = 'cancelled', updated_at = v_now where order_id = v_id and state = 'pending';
  delete from app.cart_items where person_id = v_order.person_id and list = 'items'
    and course_id in (select course_id from app.order_lines where order_id = v_id);
  delete from app.cart_coupons where person_id = v_order.person_id and code = v_order.coupon_code;
  insert into app.receipts (number, order_id, payment_id, issued_at, issuer)
    values (app.new_number('R'), v_id, p_payment, v_now, v_issuer);
  insert into app.notifications (person_id, kind, order_id, cause_id) values (v_order.person_id, 'orderPaid', v_id, p_payment);
  insert into app.outbox (kind, payment_id) values ('orderPaid', p_payment);
end $$;

-- As before. A subscription may have a course that the student also bought, and one that has ended takes no more money.
create or replace function app.can_give(p_order uuid) returns text
  language sql stable security definer set search_path = ''
  begin atomic
    select case
      when exists (select from app.orders join app.subscriptions on subscriptions.id = orders.subscription_id where orders.id = p_order and subscriptions.ended_at is not null) then 'orderEnded'
      when exists (select from app.orders where id = p_order and subscription_id is not null) then null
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

-- As before, without the renewals.
create or replace function app.replaceable_order(p_person uuid) returns uuid
  language sql stable security definer set search_path = ''
  begin atomic
    select orders.id from app.orders
    where person_id = p_person and state = 'awaitingPayment' and subscription_id is null
      and not exists (select from app.payments where order_id = orders.id and state = 'processing');
  end;

create or replace function app.place_order(p_basis text, p_locale text, p_key text, p_fingerprint text, p_hold interval) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.lock_student();
  v_order uuid := app.earlier_order(p_key, p_fingerprint);
  v_earlier app.orders;
  v_cart jsonb;
  v_until timestamptz(3);
begin
  if v_order is not null then return v_order; end if;
  perform from app.content_items
    where id in (
      select batches.batch_id from app.cart_batches batches join app.cart_items items using (person_id, course_id)
      where person_id = v_person and items.list = 'items'
    )
    order by id for update;
  perform from app.coupons where code = (select code from app.cart_coupons where person_id = v_person) for update;
  select * into v_earlier from app.orders where person_id = v_person and state = 'awaitingPayment' and subscription_id is null for update;
  if v_earlier.id is not null then
    if v_earlier.held_until > clock_timestamp()
      and exists (select from app.payments where order_id = v_earlier.id and state = 'processing') then
      raise exception 'the earlier order is being paid' using errcode = 'DS409';
    end if;
    update app.payments set state = 'cancelled', updated_at = clock_timestamp() where order_id = v_earlier.id and state = 'pending';
    update app.orders set version = version + 1,
        state = case when held_until <= clock_timestamp() then 'expired' else 'cancelled' end
      where id = v_earlier.id;
  end if;

  -- A statement of its own, after the locks, so that it counts what others have just taken.
  v_cart := app.cart_of(v_person);
  if v_cart -> 'refundTerms' = 'null' then raise exception 'no refund terms' using errcode = 'DS503'; end if;
  if v_cart ->> 'basis' is distinct from p_basis or p_basis is null then
    raise exception 'the cart is not what they saw' using errcode = 'DS409';
  end if;

  v_until := clock_timestamp() + p_hold;
  insert into app.orders (person_id, first_name, last_name, name_order, email, locale, subtotal_cents, discount_cents,
      coupon_id, coupon_code, refund_terms, request_key, request_fingerprint, pay_before, held_until)
    select v_person, profiles.first_name, profiles.last_name, profiles.name_order, users.email, p_locale, sums.price, sums.discount,
      (v_cart ->> 'couponId')::uuid, case when v_cart ->> 'couponId' is not null then v_cart -> 'coupon' ->> 'code' end,
      (v_cart ->> 'refundTerms')::integer, p_key, p_fingerprint, v_until, v_until
    from identity.users
    join app.profiles on profiles.person_id = users.id
    cross join lateral (
      select sum((item ->> 'priceCents')::integer) as price, sum((item ->> 'discountCents')::integer) as discount
      from jsonb_array_elements(v_cart -> 'items') item
    ) sums
    where users.id = v_person
    returning id into strict v_order;
  insert into app.order_lines (order_id, position, course_id, course_number, title_en, title_zh, type, artwork, access_days,
      price_cents, discount_cents)
    select v_order, place, (item ->> 'courseId')::uuid, (item ->> 'number')::integer, item -> 'title' ->> 'en',
      item -> 'title' ->> 'zh-HK', item ->> 'type', item ->> 'artwork', (item ->> 'accessDays')::integer,
      (item ->> 'priceCents')::integer, (item ->> 'discountCents')::integer
    from jsonb_array_elements(v_cart -> 'items') with ordinality as line (item, place);
  insert into app.order_courses (line_id, course_id, position, title_en, title_zh, batch_id, batch_title_en, batch_title_zh,
      timetable_en, timetable_zh, starts_at)
    select lines.id, (part ->> 'courseId')::uuid, given.position, part -> 'title' ->> 'en', part -> 'title' ->> 'zh-HK',
      (part -> 'batch' ->> 'id')::uuid, part -> 'batch' -> 'title' ->> 'en', part -> 'batch' -> 'title' ->> 'zh-HK',
      part -> 'batch' -> 'timetable' ->> 'en', part -> 'batch' -> 'timetable' ->> 'zh-HK', app.utc_time(part -> 'batch' ->> 'startsAt')
    from jsonb_array_elements(v_cart -> 'items') with ordinality as line (item, place)
    join app.order_lines lines on lines.order_id = v_order and lines.position = place
    cross join lateral jsonb_array_elements(item -> 'parts') with ordinality as given (part, position);
  return v_order;
end $$;

-- As before. A code of a student is good for whoever it is for, while referrals are on.
create or replace function app.cart_of(p_person uuid) returns jsonb
  language plpgsql stable security definer set search_path = ''
as $$
declare
  v_except uuid := app.replaceable_order(p_person);
  v_items jsonb := app.cart_list(p_person, 'items', v_except);
  v_code text := (select code from app.cart_coupons where person_id = p_person);
  v_terms integer := app.refund_terms();
  v_coupon app.coupons;
  v_problem text;
  v_shares integer[];
begin
  if v_code is not null then
    select * into v_coupon from app.coupons where code = v_code;
    v_problem := case
      when v_coupon.id is null or v_coupon.is_paused or clock_timestamp() < v_coupon.starts_at or clock_timestamp() >= v_coupon.ends_at
        or app.coupon_uses(v_coupon.id, null, v_except) >= v_coupon.maximum_uses
        or not app.coupon_is_for(v_coupon, p_person) then 'notValid'
      when app.coupon_uses(v_coupon.id, p_person, v_except) >= v_coupon.maximum_uses_each then 'alreadyUsed'
    end;
    if v_problem is null and jsonb_array_length(v_items) > 0 then
      v_shares := app.coupon_shares(array(
        select case
          when (v_coupon.course_ids is null or (item ->> 'courseId')::uuid = any (v_coupon.course_ids))
            and (item ->> 'type' <> 'bundle' or v_coupon.works_on_bundles)
          then (item ->> 'priceCents')::integer
        end
        from jsonb_array_elements(v_items) with ordinality as line (item, place) order by place
      ), v_coupon.percent, v_coupon.amount_cents);
      if (select sum(share) from unnest(v_shares) share) = 0 then v_problem := 'notForTheseCourses'; end if;
    end if;
    if v_problem is null and v_shares is not null then
      v_items := (
        select jsonb_agg(item || jsonb_build_object('discountCents', v_shares[place]) order by place)
        from jsonb_array_elements(v_items) with ordinality as line (item, place)
      );
    end if;
  end if;
  return jsonb_build_object(
    'items', v_items,
    'later', app.cart_list(p_person, 'later', v_except),
    'hiddenCount', (
      select count(*) from app.cart_items items
      where person_id = p_person and not exists (select from app.public_courses courses where courses.id = items.course_id)
    ),
    'coupon', case when v_code is not null then jsonb_build_object('code', v_code, 'problem', v_problem) end,
    'couponId', case when v_problem is null then v_coupon.id end,
    'refundTerms', v_terms,
    'unpaidOrderId', (
      select id from app.orders where person_id = p_person and app.order_state(state, held_until) = 'awaitingPayment' and subscription_id is null
    ),
    'basis', case when v_terms is not null and jsonb_array_length(v_items) > 0
      and not exists (select from jsonb_array_elements(v_items) item where item -> 'problems' <> '[]')
    then (
      select jsonb_build_array(v_terms, case when v_problem is null then v_coupon.id end, jsonb_agg(jsonb_build_array(
        item -> 'courseId', item -> 'number', item -> 'accessDays', item -> 'priceCents', item -> 'discountCents', (
          select jsonb_agg(jsonb_build_array(part -> 'courseId', part -> 'chosenBatchId', part -> 'batchNumber') order by position)
          from jsonb_array_elements(item -> 'parts') with ordinality as given (part, position)
        )
      ) order by place))::text
      from jsonb_array_elements(v_items) with ordinality as line (item, place)
    ) end
  );
end $$;

-- As before. It also says whether the company is to keep the way of paying.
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

-- As before. Whoever cancels a payment for a subscription does not want it any more.
create or replace function app.cancel_order(p_order uuid) returns void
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
  perform app.stop_subscription(v_order.subscription_id);
end $$;


-- ---- What a student does ----

create function app.stop_subscription(p_id uuid) returns void
  language sql security definer set search_path = ''
  begin atomic
    update app.subscriptions set cancelled_at = clock_timestamp(), charge_at = null, version = version + 1, ended_at = case when started_at is null then clock_timestamp() end
      where id = p_id and cancelled_at is null and ended_at is null;
  end;

create function app.start_subscription(p_plan uuid, p_version integer, p_key text, p_fingerprint text, p_hold interval) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.lock_student();
  v_order uuid := app.earlier_order(p_key, p_fingerprint);
  v_plan app.subscription_plans;
  v_known app.subscriptions;
begin
  if v_order is not null then return v_order; end if;
  select * into v_plan from app.subscription_plans where id = p_plan and is_open for share;
  if not found then raise exception 'no such plan' using errcode = 'DS404'; end if;
  if v_plan.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  select * into v_known from app.subscriptions where person_id = v_person and plan_id = p_plan and ended_at is null for update;
  if found then
    if app.subscription_state(v_known) not in ('awaitingPayment', 'ended')
      or exists (select from app.payments join app.orders on orders.id = payments.order_id where orders.subscription_id = v_known.id and (payments.state = 'processing' or orders.state = 'underReview')) then
      raise exception 'they have it already' using errcode = 'DS409';
    end if;
    update app.payments set state = 'cancelled', updated_at = clock_timestamp() where state = 'pending' and order_id in (select id from app.orders where subscription_id = v_known.id);
    update app.orders set state = case when held_until <= clock_timestamp() then 'expired' else 'cancelled' end, version = version + 1 where subscription_id = v_known.id and state = 'awaitingPayment';
    update app.subscriptions set ended_at = clock_timestamp(), charge_at = null, version = version + 1 where id = v_known.id;
  end if;
  insert into app.subscriptions (person_id, plan_id, title, price_cents, every, course_ids)
    values (v_person, p_plan, v_plan.title, v_plan.price_cents, v_plan.every, v_plan.course_ids) returning * into v_known;
  return app.order_period(v_known, p_key, p_fingerprint, null, p_hold);
end $$;

-- Never refused, also with an old version. Money that is on its way still gives its period, and is the last.
create function app.cancel_subscription(p_id uuid) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.lock_student();
begin
  if not exists (select from app.subscriptions where id = p_id and person_id = v_person) then raise exception 'no such subscription' using errcode = 'DS404'; end if;
  -- Orders and payments first, as everywhere.
  perform from app.orders where subscription_id = p_id and state = 'awaitingPayment' for update;
  update app.payments set state = 'cancelled', updated_at = clock_timestamp()
    where state = 'pending' and order_id in (select id from app.orders where subscription_id = p_id and state = 'awaitingPayment');
  update app.orders set state = case when held_until <= clock_timestamp() then 'expired' else 'cancelled' end, version = version + 1
    where subscription_id = p_id and state = 'awaitingPayment' and not exists (select from app.payments where order_id = orders.id and state = 'processing');
  if exists (select from app.orders where subscription_id = p_id and state in ('awaitingPayment', 'underReview')) then
    update app.subscriptions set cancelled_at = clock_timestamp(), charge_at = null, version = version + 1 where id = p_id and cancelled_at is null and ended_at is null;
  else
    perform app.stop_subscription(p_id);
  end if;
end $$;

create view app.my_subscriptions with (security_barrier) as
  select known.id, known.version, known.plan_id, known.title, known.price_cents, known.every, now_is.state, known.started_at, known.paid_until, known.created_at,
    case now_is.state when 'active' then known.paid_until - interval '1 day' when 'paymentFailed' then known.charge_at end as renews_at,
    known.cancelled_at is null and now_is.state in ('awaitingPayment', 'active', 'paymentFailed') as can_cancel
  from app.subscriptions known cross join lateral (select app.subscription_state(known) as state) now_is
  where known.person_id = (select app.current_person());

create view app.open_plans with (security_barrier) as
  select id, version, title, description, price_cents, every, course_ids, is_open, created_at from app.subscription_plans where is_open;

-- ---- Staff ----

create function app.manages_subscriptions() returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select app.holds('finance') or app.holds('admin');
  end;

-- Null for everyone else.
create function app.subscriber_name(p_person uuid) returns text
  language sql stable security definer set search_path = ''
  begin atomic
    select case when app.manages_subscriptions() then app.shown_name(p_person) end;
  end;

create view app.managed_plans with (security_barrier) as
  select id, version, title, description, price_cents, every, course_ids, is_open, created_at from app.subscription_plans where (select app.manages_subscriptions());

create view app.managed_subscriptions with (security_barrier) as
  select known.id, known.version, known.plan_id, known.title, known.price_cents, known.every, now_is.state, known.started_at, known.paid_until, known.created_at,
    case now_is.state when 'active' then known.paid_until - interval '1 day' when 'paymentFailed' then known.charge_at end as renews_at,
    -- Only the student cancels.
    false as can_cancel, known.person_id, app.subscriber_name(known.person_id) as person_name, users.email
  from app.subscriptions known join identity.users on users.id = known.person_id cross join lateral (select app.subscription_state(known) as state) now_is
  where (select app.manages_subscriptions());

-- A new plan is closed. Its courses are sold one by one, so a bundle cannot be in it.
create function app.save_plan(p_id uuid, p_version integer, p_plan jsonb, p_open boolean, p_proved boolean, p_request text) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_known app.subscription_plans;
  v_courses uuid[] := app.uuid_list(p_plan -> 'courseIds');
  v_price integer := (p_plan ->> 'priceCents')::integer;
  v_wrong jsonb;
  v_id uuid := p_id;
begin
  if not app.manages_subscriptions() then raise exception 'not theirs' using errcode = 'DS403'; end if;
  if not p_proved then raise exception 'needs proof' using errcode = 'DS401'; end if;
  if p_id is not null then
    select * into v_known from app.subscription_plans where id = p_id for update;
    if not found then raise exception 'no such plan' using errcode = 'DS404'; end if;
    if v_known.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  end if;
  select jsonb_agg(app.field(path, 'INVALID_FORMAT')) into v_wrong from (
    select 'courseIds.' || place - 1 from unnest(v_courses) with ordinality given (id, place)
      where not exists (select from app.public_courses courses where courses.id = given.id and courses.type <> 'bundle' and courses.price_cents is not null)
        or place > array_position(v_courses, given.id)
    -- At least one dollar for each course, as in every order.
    union all select 'priceCents' where v_price < 100 * cardinality(v_courses)
  ) wrong (path);
  if v_wrong is not null then perform app.refuse_fields(v_wrong); end if;
  if p_id is null then
    insert into app.subscription_plans (title, description, price_cents, every, course_ids)
      values (p_plan -> 'title', p_plan -> 'description', v_price, p_plan ->> 'every', v_courses) returning id into v_id;
  else
    update app.subscription_plans set title = p_plan -> 'title', description = p_plan -> 'description', price_cents = v_price, every = p_plan ->> 'every', course_ids = v_courses,
      is_open = p_open, version = version + 1 where id = p_id;
  end if;
  insert into app.audit_events (action, actor_id, record_id, request_id) values (case when p_id is null then 'commerce.planAdded' else 'commerce.planSaved' end, app.current_person(), v_id, p_request);
  return v_id;
end $$;

-- ---- Renewals ----

-- Which payments to ask the company for now. Everything is saved before it is asked, and asked again with the same
-- payment until there is an answer, so a repeated wake-up charges once. Null is one that could not be ordered. Without a provider nothing is charged.
create function app.take_renewals(p_provider text, p_most integer) returns setof jsonb
  language plpgsql security definer set search_path = ''
as $$
declare
  v_due record;
  v_known app.subscriptions;
  v_order app.orders;
  v_payment app.payments;
  v_key text;
  v_id uuid;
begin
  for v_due in select id, person_id from app.subscriptions where charge_at <= clock_timestamp() order by charge_at limit p_most loop
    -- The same lock as every purchase of this person. Whoever has it now is looked at next time.
    continue when not pg_try_advisory_xact_lock(hashtextextended('buying:' || v_due.person_id, 0));
    select * into v_known from app.subscriptions where id = v_due.id and charge_at <= clock_timestamp() for update;
    continue when not found;
    v_key := 'renewal:' || v_known.id || ':' || extract(epoch from v_known.paid_until)::bigint;
    select * into v_order from app.orders where request_key = v_key and person_id = v_known.person_id;
    if v_known.paid_until <= clock_timestamp() - interval '3 days' or v_order.state in ('cancelled', 'expired')
      or exists (select from app.payments where order_id = v_order.id and state = 'paid') then
      -- Too late, or it was tried enough. Nobody is charged for a time long after they last had it.
      update app.subscriptions set charge_at = null, version = version + 1, ended_at = case when paid_until <= clock_timestamp() then clock_timestamp() end where id = v_known.id;
      continue;
    end if;
    -- Whoever is blocked cannot use it or cancel it, so nothing is charged. It ends as above, unless they are let in again before.
    if app.is_blocked(v_known.person_id) or p_provider is distinct from v_known.provider or v_known.agreement is null or app.refund_terms() is null then
      update app.subscriptions set charge_at = clock_timestamp() + interval '12 hours' where id = v_known.id;
      continue;
    end if;
    if v_order.id is null then
      begin
        v_id := app.order_period(v_known, v_key, 'renewal', null, interval '4 days');
        perform app.check_order(v_id);
        select * into v_order from app.orders where id = v_id;
      exception when others then
        -- One that cannot be ordered must not hold up everybody else's. The server logs it.
        update app.subscriptions set charge_at = clock_timestamp() + interval '12 hours' where id = v_known.id;
        return next null;
        continue;
      end;
    end if;
    select * into v_payment from app.payments where order_id = v_order.id and state in ('pending', 'processing');
    if v_payment.state = 'processing' or (v_payment.id is not null and not exists (select from app.subscription_charges where payment_id = v_payment.id)) then
      -- The company works on it, or the student is paying on a page.
      update app.subscriptions set charge_at = clock_timestamp() + interval '1 hour' where id = v_known.id;
      continue;
    end if;
    if v_payment.id is null then
      insert into app.payments (order_id, provider, amount_cents, closes_at) values (v_order.id, p_provider, v_order.total_cents, v_order.pay_before) returning * into v_payment;
      insert into app.subscription_charges (payment_id) values (v_payment.id);
    end if;
    update app.subscriptions set charge_at = clock_timestamp() + interval '10 minutes' where id = v_known.id;
    return next jsonb_build_object('paymentId', v_payment.id, 'agreement', v_known.agreement, 'orderNumber', v_order.number, 'amountCents', v_payment.amount_cents, 'currency', v_payment.currency);
  end loop;
end $$;

-- A charge that failed is tried on the next two days. After the third the subscription ends with what is paid.
create function app.note_failed_charge() returns trigger
  language plpgsql security definer set search_path = ''
as $$
declare
  v_known app.subscriptions;
begin
  if not exists (select from app.subscription_charges where payment_id = new.id) then return null; end if;
  update app.subscriptions set tries = tries + 1, version = version + 1, charge_at = case when tries < 2 then clock_timestamp() + interval '1 day' end
    where id = (select subscription_id from app.orders where id = new.order_id) and cancelled_at is null and ended_at is null returning * into v_known;
  if v_known.id is not null and v_known.charge_at is null then
    update app.orders set state = 'cancelled', version = version + 1 where id = new.order_id and state = 'awaitingPayment';
  end if;
  return null;
end $$;
create trigger charge_failed after update of state on app.payments for each row
  when (new.state in ('failed', 'cancelled', 'expired') and old.state is distinct from new.state) execute function app.note_failed_charge();

-- Money that went back, a course that staff took away or moved: nobody goes on paying for that.
create function app.end_subscription_with_access() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  update app.subscriptions set ended_at = clock_timestamp(), charge_at = null, version = version + 1
    where ended_at is null and id = (select orders.subscription_id from app.orders join app.order_lines lines on lines.order_id = orders.id where lines.id = new.line_id)
      and paid_until <= new.ends_at;
  return null;
end $$;
create trigger ends_subscription after update of withdrawn_at on app.course_access for each row
  when (old.withdrawn_at is null and new.withdrawn_at is not null and new.source = 'order') execute function app.end_subscription_with_access();

-- ---- What a referral gives ----

create function app.my_referral(p_amount integer) returns jsonb
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.lock_student();
  v_code app.coupons;
begin
  select * into v_code from app.coupons where referrer_id = v_person;
  if not found then
    insert into app.coupons (code, name, amount_cents, starts_at, ends_at, maximum_uses_each, works_on_bundles, referrer_id)
      values (app.new_number('FRIEND'), 'Referral', p_amount, clock_timestamp(), clock_timestamp() + interval '20 years', 1, true, v_person) returning * into v_code;
  end if;
  return (
    select jsonb_build_object('code', v_code.code,
      'used', count(*) filter (where orders.id is not null),
      'waiting', count(*) filter (where rewards.order_id is null and app.counts_for_referral(orders.id)),
      'coupons', (
        select coalesce(jsonb_agg(jsonb_build_object('code', given.code, 'amountCents', given.amount_cents, 'endsAt', to_char(given.ends_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
          'isUsed', app.coupon_uses(given.id, null, null) > 0) order by given.created_at desc), '[]')
        from (select * from app.coupons where holder_id = v_person order by created_at desc limit 50) given
      ))
    from app.orders left join app.referral_rewards rewards on rewards.order_id = orders.id where orders.coupon_id = v_code.id and orders.state = 'paid'
  );
end $$;

-- One coupon for each friend whose first order stayed paid.
create function app.reward_referrals(p_amount integer, p_most integer) returns integer
  language plpgsql security definer set search_path = ''
as $$
declare
  v_due record;
  v_coupon uuid;
  v_count integer := 0;
begin
  for v_due in
    select orders.id, codes.referrer_id from app.orders join app.coupons codes on codes.id = orders.coupon_id
      where codes.referrer_id is not null and not codes.is_paused and orders.state = 'paid' and orders.paid_at <= clock_timestamp() - app.referral_wait() and app.counts_for_referral(orders.id)
        and not exists (select from app.referral_rewards where order_id = orders.id)
      order by orders.paid_at limit p_most for update of orders skip locked
  loop
    -- Another server may have been here since the list was made.
    continue when exists (select from app.referral_rewards where order_id = v_due.id);
    insert into app.coupons (code, name, amount_cents, starts_at, ends_at, maximum_uses, maximum_uses_each, works_on_bundles, holder_id)
      values (app.new_number('THANKS'), 'Referral reward', p_amount, clock_timestamp(), clock_timestamp() + interval '1 year', 1, 1, true, v_due.referrer_id) returning id into v_coupon;
    insert into app.referral_rewards (order_id, coupon_id) values (v_due.id, v_coupon);
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

create function app.copy_of_offers(p_person uuid) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    select jsonb_build_object(
      'subscriptions', (
        select jsonb_agg(jsonb_build_object('title', known.title, 'priceCents', known.price_cents, 'every', known.every, 'startedAt', known.started_at, 'paidUntil', known.paid_until, 'cancelledAt', known.cancelled_at, 'endedAt', known.ended_at) order by known.created_at)
        from app.subscriptions known where known.person_id = p_person
      ),
      'referralCodes', (select jsonb_agg(jsonb_build_object('code', code, 'amountCents', amount_cents, 'endsAt', ends_at) order by created_at) from app.coupons where p_person in (referrer_id, holder_id))
    );
  end;

-- Marketing's list has only their own.
create or replace view app.managed_coupons with (security_barrier) as
  select coupons.id, coupons.version, coupons.code, coupons.name, coupons.percent, coupons.amount_cents, coupons.starts_at, coupons.ends_at, coupons.maximum_uses, coupons.maximum_uses_each, coupons.course_ids, coupons.works_on_bundles, coupons.is_paused, coupons.created_at, uses.count as used_count, exists (select from app.orders where coupon_id = coupons.id) as code_fixed,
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
  where (select app.manages_coupons()) and referrer_id is null and holder_id is null;

create or replace function app.save_coupon(p_coupon uuid, p_version integer, p_settings jsonb, p_proved boolean, p_request text) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_old app.coupons;
  v_new app.coupons;
begin
  if not app.manages_coupons() then raise exception 'not allowed' using errcode = 'DS403'; end if;
  if not p_proved then raise exception 'needs proof' using errcode = 'DS401'; end if;
  if p_coupon is not null then
    select * into v_old from app.coupons where id = p_coupon and referrer_id is null and holder_id is null for update;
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

-- As before, with these two.
create or replace function app.take_copy() returns table (id uuid, content text)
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
  return query select v_known.id, jsonb_pretty(jsonb_build_object('madeAt', clock_timestamp()) || app.personal_copy(v_known.person_id) || app.copy_of_offers(v_known.person_id));
end $$;

-- As before, and renewals and rewards.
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
    select clock_timestamp() where exists (select from app.files where unused_since = '-infinity' and removing_at is null)
    union all
    select charge_at from app.subscriptions where charge_at is not null
    union all
    select orders.paid_at + app.referral_wait() from app.orders join app.coupons on coupons.id = orders.coupon_id
      where coupons.referrer_id is not null and orders.state = 'paid' and orders.paid_at + app.referral_wait() > clock_timestamp();
  end;

grant select on app.my_subscriptions, app.open_plans, app.managed_plans, app.managed_subscriptions to dse_request;
-- The state is worked out inside the views, which are only about one's own or for staff.
grant execute on function app.subscription_state to dse_request;
grant execute on function app.start_subscription, app.cancel_subscription, app.save_plan, app.my_referral, app.manages_subscriptions, app.subscriber_name to dse_request;
grant execute on function app.take_renewals, app.reward_referrals to dse_jobs;
