-- The cart, coupons, prices and places.
-- The cart holds identifiers only. One function, `app.cart_of`, works out every price and problem, for the page and for
-- the order. Nothing here is counted twice: places and coupon uses are read from the orders themselves, so a hold that
-- has ended is free at the next read.
-- Locks are always taken in this order: the student, batches by identifier, the coupon, the order.

create table app.coupons (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1 check (version > 0),
  code text not null unique check (code ~ '^[A-Z0-9]+(-[A-Z0-9]+)*$'),
  -- For staff only.
  name text not null check (name <> ''),
  percent integer check (percent between 1 and 90),
  amount_cents integer check (amount_cents >= 100),
  starts_at timestamptz(3) not null,
  ends_at timestamptz(3) not null,
  -- Null for no limit.
  maximum_uses integer check (maximum_uses > 0),
  maximum_uses_each integer not null check (maximum_uses_each > 0),
  -- Null for every course.
  course_ids uuid[] check (cardinality(course_ids) > 0),
  works_on_bundles boolean not null,
  is_paused boolean not null default false,
  created_at timestamptz(3) not null default now(),
  check (num_nonnulls(percent, amount_cents) = 1),
  check (ends_at > starts_at)
);
create index on app.coupons (created_at desc, id desc);
alter table app.coupons enable row level security;

alter table app.orders
  add column coupon_id uuid references app.coupons,
  add constraint orders_coupon_check check ((coupon_id is null) = (coupon_code is null));
create index on app.orders (coupon_id) where coupon_id is not null;

create table app.cart_items (
  person_id uuid not null references identity.users on delete cascade,
  course_id uuid not null references app.courses,
  list text not null check (list in ('items', 'later')),
  added_at timestamptz(3) not null default now(),
  primary key (person_id, course_id)
);
create index on app.cart_items (course_id);
alter table app.cart_items enable row level security;

-- The batch chosen for a course, or for each course of a bundle.
create table app.cart_batches (
  person_id uuid not null,
  course_id uuid not null,
  part_id uuid not null references app.courses,
  batch_id uuid not null references app.content_items,
  primary key (person_id, course_id, part_id),
  foreign key (person_id, course_id) references app.cart_items on delete cascade
);
create index on app.cart_batches (part_id);
create index on app.cart_batches (batch_id);
alter table app.cart_batches enable row level security;

-- What the student typed, also when it does not work.
create table app.cart_coupons (
  person_id uuid primary key references identity.users on delete cascade,
  code text not null check (code <> '')
);
alter table app.cart_coupons enable row level security;

-- ---- Places ----

-- Whether an order keeps its places and its coupon use.
create function app.holds_places(p_state text, p_held_until timestamptz) returns boolean
  language sql stable
  return p_state = 'paid' or (p_state = 'awaitingPayment' and p_held_until > clock_timestamp());

-- Sold and held. An order takes one place in a batch, however many of its lines use it. A course that was paid back in
-- full has lost its access, and then its place is free. `p_except` is an order to leave out.
create function app.places_taken(p_batch uuid, p_except uuid default null) returns integer
  language sql stable security definer set search_path = ''
  begin atomic
    select count(distinct orders.id)::integer
    from app.order_courses courses
    join app.order_lines lines on lines.id = courses.line_id
    join app.orders on orders.id = lines.order_id
    left join app.course_access access on access.line_id = courses.line_id and access.course_id = courses.course_id
    where courses.batch_id = p_batch and orders.id is distinct from p_except
      and app.holds_places(orders.state, orders.held_until) and access.withdrawn_at is null;
  end;

-- A smaller size that is planned for later counts already. Otherwise the batch would be oversold when it arrives.
-- A withdrawn batch still has its places, for a payment that arrives late.
create function app.places_left(p_batch uuid, p_except uuid default null) returns integer
  language sql stable security definer set search_path = ''
  begin atomic
    select greatest(0, coalesce((
      select min((versions.content ->> 'places')::integer)
      from app.content_versions versions
      where versions.item_id = p_batch and versions.state = 'published'
        and versions.number >= (
          select max(seen.number) from app.content_versions seen
          where seen.item_id = p_batch and seen.state = 'published' and seen.public_from <= now()
        )
    ), 0) - app.places_taken(p_batch, p_except));
  end;

create function app.check_batch_size() returns trigger
  language plpgsql security definer set search_path = ''
as $$
declare
  v_taken integer;
begin
  if new.state <> 'published' or not exists (select from app.content_items where id = new.item_id and kind = 'batches') then return new; end if;
  -- Whoever publishes holds the lock on the batch, and so does whoever sells a place.
  v_taken := app.places_taken(new.item_id);
  if (new.content ->> 'places')::integer < v_taken then
    perform app.refuse_fields(jsonb_build_array(app.field('places', 'OUT_OF_RANGE') || jsonb_build_object('min', v_taken, 'max', 1000)));
  end if;
  return new;
