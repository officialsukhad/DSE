-- The version before still works with this.
-- Two things that a page did not say: how much of a group's places was used, for whoever decides about a refund, and that a
-- pause of sales holds a subscription back whose paid time is over.

-- ---- Places of a group ----

-- How many places people took, for a refund of a group. Null for every other order.
create function app.refund_places(p_refund uuid) returns integer
  language sql stable security definer set search_path = ''
  begin atomic
    select (select count(*)::integer from app.course_invitations invited where invited.group_id = groups.id and invited.state = 'accepted')
    from app.refunds join app.course_groups groups on groups.order_id = refunds.order_id
    where refunds.id = p_refund and app.views_payments();
  end;
revoke execute on function app.refund_places from public;
grant execute on function app.refund_places to dse_request;

-- As before for one's own order and a gift. For a group, the figures of everyone with a place are added up.
create or replace function app.refund_usage(p_refund uuid) returns jsonb
  language plpgsql stable security definer set search_path = '' set jit = off
as $$
declare
  v_places integer := app.refund_places(p_refund);
begin
  if not app.views_payments() or not exists (select from app.refunds where id = p_refund) then
    raise exception 'no such refund' using errcode = 'DS404';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'courseId', bought.course_id,
      'title', jsonb_build_object('en', bought.title_en, 'zh-HK', bought.title_zh),
      -- For a group, of all video for every place that was taken.
      'watchedPercent', case when videos.count > 0 then app.percent_of(used.watched, videos.seconds * greatest(coalesce(v_places, 1), 1)) end,
      'lessonsOpened', used.lessons, 'lessons', lessons.total, 'documentsOpened', used.documents,
      'testsStarted', used.tests, 'worksSubmitted', used.works,
      'lastUsedAt', to_char(used.last_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
    ) order by bought.place), '[]')
    from (
      select courses.course_id, courses.title_en, courses.title_zh, orders.id as order_id, orders.purpose, orders.person_id, orders.paid_at, (lines.position, courses.position) as place
      from app.refund_lines parts
      join app.order_lines lines on lines.id = parts.line_id
      join app.order_courses courses on courses.line_id = lines.id
      join app.orders on orders.id = lines.order_id
      where parts.refund_id = p_refund
    ) bought
    cross join lateral (select app.seen_version(bought.course_id) as number) seen
    cross join lateral (
      select count(*)::integer as total from app.course_versions versions, app.lessons_of(versions.content)
        where versions.course_id = bought.course_id and versions.number = seen.number
    ) lessons
    cross join lateral (
      select count(*) as count, coalesce(sum(kept.seconds), 0)::bigint as seconds from (
        select distinct videos.id, videos.seconds from app.course_materials materials join app.videos on videos.id = materials.item_id
          where materials.course_id = bought.course_id and materials.number = seen.number and materials.kind = 'video'
      ) kept
    ) videos
    cross join lateral (
      select coalesce(sum(watching.seconds), 0)::bigint as watched, coalesce(sum(opened.count), 0)::integer as lessons, coalesce(sum(documents.count), 0)::integer as documents,
        coalesce(sum(work.tests), 0)::integer as tests, coalesce(sum(work.works), 0)::integer as works, max(greatest(opened.last_at, watching.last_at, documents.last_at, work.last_at)) as last_at
      from (
        -- Whoever has the course from this order, and since when.
        select bought.person_id, bought.paid_at as since where bought.purpose = 'own'
        union all
        select invited.person_id, min(invited.answered_at) from app.course_invitations invited left join app.course_groups groups on groups.id = invited.group_id
          where bought.order_id in (invited.order_id, groups.order_id) and invited.person_id is not null and invited.answered_at is not null and (invited.group_id is null or invited.state = 'accepted')
          group by invited.person_id
      ) people
      cross join lateral (
        -- An opened lesson that is no longer in the course counts too, so it can be more than there are.
        select count(*)::integer as count, max(progress.last_at) as last_at from app.lesson_progress progress
          where progress.person_id = people.person_id and progress.course_id = bought.course_id and progress.last_at >= people.since
      ) opened
      cross join lateral (
        select sum(app.seconds_in(seen_parts.watched)) as seconds, max(seen_parts.last_at) as last_at from (
          select coalesce(range_agg(parts.part) filter (where parts.part is not null), '{}') as watched, max(playing.last_at) as last_at
          from app.playbacks playing left join lateral unnest(playing.watched) parts (part) on true
          where playing.person_id = people.person_id and playing.started_at >= people.since
            and playing.video_id in (select materials.item_id from app.course_materials materials where materials.course_id = bought.course_id and materials.number = seen.number and materials.kind = 'video')
          group by playing.video_id
        ) seen_parts
      ) watching
      cross join lateral (
        select count(distinct reading.document_id)::integer as count, max(reading.last_at) as last_at
        from app.document_reading reading join app.course_items items on items.id = reading.document_id
        where reading.person_id = people.person_id and items.course_id = bought.course_id and reading.last_at >= people.since
      ) documents
      cross join lateral app.work_used(people.person_id, bought.course_id, people.since) work
    ) used
  );
end $$;

-- ---- Subscriptions in a pause ----

create or replace function app.subscription_state(p_subscription app.subscriptions) returns text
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
      -- The paid time is over, and a pause of sales holds the renewal back.
      when p_subscription.paid_until <= clock_timestamp() and p_subscription.held_at is not null then 'held'
      when p_subscription.tries > 0 then 'paymentFailed'
      else 'active'
    end;
  end;

-- The day of the next payment is not known while a pause holds it back. One that is held can be cancelled.
create or replace view app.my_subscriptions with (security_barrier) as
  select known.id, known.version, known.plan_id, known.title, known.price_cents, known.every, now_is.state, known.started_at, known.paid_until, known.created_at,
    case now_is.state when 'active' then case when known.held_at is null then known.paid_until - interval '1 day' end when 'paymentFailed' then known.charge_at end as renews_at,
    known.cancelled_at is null and now_is.state in ('awaitingPayment', 'active', 'paymentFailed', 'held') as can_cancel
  from app.subscriptions known cross join lateral (select app.subscription_state(known) as state) now_is
  where known.person_id = (select app.current_person());

create or replace view app.managed_subscriptions with (security_barrier) as
  select known.id, known.version, known.plan_id, known.title, known.price_cents, known.every, now_is.state, known.started_at, known.paid_until, known.created_at,
    case now_is.state when 'active' then case when known.held_at is null then known.paid_until - interval '1 day' end when 'paymentFailed' then known.charge_at end as renews_at,
    -- Only the student cancels.
    false as can_cancel, known.person_id, app.subscriber_name(known.person_id) as person_name, users.email
  from app.subscriptions known join identity.users on users.id = known.person_id cross join lateral (select app.subscription_state(known) as state) now_is
  where (select app.manages_subscriptions());
