-- The version before still works with this.
-- A student is told that a pause of sales ended their subscription only if it did. A renewal that goes on after the pause,
-- or that is paid on a page, is no longer held back by it. Both functions are as before, with that added.

create or replace function app.take_renewals(p_provider text, p_most integer, p_is_enforced boolean default true) returns setof jsonb
  language plpgsql security definer set search_path = ''
as $$
declare
  v_due record;
  v_known app.subscriptions;
  v_order app.orders;
  v_payment app.payments;
  v_key text;
  v_id uuid;
  v_notice uuid;
  v_is_paused boolean := p_is_enforced and (select is_paused from app.launch);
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
      -- Whoever is blocked would have been charged nothing without the pause too.
      if v_known.held_at is not null and v_known.paid_until <= clock_timestamp() and not app.is_blocked(v_known.person_id) then
        insert into app.notifications (person_id, kind, detail, cause_id)
          values (v_known.person_id, 'subscriptionEnded', jsonb_build_object('reason', 'paused', 'title', v_known.title), v_known.id)
          on conflict do nothing returning id into v_notice;
        if v_notice is not null then insert into app.outbox (kind, notification_id) values ('subscriptionEnded', v_notice); end if;
      end if;
      continue;
    end if;
    -- Sales are open, so a pause no longer holds it back. Whatever else goes wrong from here has another reason.
    if v_known.held_at is not null and not v_is_paused then
      update app.subscriptions set held_at = null where id = v_known.id;
      v_known.held_at := null;
    end if;
    -- Whoever is blocked cannot use it or cancel it, so nothing is charged. It ends as above, unless they are let in again before.
    if app.is_blocked(v_known.person_id) or p_provider is distinct from v_known.provider or v_known.agreement is null or app.refund_terms() is null then
      update app.subscriptions set charge_at = clock_timestamp() + interval '12 hours' where id = v_known.id;
      continue;
    end if;
    -- No new payment while sales are paused. One that was started before is finished.
    if v_is_paused and not exists (select from app.payments where order_id = v_order.id and state in ('pending', 'processing')) then
      update app.subscriptions set charge_at = clock_timestamp() + interval '1 hour', held_at = coalesce(held_at, clock_timestamp()) where id = v_known.id;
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
    update app.subscriptions set charge_at = clock_timestamp() + interval '10 minutes', held_at = null where id = v_known.id;
    return next jsonb_build_object('paymentId', v_payment.id, 'agreement', v_known.agreement, 'orderNumber', v_order.number, 'amountCents', v_payment.amount_cents, 'currency', v_payment.currency);
  end loop;
end $$;

create or replace function app.start_period(p_payment app.payments) returns timestamptz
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
      tries = 0, held_at = null, charge_at = case when cancelled_at is null then v_known.paid_until - interval '1 day' end, version = version + 1,
      -- Whoever paid on a page agreed there, perhaps with another card.
      provider = case when is_page then p_payment.provider else provider end, agreement = case when is_page then p_payment.reference else agreement end
    from (select not exists (select from app.subscription_charges where payment_id = p_payment.id)) paid (is_page)
    where id = v_known.id;
  return v_known.paid_until;
end $$;