end $$;
create trigger batch_size before insert or update of state, content on app.content_versions
  for each row execute function app.check_batch_size();

-- ---- Enrolment ----

-- The version of the refund terms that visitors see. Nothing is sold without one.
create function app.refund_terms() returns integer
  language sql stable security definer set search_path = ''
  begin atomic
    select number from app.public_content where kind = 'pages' and slug = 'refunds';
  end;

-- Whether a course is sold by batch. A draft or a withdrawn batch counts, so that a course never becomes unlimited by
-- mistake. One that was archived before anyone saw it does not.
create function app.has_batches(p_course uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select exists (
      select from app.content_items items
      cross join lateral (
        select versions.course_id from app.content_versions versions
        where versions.item_id = items.id order by versions.number desc limit 1
      ) newest
      where items.kind = 'batches' and not (items.archived and coalesce(items.first_public_at > now(), true))
        and (newest.course_id = p_course or exists (
          select from app.live_content live where live.id = items.id and live.course_id = p_course
        ))
    );
  end;

create function app.had_public_batch(p_course uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select exists (
      select from app.content_versions versions join app.content_items items on items.id = versions.item_id
      where items.kind = 'batches' and versions.course_id = p_course and versions.state = 'published' and versions.public_from <= now()
    );
  end;

drop function app.batch_enrolment(timestamptz);
create function app.batch_enrolment(p_batch uuid, p_closes_at timestamptz, p_selling boolean) returns text
  language sql stable security definer set search_path = ''
  begin atomic
    select case
      when p_closes_at <= clock_timestamp() then 'closed'
      when not p_selling or app.refund_terms() is null then 'notOpenYet'
      when app.places_left(p_batch) > 0 then 'open'
      else 'full'
    end;
  end;

-- One course, not looking inside a bundle.
create function app.single_enrolment(p_course uuid, p_selling boolean) returns text
  language sql stable security definer set search_path = ''
  begin atomic
    select case
      when not app.has_batches(p_course) then case when p_selling and app.refund_terms() is not null then 'open' else 'notOpenYet' end
      when 'open' = any (batches.states) then 'open'
      when 'full' = any (batches.states) then 'full'
      when 'notOpenYet' = any (batches.states) or not app.had_public_batch(p_course) then 'notOpenYet'
      else 'closed'
    end
    from (
      select array_agg(app.batch_enrolment(id, closes_at, p_selling)) as states
      from app.live_content where kind = 'batches' and course_id = p_course
    ) batches;
  end;

-- `p_selling` says that this server has a payment company.
drop function app.course_enrolment(uuid);
create function app.course_enrolment(p_course uuid, p_selling boolean) returns text
  language sql stable security definer set search_path = ''
  begin atomic
    select case
      when 'notOpenYet' = any (parts.states) then 'notOpenYet'
      when 'closed' = any (parts.states) then 'closed'
      when 'full' = any (parts.states) then 'full'
      else 'open'
    end
    from (
      select array_agg(app.single_enrolment(part.id, p_selling)) as states
      from unnest(coalesce(
        (select live.bundled_ids from app.live_courses live where live.id = p_course and live.type = 'bundle'), array[p_course]
      )) part (id)
    ) parts;
  end;

-- ---- Coupons ----

-- Paid orders, and unpaid ones that still hold a use.
create function app.coupon_uses(p_coupon uuid, p_person uuid, p_except uuid) returns integer
  language sql stable security definer set search_path = ''
  begin atomic
    select count(*)::integer from app.orders
    where coupon_id = p_coupon and (p_person is null or person_id = p_person) and id is distinct from p_except
      and app.holds_places(state, held_until);
  end;

-- ---- The cart ----

-- The student's own unpaid order, unless its payment is being processed. A new checkout replaces it, so its places and
-- its coupon use do not stand in their own way.
create function app.replaceable_order(p_person uuid) returns uuid
  language sql stable security definer set search_path = ''
  begin atomic
    select orders.id from app.orders
    where person_id = p_person and state = 'awaitingPayment'
      and not exists (select from app.payments where order_id = orders.id and state = 'processing');
  end;

-- They can open it now, or will when a batch starts.
create function app.owns_course(p_person uuid, p_course uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select exists (
      select from app.course_access
      where person_id = p_person and course_id = p_course and withdrawn_at is null and ends_at > clock_timestamp()
    );
  end;

-- A batch as the cart shows it.
create function app.batch_choice(p_batch uuid, p_content jsonb, p_except uuid) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    select jsonb_build_object(
      'id', p_batch,
      'title', p_content -> 'title',
      'timetable', p_content -> 'timetable',
      'startsAt', p_content -> 'startsAt',
      'enrolmentClosesAt', p_content -> 'enrolmentClosesAt',
      'placesLeft', app.places_left(p_batch, p_except)
    );
  end;

-- One course that an item gives, with its batches and what is wrong, if anything.
create function app.cart_part(p_person uuid, p_item uuid, p_part uuid, p_except uuid) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    select jsonb_build_object(
      'courseId', p_part,
      'title', courses.content -> 'title',
      'priceCents', courses.price_cents,
      'isOwned', app.owns_course(p_person, p_part),
      'batches', coalesce(options.list, '[]'),
      'chosenBatchId', case when sold.by_batch then chosen.batch_id end,
      -- The batch as the order will keep it.
      'batch', case when sold.by_batch then picked.batch end,
      'batchNumber', case when sold.by_batch then picked.number end,
      'problem', case
        when not sold.by_batch then null
        when chosen.batch_id is null and options.list is null then 'notOpen'
        when chosen.batch_id is null then 'batchNeeded'
        when picked.batch is null then 'batchClosed'
        when (picked.batch ->> 'placesLeft')::integer <= 0 then 'batchFull'
      end
    )
    from app.public_courses courses
    cross join lateral (select app.has_batches(p_part) as by_batch) sold
    left join app.cart_batches chosen on chosen.person_id = p_person and chosen.course_id = p_item and chosen.part_id = p_part
    left join lateral (
      select jsonb_agg(app.batch_choice(batches.id, batches.content, p_except) order by batches.starts_at, batches.id) as list
      from app.public_content batches
      where batches.kind = 'batches' and batches.course_id = p_part and batches.closes_at > clock_timestamp()
    ) options on sold.by_batch
    left join lateral (
      select batches.number, app.batch_choice(batches.id, batches.content, p_except) as batch
      from app.public_content batches
      where batches.id = chosen.batch_id and batches.kind = 'batches' and batches.course_id = p_part
        and batches.closes_at > clock_timestamp()
    ) picked on true
    where courses.id = p_part;
  end;

-- Everything on one of the lists, oldest first.
create function app.cart_list(p_person uuid, p_list text, p_except uuid) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    select coalesce(jsonb_agg(jsonb_build_object(
      'courseId', courses.id,
      'number', courses.number,
      'slug', courses.slug,
      'title', courses.content -> 'title',
      'type', courses.type,
      'artwork', courses.content -> 'artwork',
      'accessDays', courses.content -> 'accessDays',
      'priceCents', courses.price_cents,
      'discountCents', 0,
      'separateCents', case when courses.type = 'bundle' then (
        select sum((part ->> 'priceCents')::integer) from jsonb_array_elements(given.parts) part
      ) end,
      'parts', given.parts,
      'problems', to_jsonb(array(
        select distinct part ->> 'problem' from jsonb_array_elements(given.parts) part where part ->> 'problem' is not null
        union all
        select 'alreadyOwned' where not exists (
          select from jsonb_array_elements(given.parts) part where not (part ->> 'isOwned')::boolean
        )
      ))
    ) order by items.added_at, courses.id), '[]')
    from app.cart_items items
    join app.public_courses courses on courses.id = items.course_id
    cross join lateral (
      select jsonb_agg(app.cart_part(p_person, courses.id, part.id, p_except) order by part.position) as parts
      from unnest(case when courses.type = 'bundle' then courses.bundled_ids else array[courses.id] end)
        with ordinality as part (id, position)
    ) given
    where items.person_id = p_person and items.list = p_list;
  end;

-- What a coupon takes off each course, in whole cents. Null prices are courses it does not apply to.
-- A percentage is rounded down for each. An amount is shared by price and rounded down. What is left over goes to the
-- first ones, a cent each, and then whatever still fits. No course goes below HK$1.
create function app.coupon_shares(p_prices integer[], p_percent integer, p_amount integer) returns integer[]
  language plpgsql immutable set search_path = ''
as $$
declare
  v_sum bigint := (select sum(price) from unnest(p_prices) price);
  v_room integer[] := array(select coalesce(price - 100, 0) from unnest(p_prices) with ordinality as line (price, place) order by place);
  v_shares integer[] := array(
    select least(price - 100, case when p_percent is not null then price::bigint * p_percent / 100 else price::bigint * p_amount / v_sum end)
    from unnest(p_prices) with ordinality as line (price, place) order by place
  );
  v_left integer;
  v_more integer;
begin
  v_shares := array(select coalesce(share, 0) from unnest(v_shares) with ordinality as line (share, place) order by place);
  if p_percent is not null then return v_shares; end if;
  v_left := p_amount - (select coalesce(sum(share), 0) from unnest(v_shares) share);
  foreach v_more in array array[1, p_amount] loop
    for place in 1 .. cardinality(p_prices) loop
      v_more := least(v_more, v_left);
      declare
        v_step integer := least(v_more, v_room[place] - v_shares[place]);
      begin
        v_shares[place] := v_shares[place] + v_step;
        v_left := v_left - v_step;
      end;
    end loop;
  end loop;
  return v_shares;
end $$;

-- The whole cart. `basis` stands for everything that the student agrees to: courses and their versions, batches,
-- prices, access, coupon and refund terms. Places left are not in it. It is null when nothing can be bought.
create function app.cart_of(p_person uuid) returns jsonb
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
        or app.coupon_uses(v_coupon.id, null, v_except) >= v_coupon.maximum_uses then 'notValid'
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
      select id from app.orders where person_id = p_person and app.order_state(state, held_until) = 'awaitingPayment'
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

create function app.my_cart() returns jsonb
  language sql stable security definer set search_path = ''
  return app.cart_of(app.current_person());

-- ---- Changing the cart ----

-- The first lock of everything that buys or changes a cart. Returns who it is.
create function app.lock_student() returns uuid
  language plpgsql security definer set search_path = ''
as $$
begin
  if not app.holds('student') then raise exception 'not a student' using errcode = 'DS403'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('buying:' || app.current_person(), 0));
  return app.current_person();
end $$;

-- Adds a course, moves it, or changes its batches. `p_batches` has a `courseId` and a `batchId` for each.
create function app.save_cart_item(p_course uuid, p_list text, p_batches jsonb, p_most integer) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.lock_student();
begin
  if exists (
    select from jsonb_to_recordset(p_batches) as chosen ("courseId" uuid, "batchId" uuid)
    where not exists (
      select from app.public_courses courses
      join app.public_content batches on batches.kind = 'batches' and batches.id = chosen."batchId" and batches.course_id = chosen."courseId"
      where courses.id = p_course
        and batches.course_id = any (case when courses.type = 'bundle' then courses.bundled_ids else array[courses.id] end)
    )
  ) or not exists (select from app.public_courses where id = p_course) then
    raise exception 'no such course or batch' using errcode = 'DS404';
  end if;
  if (select count(*) from app.cart_items where person_id = v_person and list = p_list and course_id <> p_course) >= p_most then
    raise exception 'the list is full' using errcode = 'DS403';
  end if;
  insert into app.cart_items (person_id, course_id, list) values (v_person, p_course, p_list)
    on conflict (person_id, course_id) do update set list = excluded.list,
      added_at = case when cart_items.list = excluded.list then cart_items.added_at else excluded.added_at end;
  delete from app.cart_batches where person_id = v_person and course_id = p_course;
  insert into app.cart_batches (person_id, course_id, part_id, batch_id)
    select v_person, p_course, chosen."courseId", chosen."batchId"
    from jsonb_to_recordset(p_batches) as chosen ("courseId" uuid, "batchId" uuid);
end $$;

create function app.remove_cart_item(p_course uuid) returns void
  language plpgsql security definer set search_path = ''
as $$
begin
  delete from app.cart_items where person_id = app.lock_student() and course_id = p_course;
end $$;

-- Null takes it off.
create function app.save_cart_coupon(p_code text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.lock_student();
begin
  if p_code is null then
    delete from app.cart_coupons where person_id = v_person;
  else
    insert into app.cart_coupons (person_id, code) values (v_person, p_code)
      on conflict (person_id) do update set code = excluded.code;
  end if;
end $$;

-- ---- Making an order ----

-- The order that this checkout already made. The same key with something else is refused.
create function app.earlier_order(p_key text, p_fingerprint text) returns uuid
  language plpgsql stable security definer set search_path = ''
as $$
declare
  v_order app.orders;
begin
  select * into v_order from app.orders where person_id = app.current_person() and request_key = p_key;
  if v_order.request_fingerprint <> p_fingerprint then raise exception 'another request' using errcode = 'DS409'; end if;
  return v_order.id;
end $$;

-- Turns the cart into an unpaid order, which holds its places and one use of its coupon. `p_basis` is what the student
-- agreed to. If anything in it has changed, nothing is made.
create function app.place_order(p_basis text, p_locale text, p_key text, p_fingerprint text, p_hold interval) returns uuid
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
  select * into v_earlier from app.orders where person_id = v_person and state = 'awaitingPayment' for update;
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

grant execute on function app.batch_enrolment, app.course_enrolment, app.places_left, app.refund_terms, app.my_cart, app.save_cart_item,
  app.remove_cart_item, app.save_cart_coupon, app.earlier_order, app.place_order to dse_request;
