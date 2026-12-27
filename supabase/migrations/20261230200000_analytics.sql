-- Figures about the whole site. They are worked out from what the other parts keep, and never say what one student did.

-- Showings are forgotten after a few days, so what they add up to is kept for each day.
create table app.banner_days (
  day date not null,
  banner_id uuid not null references app.banners,
  shown integer not null default 0 check (shown >= 0),
  pressed integer not null default 0 check (pressed >= 0),
  primary key (day, banner_id)
);
alter table app.banner_days enable row level security;
-- What was counted before this change is of the day when the banner was made.
insert into app.banner_days (day, banner_id, shown, pressed) select app.day_in_hong_kong(created_at), id, shown, pressed from app.banners where shown > 0 or pressed > 0;

create function app.count_banner_day() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  insert into app.banner_days as days (day, banner_id, shown, pressed) values (app.today_in_hong_kong(), new.id, new.shown - old.shown, new.pressed - old.pressed)
    on conflict (day, banner_id) do update set shown = days.shown + excluded.shown, pressed = days.pressed + excluded.pressed;
  return null;
end $$;
create trigger counted after update of shown, pressed on app.banners for each row when (new.shown <> old.shown or new.pressed <> old.pressed) execute function app.count_banner_day();

create index on app.attempts (submitted_at) where source = 'test' and submitted_at is not null;

-- Admin has all areas. Marketing and Support have their own.
create function app.sees_area(p_area text) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select app.holds('admin') or p_area in ('marketing', 'support') and app.holds(p_area);
  end;

create function app.area_figures(p_area text) returns table (key text, how text, place bigint)
  language sql immutable
  begin atomic
    select figures.key, hows.how, figures.place from unnest(case p_area
      when 'overview' then array['newStudents', 'activeStudents', 'returningStudents', 'ordersPaid', 'revenueCents', 'refundedCents']
      when 'sales' then array['ordersPaid', 'revenueCents', 'refundedCents', 'paymentSuccess', 'refundRate', 'couponOrders']
      when 'learning' then array['activeStudents', 'returningStudents', 'lessonCompletion', 'watchedSeconds', 'testsFinished']
      when 'marketing' then array['newStudents', 'waitlist', 'couponOrders', 'bannerShown', 'bannerPressed']
      when 'support' then array['openTickets', 'firstAnswerMinutes'] end) with ordinality figures (key, place)
    join (values ('newStudents', 'count'), ('activeStudents', 'count'), ('ordersPaid', 'count'), ('testsFinished', 'count'), ('waitlist', 'count'), ('couponOrders', 'count'),
      ('revenueCents', 'sum'), ('refundedCents', 'sum'), ('watchedSeconds', 'sum'), ('bannerShown', 'sum'), ('bannerPressed', 'sum'),
      ('paymentSuccess', 'share'), ('refundRate', 'share'), ('lessonCompletion', 'share'), ('firstAnswerMinutes', 'middle'), ('openTickets', 'now'), ('returningStudents', 'other')) hows (key, how) using (key);
  end;

