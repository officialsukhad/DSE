-- The version before still works with this.
-- What a page did not say yet: that somebody with a place of a group has deleted their account, and that a day of renewal
-- is not known once the paid time is over.

-- How many of a group's places belong to deleted accounts. What those people used is gone. Null for every other order.
create function app.refund_deleted_accounts(p_refund uuid) returns integer
  language sql stable security definer set search_path = ''
  begin atomic
    select (select count(*)::integer from app.course_invitations invited where invited.group_id = groups.id and invited.state = 'accepted' and invited.person_id is null)
    from app.refunds join app.course_groups groups on groups.order_id = refunds.order_id
    where refunds.id = p_refund and app.views_payments();
  end;
revoke execute on function app.refund_deleted_accounts from public;
grant execute on function app.refund_deleted_accounts to dse_request;

-- The day of the next payment. Nobody knows it while a pause holds the payment back, or when the paid time ended without one.
-- After a payment that failed, it is the day of the next try, also after the paid time.
create function app.renews_at(p_subscription app.subscriptions, p_state text) returns timestamptz
  language sql stable security definer set search_path = ''
  begin atomic
    select case
      when p_subscription.held_at is not null then null
      when p_state = 'active' and p_subscription.paid_until > clock_timestamp() then p_subscription.paid_until - interval '1 day'
      when p_state = 'paymentFailed' then p_subscription.charge_at
    end;
  end;
revoke execute on function app.renews_at from public;
grant execute on function app.renews_at to dse_request;

create or replace view app.my_subscriptions with (security_barrier) as
  select known.id, known.version, known.plan_id, known.title, known.price_cents, known.every, now_is.state, known.started_at, known.paid_until, known.created_at,
    app.renews_at(known, now_is.state) as renews_at,
    known.cancelled_at is null and now_is.state in ('awaitingPayment', 'active', 'paymentFailed', 'held') as can_cancel
  from app.subscriptions known cross join lateral (select app.subscription_state(known) as state) now_is
  where known.person_id = (select app.current_person());

create or replace view app.managed_subscriptions with (security_barrier) as
  select known.id, known.version, known.plan_id, known.title, known.price_cents, known.every, now_is.state, known.started_at, known.paid_until, known.created_at,
    app.renews_at(known, now_is.state) as renews_at,
    -- Only the student cancels.
    false as can_cancel, known.person_id, app.subscriber_name(known.person_id) as person_name, users.email
  from app.subscriptions known join identity.users on users.id = known.person_id cross join lateral (select app.subscription_state(known) as state) now_is
  where (select app.manages_subscriptions());
