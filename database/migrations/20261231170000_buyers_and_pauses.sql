-- The version before still works with this.
-- Two rules for parts that are still switched off: whoever pays for a group takes none of its places, and no subscription is
-- renewed while sales are paused. A student whose subscription ends because of that is told.

-- All or none. Whoever has a place, or an invitation that still holds one, is left as they are.
create or replace function app.invite_members(p_group uuid, p_version integer, p_emails text[]) returns void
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
  -- The buyer of a group, whom a full refund pays back, cannot take one of its places. The contact of a school pays nothing.
  if v_group.order_id is not null and (select email from identity.users where id = app.current_person()) in (select lower(typed) from unnest(p_emails) typed) then
    perform app.refuse_fields(jsonb_build_array(app.field('emails', 'INVALID_FORMAT')));
  end if;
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

-- The same answer again changes nothing.
create or replace function app.answer_invitation(p_invitation uuid, p_version integer, p_accepts boolean, p_request text) returns void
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
    -- Whoever paid for it cannot take it, not even with another email.
    if exists (select from app.orders where id = coalesce(v_known.order_id, v_group.order_id) and person_id = v_person) then raise exception 'their own gift' using errcode = 'DS403'; end if;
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

-- ---- Subscriptions and pauses ----

-- Since when a pause of sales has held its renewal back. Null once a new payment was started.
alter table app.subscriptions add column held_at timestamptz(3);
drop trigger fixed on app.subscriptions;
create trigger fixed after update or delete on app.subscriptions for each row execute function
  app.keep_unchanged('version', 'started_at', 'anchor_at', 'periods', 'paid_until', 'provider', 'agreement', 'charge_at', 'tries', 'cancelled_at', 'ended_at', 'held_at');

alter table app.notifications drop constraint notifications_kind_check, add constraint notifications_kind_check check (
  case kind
    when 'ticketReply' then ticket_id is not null and num_nonnulls(order_id, course_id, document_id, attempt_id, detail) = 0
    when 'enrolmentOpen' then course_id is not null and num_nonnulls(order_id, ticket_id, document_id, attempt_id, detail) = 0
    when 'documentUpdated' then num_nulls(document_id, document_number) = 0 and num_nonnulls(order_id, ticket_id, course_id, attempt_id, detail) = 0
    when 'resultCorrected' then attempt_id is not null and num_nonnulls(order_id, ticket_id, course_id, document_id, detail) = 0
    when 'planToday' then app.is_detail(detail, 'day')
    when 'planWeek' then app.is_detail(detail, 'day')
    when 'certificateReady' then app.is_detail(detail, 'certificateId', 'title')
    when 'threadReply' then app.is_detail(detail, 'threadId')
    when 'postDecided' then app.is_detail(detail, 'decisionId')
    when 'announcement' then app.is_detail(detail, 'announcementId')
    when 'policyChange' then app.is_detail(detail, 'policy', 'startsOn')
    when 'dataRequestAnswered' then app.is_detail(detail, 'requestId')
    when 'feedbackAnswered' then app.is_detail(detail, 'feedbackId')
    when 'accessChanged' then app.is_detail(detail, 'change', 'title')
    when 'courseWaiting' then app.is_detail(detail, 'from')
    when 'giftAnswered' then app.is_detail(detail, 'answer', 'title')
    when 'subscriptionEnded' then app.is_detail(detail, 'reason', 'title')
    else kind in ('orderPaid', 'orderUnderReview', 'orderExpired', 'refundPaid', 'refundRefused') and order_id is not null and num_nonnulls(ticket_id, course_id, document_id, attempt_id, detail) = 0
  end
);

alter table app.outbox
  drop constraint outbox_kind_check,
  add constraint outbox_kind_check check (
    case
      when kind in ('orderPaid', 'paymentReview') then payment_id is not null and num_nonnulls(refund_id, notification_id, message_id, letter_id) = 0
      when kind in ('refundPaid', 'refundRefused') then payment_id is not null and refund_id is not null and num_nonnulls(notification_id, message_id, letter_id) = 0
      when kind in ('ticketReply', 'enrolmentOpen', 'announcement', 'policyChange', 'dataRequestAnswered', 'communityReply', 'planToday', 'planWeek', 'giftAnswered', 'subscriptionEnded')
        then notification_id is not null and num_nonnulls(payment_id, refund_id, message_id, letter_id) = 0
      when kind = 'parentCall' then message_id is not null and num_nonnulls(payment_id, refund_id, notification_id, letter_id) = 0
      when kind in ('courseWaiting', 'siteAlert') then letter_id is not null and num_nonnulls(payment_id, refund_id, notification_id, message_id) = 0
      else false
    end
  );