-- Everything that these figures count: what it is, its day, and how much. The parts that an area does not need are not read.
create function app.figure_events(p_area text, p_from date, p_to date) returns table (key text, day date, thing uuid, amount bigint)
  language sql stable security definer set search_path = '' set jit = off
  begin atomic
    select 'newStudents', app.day_in_hong_kong(users.created_at), users.id, 1 from identity.users join app.profiles on profiles.person_id = users.id
      where p_area in ('overview', 'marketing') and users.created_at >= app.start_of_day(p_from) and users.created_at < app.start_of_day(p_to + 1)
        and exists (select from app.workspace_access where person_id = users.id and workspace = 'student')
    union all select 'activeStudents', active.day, active.person_id, 1 from app.active_days(null, null, p_from, p_to) active where p_area in ('overview', 'learning')
    union all select unnest(array['ordersPaid', 'revenueCents']), app.day_in_hong_kong(parts.recorded_at), parts.order_id, sum(parts.sales_cents - parts.discount_cents)
      from app.money_parts(app.start_of_day(p_from), app.start_of_day(p_to + 1)) parts where p_area in ('overview', 'sales') and parts.sales_cents > 0 group by parts.recorded_at, parts.order_id, parts.entry_id
    union all select 'refundedCents', app.day_in_hong_kong(parts.recorded_at), parts.order_id, parts.refunded_cents
      from app.money_parts(app.start_of_day(p_from), app.start_of_day(p_to + 1)) parts where p_area in ('overview', 'sales') and parts.refunded_cents > 0
    union all select 'paymentSuccess', app.day_in_hong_kong(orders.created_at), orders.id, (orders.state = 'paid')::integer from app.orders
      where p_area = 'sales' and orders.created_at >= app.start_of_day(p_from) and orders.created_at < app.start_of_day(p_to + 1) and exists (select from app.payments where order_id = orders.id)
    union all select 'refundRate', app.day_in_hong_kong(orders.paid_at), orders.id, exists (select from app.refunds join app.payments on payments.id = refunds.payment_id where payments.order_id = orders.id and payments.buys_order and refunds.state = 'refunded')::integer
      from app.orders where p_area = 'sales' and orders.paid_at >= app.start_of_day(p_from) and orders.paid_at < app.start_of_day(p_to + 1)
    union all select 'couponOrders', app.day_in_hong_kong(orders.paid_at), orders.id, 1
      from app.orders where p_area in ('sales', 'marketing') and orders.coupon_id is not null and orders.paid_at >= app.start_of_day(p_from) and orders.paid_at < app.start_of_day(p_to + 1)
    union all select 'lessonCompletion', app.day_in_hong_kong(opened_at), lesson_id, (done_at is not null)::integer from app.lesson_progress
      where p_area = 'learning' and opened_at >= app.start_of_day(p_from) and opened_at < app.start_of_day(p_to + 1)
    union all select 'watchedSeconds', watched.day, watched.video_id, watched.seconds from app.watched_days watched where p_area = 'learning' and watched.day between p_from and p_to
    union all select 'testsFinished', app.day_in_hong_kong(submitted_at), id, 1 from app.attempts
      where p_area = 'learning' and source = 'test' and submitted_at >= app.start_of_day(p_from) and submitted_at < app.start_of_day(p_to + 1)
    -- One person can wait for several courses.
    union all select 'waitlist', app.day_in_hong_kong(saved_at), md5(person_id::text || course_id::text)::uuid, 1 from app.saved_courses
      where p_area = 'marketing' and list = 'waitlist' and saved_at >= app.start_of_day(p_from) and saved_at < app.start_of_day(p_to + 1)
    union all select unnest(array['bannerShown', 'bannerPressed']), counted.day, counted.banner_id, unnest(array[counted.shown, counted.pressed]) from app.banner_days counted where p_area = 'marketing' and counted.day between p_from and p_to
    union all select 'firstAnswerMinutes', app.day_in_hong_kong(tickets.created_at), tickets.id, app.open_minutes(tickets.created_at, cases.first_answered_at)
      from app.tickets join app.ticket_cases cases on cases.ticket_id = tickets.id
      where p_area = 'support' and cases.first_answered_at is not null and tickets.created_at >= app.start_of_day(p_from) and tickets.created_at < app.start_of_day(p_to + 1);
  end;

-- By day, and with no day for all of them together. A share of fewer than 20 says nothing.
create function app.counted_figures(p_area text, p_from date, p_to date) returns table (key text, day date, value numeric, whole bigint)
  language sql stable security definer set search_path = '' set jit = off
  begin atomic
    select figures.key, events.day, case figures.how
        when 'count' then count(distinct events.thing) when 'sum' then coalesce(sum(events.amount), 0)
        when 'middle' then percentile_disc(0.5) within group (order by events.amount)
        when 'share' then case when count(events.thing) >= 20 then round(100.0 * sum(events.amount) / count(events.thing), 1) end end,
      case when figures.how = 'share' then count(events.thing) end
    from app.area_figures(p_area) figures left join app.figure_events(p_area, p_from, p_to) events using (key)
    where figures.how in ('count', 'sum', 'share', 'middle') group by grouping sets ((figures.key, figures.how, events.day), (figures.key, figures.how))
    -- A figure without events has a row for no day in both sets.
    having grouping(events.day) = 1 or events.day is not null;
  end;

create function app.analytics(p_area text, p_from date, p_to date) returns jsonb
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
      select parts.course_id, count(distinct parts.order_id) as orders, count(distinct orders.person_id) as people, sum(parts.sales_cents - parts.discount_cents) as cents
      from app.money_parts(app.start_of_day(p_from), app.start_of_day(p_to + 1)) parts join app.orders on orders.id = parts.order_id where parts.kind = 'payment' and parts.course_id is not null group by parts.course_id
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
grant execute on function app.analytics to dse_request;
