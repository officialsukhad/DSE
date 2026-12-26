-- Receipts, notifications, and the emails that a job sends.
-- A receipt and a notification are saved in the same transaction as the payment, so there can only be one of each.
-- An email cannot be, so the outbox says which are still to be sent. A new login, `dse_jobs`, works through it. It can
-- send again and mark as done, and it can read or change nothing about money or access.

grant usage on schema app to dse_jobs;

-- ---- Receipts ----

-- What a receipt says is the order, which never changes, the payment that bought it, and who issued it.
create table app.receipts (
  id uuid primary key default gen_random_uuid(),
  number text not null unique,
  kind text not null default 'receipt' check (kind = 'receipt'),
  order_id uuid not null unique,
  payment_id uuid not null unique,
  issued_at timestamptz(3) not null,
  -- The company's details on that day, from the server's settings.
  issuer jsonb not null check (
    coalesce(issuer #>> '{name,en}', '') <> '' and coalesce(issuer #>> '{name,zh-HK}', '') <> ''
    and coalesce(issuer #>> '{address,en}', '') <> '' and coalesce(issuer #>> '{address,zh-HK}', '') <> ''
  ),
  foreign key (payment_id, order_id) references app.payments (id, order_id)
);
alter table app.receipts enable row level security;
create trigger fixed after update or delete on app.receipts for each row execute function app.keep_unchanged();
create trigger kept before truncate on app.receipts for each statement execute function app.keep_unchanged();

-- At the end of each transaction: a paid order has its receipt, for the payment that bought it, and no other order has one.
create function app.check_receipt_at_end() returns trigger
  language plpgsql security definer set search_path = ''
as $$
declare
  v_order uuid := case tg_table_name when 'orders' then (to_jsonb(new) ->> 'id')::uuid else (to_jsonb(new) ->> 'order_id')::uuid end;
begin
  if (select state = 'paid' from app.orders where id = v_order) <> exists (select from app.receipts where order_id = v_order)
    or exists (select from app.receipts join app.payments on payments.id = payment_id where receipts.order_id = v_order and not buys_order) then
    raise exception 'order %: its receipt does not match its state', v_order using errcode = '23514';
  end if;
  return null;
end $$;
create constraint trigger has_receipt after insert or update on app.orders
  deferrable initially deferred for each row execute function app.check_receipt_at_end();
create constraint trigger has_receipt after insert on app.receipts
  deferrable initially deferred for each row execute function app.check_receipt_at_end();

-- ---- Notifications ----

-- What happened, for one person. The page has the wording.
create table app.notifications (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references identity.users on delete cascade,
  created_at timestamptz(3) not null default now(),
  read_at timestamptz(3),
  kind text not null check (kind in ('orderPaid', 'orderUnderReview', 'orderExpired')),
  order_id uuid not null references app.orders,
  -- What caused it, such as the payment. The same cause never tells anyone twice.
  cause_id uuid not null,
  unique (kind, cause_id)
);
create index on app.notifications (person_id, created_at desc, id desc);
create index on app.notifications (person_id) where read_at is null;
create index on app.notifications (order_id);
alter table app.notifications enable row level security;

-- ---- The outbox ----

alter table app.outbox
  -- How often it was tried. A try that was cut short counts too.
  add attempts integer not null default 0 check (attempts >= 0),
  -- When it may be tried next. While it is being tried, when another try may take over.
  add due_at timestamptz(3) not null default now(),
  add done_at timestamptz(3),
  -- It failed too often. Nothing happens until someone tries it again.
  add set_aside_at timestamptz(3),
  -- Why the last try failed, as one of our own words. Never what a provider said.
  add problem text check (problem ~ '^[A-Za-z_]{1,40}$'),
  add check (done_at is null or set_aside_at is null);
create index on app.outbox (due_at) where done_at is null and set_aside_at is null;
create index on app.outbox (set_aside_at) where set_aside_at is not null;
create index on app.orders (held_until) where state = 'awaitingPayment';

-- When the queue was last asked to wake the server, so that many events do not each ask for the same.
create table app.job_clock (
  only_row boolean primary key default true check (only_row),
  wake_at timestamptz(3)
);
insert into app.job_clock default values;
alter table app.job_clock enable row level security;

-- ---- Buying, now with a receipt and a notification ----

-- `app.receipt_issuer` holds the company's details for this one transaction, as `app.person_id` holds the person.
create or replace function app.buy_order(p_payment uuid) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_order app.orders;
  v_id uuid;
  v_now timestamptz(3) := clock_timestamp();
  v_issuer jsonb := nullif(current_setting('app.receipt_issuer', true), '')::jsonb;
begin
  -- Nothing is saved then. The company sends its message again, and our server logs an error each time.
  if v_issuer is null then raise exception 'no receipt details' using errcode = 'DS503'; end if;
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
  insert into app.receipts (number, order_id, payment_id, issued_at, issuer)
    values (app.new_number('R'), v_id, p_payment, v_now, v_issuer);
  insert into app.notifications (person_id, kind, order_id, cause_id) values (v_order.person_id, 'orderPaid', v_id, p_payment);
  insert into app.outbox (kind, payment_id) values ('orderPaid', p_payment);
end $$;

-- Someone who paid twice keeps their order as it is, so they hear nothing until the money is on its way back.
create or replace function app.review_payment(p_payment uuid, p_reason text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_order app.orders;
begin
  update app.payments set review_reason = p_reason, updated_at = clock_timestamp() where id = p_payment returning order_id into v_order.id;
  update app.orders set state = 'underReview', version = version + 1 where id = v_order.id and state not in ('paid', 'underReview')
    returning * into v_order;
  if not found then return; end if;
  insert into app.notifications (person_id, kind, order_id, cause_id) values (v_order.person_id, 'orderUnderReview', v_order.id, p_payment);
  insert into app.outbox (kind, payment_id) values ('paymentReview', p_payment);
end $$;

-- ---- The job, as `dse_jobs` ----

-- The next email to send, for this try alone until `p_lease` has passed. Null when nothing is due.
-- One that was cut short `p_most` times is set aside here, because no try of it lived long enough to say so.
create function app.take_job(p_lease interval, p_most integer) returns jsonb
  language plpgsql security definer set search_path = ''
as $$
declare
  v_job app.outbox;
begin
  loop
    select * into v_job from app.outbox
      where done_at is null and set_aside_at is null and due_at <= clock_timestamp()
      order by due_at, id limit 1 for update skip locked;
    if not found then return null; end if;
    exit when v_job.attempts < p_most;
    update app.outbox set set_aside_at = clock_timestamp(), problem = coalesce(problem, 'cutShort') where id = v_job.id;
  end loop;
  update app.outbox set attempts = attempts + 1, due_at = clock_timestamp() + p_lease where id = v_job.id returning * into v_job;
  return (
    select jsonb_build_object(
      'id', v_job.id, 'attempt', v_job.attempts,
      'kind', case v_job.kind when 'paymentReview' then 'orderUnderReview' else v_job.kind end,
      -- Where they read their email now, which may have changed since the order.
      'to', users.email, 'language', orders.locale, 'orderId', orders.id, 'orderNumber', orders.number
    )
    from app.payments join app.orders on orders.id = payments.order_id join identity.users on users.id = orders.person_id
    where payments.id = v_job.payment_id
  );
end $$;

create function app.finish_job(p_job uuid) returns void
  language sql security definer set search_path = ''
  begin atomic
    update app.outbox set done_at = clock_timestamp(), set_aside_at = null, problem = null where id = p_job and done_at is null;
  end;

-- This try failed. True if it was the last one. Nothing changes if another try has taken over.
create function app.fail_job(p_job uuid, p_attempt integer, p_problem text, p_wait interval, p_most integer) returns boolean
  language sql security definer set search_path = ''
  begin atomic
    update app.outbox set problem = p_problem, due_at = clock_timestamp() + p_wait,
        set_aside_at = case when attempts >= p_most then clock_timestamp() end
      where id = p_job and attempts = p_attempt and done_at is null and set_aside_at is null
      returning set_aside_at is not null;
  end;

-- The day's emails are used up. That is nobody's failure, so the try does not count.
create function app.postpone_job(p_job uuid, p_attempt integer, p_wait interval) returns void
  language sql security definer set search_path = ''
  begin atomic
    update app.outbox set attempts = attempts - 1, due_at = clock_timestamp() + p_wait
      where id = p_job and attempts = p_attempt and done_at is null and set_aside_at is null;
  end;

-- Writes down that some orders ended unpaid, and tells their students. Everything else already treats them as ended.
create function app.expire_orders(p_most integer) returns integer
  language plpgsql security definer set search_path = ''
as $$
declare
  v_count integer;
begin
  -- It waits for nobody: an order that someone is working on now is left for the next time.
  with due as (
    select id from app.orders where state = 'awaitingPayment' and held_until <= clock_timestamp()
      order by held_until limit p_most for update skip locked
  ), ended as (
    update app.orders set state = 'expired', version = version + 1 where id in (select id from due) returning id, person_id
  )
  insert into app.notifications (person_id, kind, order_id, cause_id) select person_id, 'orderExpired', id, id from ended;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- In how many seconds the queue must wake the server again. Null if nothing waits, or if it was already asked in time.
create function app.plan_wake(p_least interval) returns integer
  language sql security definer set search_path = ''
  begin atomic
    update app.job_clock set wake_at = next.at
      from (
        select greatest(min(due_at), clock_timestamp() + p_least) as at from app.outbox
        where done_at is null and set_aside_at is null having count(*) > 0
      ) next
      where wake_at is null or wake_at <= clock_timestamp() or wake_at > next.at
      returning ceil(extract(epoch from wake_at - clock_timestamp()))::integer;
  end;

-- The queue refused, so nobody will wake the server then. At worst, another run already asked, and it is woken once more.
create function app.forget_wake() returns void
  language sql security definer set search_path = ''
  begin atomic
    update app.job_clock set wake_at = null;
  end;

-- ---- What staff see of the jobs that were set aside ----

-- For Super admins, who hold `integration.manage`. No name and no email.
create view app.managed_jobs with (security_barrier) as
  select outbox.id, case outbox.kind when 'paymentReview' then 'orderUnderReview' else outbox.kind end as kind,
    outbox.created_at, outbox.set_aside_at, outbox.attempts, outbox.problem,
    orders.id as order_id, orders.number as order_number
  from app.outbox join app.payments on payments.id = outbox.payment_id join app.orders on orders.id = payments.order_id
  where outbox.set_aside_at is not null and (select app.holds('admin'));

-- What staff do to orders, money and jobs is in the same audit log, about one record.
alter table app.audit_events drop constraint audit_events_action_check;
alter table app.audit_events add constraint audit_events_action_check
  check (action ~ '^(staff|account|course|content|subject|commerce)\.[a-zA-Z]+$');
-- A note of staff can be this long, and it is the reason in the audit log.
alter table app.audit_events drop constraint audit_events_reason_check;
alter table app.audit_events add constraint audit_events_reason_check check (char_length(reason) between 1 and 1000);

-- One that waits already, or was sent since, needs nothing more.

create function app.retry_job(p_job uuid, p_reason text, p_proved boolean, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
begin
  if not app.holds('admin') then raise exception 'not allowed' using errcode = 'DS403'; end if;
  if not p_proved then raise exception 'needs proof' using errcode = 'DS401'; end if;
  perform from app.outbox where id = p_job for update;
  if not found then raise exception 'no such job' using errcode = 'DS404'; end if;
  update app.outbox set set_aside_at = null, attempts = 0, due_at = clock_timestamp() where id = p_job and set_aside_at is not null;
  if not found then return; end if;
  insert into app.audit_events (actor_id, action, record_id, reason, request_id)
    values (app.current_person(), 'commerce.jobRetried', p_job, p_reason, p_request);
end $$;

-- ---- What people may read ----

-- Granted to nobody. The two views below say who sees which.
create view app.receipt_details as
  select receipts.id, receipts.number, receipts.kind, receipts.issued_at, receipts.issuer, receipts.order_id,
    orders.number as order_number, orders.person_id, orders.first_name, orders.last_name, orders.name_order, orders.email,
    orders.currency, orders.subtotal_cents, orders.discount_cents, orders.total_cents, payments.paid_at, payments.method, payments.reference,
    (
      select jsonb_agg(jsonb_build_object(
        'title', jsonb_build_object('en', title_en, 'zh-HK', title_zh), 'priceCents', price_cents, 'discountCents', discount_cents
      ) order by position)
      from app.order_lines lines where lines.order_id = receipts.order_id
    ) as lines
  from app.receipts join app.orders on orders.id = receipts.order_id join app.payments on payments.id = receipts.payment_id;

create view app.my_receipts with (security_barrier) as
  select * from app.receipt_details where person_id = (select app.current_person());
create view app.managed_receipts with (security_barrier) as
  select * from app.receipt_details where (select app.views_payments());

create view app.my_notifications with (security_barrier) as
  select notifications.id, notifications.created_at, notifications.read_at, notifications.kind, notifications.order_id, orders.number as order_number
  from app.notifications join app.orders on orders.id = notifications.order_id
  where notifications.person_id = (select app.current_person());

-- Those of someone else, or of nobody, are ignored.
create function app.read_notifications(p_ids uuid[]) returns void
  language sql security definer set search_path = ''
  begin atomic
    update app.notifications set read_at = clock_timestamp()
      where id = any (p_ids) and person_id = app.current_person() and read_at is null;
  end;

grant execute on function app.read_notifications, app.retry_job to dse_request;
grant select on app.my_receipts, app.managed_receipts, app.my_notifications, app.managed_jobs to dse_request;
grant execute on function app.take_job, app.finish_job, app.fail_job, app.postpone_job, app.expire_orders, app.plan_wake, app.forget_wake to dse_jobs;