-- As before, with the end of a subscription.
create or replace function app.take_job(p_lease interval, p_most integer) returns jsonb
  language plpgsql security definer set search_path = ''
as $$
declare
  v_job app.outbox;
  v_quiet timestamptz;
begin
  loop
    -- What goes to many people comes last, because everything else is about something that a person did.
    select * into v_job from app.outbox
      where done_at is null and set_aside_at is null and due_at <= clock_timestamp()
      order by kind <> 'siteAlert', kind in ('enrolmentOpen', 'announcement', 'policyChange', 'planToday', 'planWeek', 'courseWaiting'), due_at, id limit 1 for update skip locked;
    if not found then return null; end if;
    if not app.is_email_wanted(v_job) then
      update app.outbox set done_at = clock_timestamp(), problem = null, was_unwanted = true, held = false where id = v_job.id;
      continue;
    end if;
    v_quiet := app.email_waits_until(v_job);
    if v_quiet is not null then
      update app.outbox set due_at = v_quiet, held = true where id = v_job.id;
      continue;
    end if;
    exit when v_job.attempts < p_most;
    update app.outbox set set_aside_at = clock_timestamp(), problem = coalesce(problem, 'cutShort') where id = v_job.id;
  end loop;
  update app.outbox set attempts = attempts + 1, due_at = clock_timestamp() + p_lease, held = false where id = v_job.id returning * into v_job;
  return jsonb_build_object('id', v_job.id, 'attempt', v_job.attempts) || case
    when v_job.payment_id is not null then (
      select jsonb_build_object('to', users.email, 'language', orders.locale, 'content', jsonb_build_object(
        'kind', case v_job.kind when 'paymentReview' then 'orderUnderReview' else v_job.kind end,
        'orderId', orders.id, 'orderNumber', orders.number
      ))
      from app.payments join app.orders on orders.id = payments.order_id join identity.users on users.id = orders.person_id
      where payments.id = v_job.payment_id
    )
    when v_job.letter_id is not null then (
      select jsonb_build_object('to', email, 'language', language, 'content', detail || jsonb_build_object('kind', kind)) from app.letters where id = v_job.letter_id
    )
    when v_job.kind = 'enrolmentOpen' then (
      select jsonb_build_object('to', users.email, 'language', users.language, 'content', jsonb_build_object(
        'kind', v_job.kind, 'slug', courses.slug, 'title', courses.content -> 'title' ->> users.language
      ))
      from app.notifications notices join identity.users on users.id = notices.person_id
      join app.public_courses courses on courses.id = notices.course_id
      where notices.id = v_job.notification_id
    )
    when v_job.kind in ('announcement', 'policyChange', 'dataRequestAnswered', 'communityReply', 'planToday', 'planWeek', 'giftAnswered', 'subscriptionEnded') then (
      select jsonb_build_object('to', users.email, 'language', users.language, 'content', jsonb_build_object('kind', v_job.kind) || case v_job.kind
        when 'announcement' then (select jsonb_build_object('announcementId', id, 'title', title ->> users.language, 'isMarketing', is_marketing) from app.announcements where id = (notices.detail ->> 'announcementId')::uuid)
        when 'communityReply' then jsonb_build_object('threadId', notices.detail ->> 'threadId')
        when 'giftAnswered' then jsonb_build_object('answer', notices.detail ->> 'answer')
        when 'subscriptionEnded' then jsonb_build_object('reason', notices.detail ->> 'reason', 'title', notices.detail -> 'title' ->> users.language)
        else notices.detail end)
      from app.notifications notices join identity.users on users.id = notices.person_id where notices.id = v_job.notification_id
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

-- What to charge now. A renewal that waits longer than 3 days ends the subscription, also in a pause, so that nobody pays
-- later for days that they did not have. Without the last value, the stage of the launch counts.
drop function app.take_renewals(text, integer);
create function app.take_renewals(p_provider text, p_most integer, p_is_enforced boolean default true) returns setof jsonb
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
revoke execute on function app.take_renewals from public;
grant execute on function app.take_renewals to dse_jobs;
