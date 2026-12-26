-- Refunds, credit notes, disputes, and comparing our records with the payment company's.
-- `dse_request` asks, decides and reads. `dse_payments` records what the company said, and only that moves money or ends
-- access. Locks as in the cart, then the refunds: the student, batches, the coupon, the order, its payments, its refunds.

-- A note of staff can be this long, and it is the reason in the audit log.
alter table app.audit_events drop constraint audit_events_reason_check;
alter table app.audit_events add constraint audit_events_reason_check check (char_length(reason) between 1 and 1000);

-- ---- Refunds ----

create table app.refunds (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null,
  -- The money goes back to this one only.
  payment_id uuid not null,
  version integer not null default 1 check (version > 0),
  state text not null check (state in ('requested', 'awaitingSecond', 'processing', 'refunded', 'refused', 'failed', 'withdrawn')),
  -- The student's. Both are null when staff started it.
  reason text check (reason in ('changedMind', 'wrongCourse', 'timetable', 'technical', 'duplicate', 'other')),
  details text check (details <> ''),
  -- The member of staff who started it without a request.
  started_by uuid,
  -- Null until the first approval.
  amount_cents integer check (amount_cents > 0),
  -- For the student.
  message text check (message <> ''),
  requested_at timestamptz(3) not null default clock_timestamp(),
  ended_at timestamptz(3),
  foreign key (payment_id, order_id) references app.payments (id, order_id),
  check ((reason is null) = (started_by is not null)),
  check (reason is not null or details is null),
  check ((state in ('refunded', 'refused', 'withdrawn')) = (ended_at is not null)),
  check (amount_cents is not null or state in ('requested', 'refused', 'withdrawn'))
);
create index on app.refunds (order_id, requested_at, id);
create index on app.refunds (payment_id);
create index on app.refunds (requested_at desc, id desc);
alter table app.refunds enable row level security;

-- The courses it is about. None when a whole payment goes back that bought nothing.
create table app.refund_lines (
  refund_id uuid not null references app.refunds,
  line_id uuid not null references app.order_lines,
  -- Null until the first approval, and afterwards for a course that was asked for and not approved.
  amount_cents integer check (amount_cents > 0),
  primary key (refund_id, line_id)
);
create index on app.refund_lines (line_id);
alter table app.refund_lines enable row level security;

create table app.refund_history (
  id bigint generated always as identity primary key,
  refund_id uuid not null references app.refunds,
  at timestamptz(3) not null default clock_timestamp(),
  action text not null check (action in ('request', 'start', 'withdraw', 'succeed', 'fail', 'approve', 'confirm', 'refuse', 'retry')),
  -- Null for what the payment company did.
  person_id uuid,
  note text check (note <> '')
);
create index on app.refund_history (refund_id, id);
alter table app.refund_history enable row level security;

-- Each time the company is asked to pay it back. The company gets the refund and the number as one name, so asking again
-- for the same try can never pay twice. Only a try that the company said has failed is followed by another.
create table app.refund_tries (
  refund_id uuid not null references app.refunds,
  number integer not null check (number > 0),
  state text not null default 'open' check (state in ('open', 'succeeded', 'failed')),
  -- The company's own. Null until it has answered.
  reference text check (reference <> ''),
  created_at timestamptz(3) not null default clock_timestamp(),
  checked_at timestamptz(3),
  primary key (refund_id, number)
);
create unique index on app.refund_tries (refund_id) where state = 'open';
create index on app.refund_tries (created_at) where state = 'open';
alter table app.refund_tries enable row level security;

create trigger fixed after update or delete on app.refunds for each row
  execute function app.keep_unchanged('version', 'state', 'amount_cents', 'message', 'ended_at');
create trigger fixed after update or delete on app.refund_lines for each row execute function app.keep_unchanged('amount_cents');
create trigger fixed after update or delete on app.refund_history for each row execute function app.keep_unchanged();
create trigger fixed after update or delete on app.refund_tries for each row execute function app.keep_unchanged('state', 'reference', 'checked_at');
create trigger kept before truncate on app.refunds for each statement execute function app.keep_unchanged();
create trigger kept before truncate on app.refund_lines for each statement execute function app.keep_unchanged();
create trigger kept before truncate on app.refund_history for each statement execute function app.keep_unchanged();
create trigger kept before truncate on app.refund_tries for each statement execute function app.keep_unchanged();

create function app.check_refund_step() returns trigger
  language plpgsql set search_path = ''
as $$
begin
  if new.state <> old.state and not (case old.state
    when 'requested' then new.state in ('awaitingSecond', 'processing', 'refused', 'withdrawn')
    when 'awaitingSecond' then new.state in ('processing', 'refused', 'withdrawn')
    when 'processing' then new.state in ('refunded', 'failed')
    -- The company can find out later that it did pay.
    when 'failed' then new.state in ('awaitingSecond', 'processing', 'refunded', 'refused')
    else false
  end) then
    raise exception 'a refund cannot go from % to %', old.state, new.state using errcode = '23514';
  end if;
  if new.amount_cents is distinct from old.amount_cents and old.state <> 'requested' then
    raise exception 'its amount is decided' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger step before update on app.refunds for each row execute function app.check_refund_step();

-- ---- Disputes ----

-- The payer questioned a payment with their bank. S13 has the work on it.
create table app.disputes (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider ~ '^[a-z][a-zA-Z]*$'),
  -- The company's own.
  reference text not null check (reference <> ''),
  payment_id uuid not null references app.payments,
  opened_at timestamptz(3) not null default clock_timestamp(),
  -- For us: `won` means that we keep the money.
  outcome text check (outcome in ('won', 'lost')),
  ended_at timestamptz(3),
  unique (provider, reference),
  check ((outcome is null) = (ended_at is null))
);
create index on app.disputes (payment_id);
alter table app.disputes enable row level security;

-- One that we lost stays: the payer has the money already, so paying it back as well would be twice.
create function app.is_disputed(p_payment uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select exists (select from app.disputes where payment_id = p_payment and outcome is distinct from 'won');
  end;

-- ---- What the earlier tables learn ----

alter table app.ledger_entries
  add column refund_id uuid unique references app.refunds,
  add constraint ledger_entries_refund_check check (refund_id is null or kind = 'refund');

-- Messages about refunds and disputes too. `missing` is a payment of ours that the company does not list.
alter table app.provider_events
  add column kind text not null default 'payment' check (kind in ('payment', 'refund', 'dispute')),
  add column refund_id uuid references app.refunds,
  drop constraint provider_events_result_check,
  add constraint provider_events_result_check check (result in ('applied', 'late', 'contradicts', 'unknown', 'missing'));
create index on app.provider_events (refund_id) where refund_id is not null;

-- A credit note is a document of its own. The receipt stays as it was.
alter table app.receipts
  drop constraint receipts_kind_check,
  drop constraint receipts_order_id_key,
  drop constraint receipts_payment_id_key,
  add column refund_id uuid unique references app.refunds,
  add constraint receipts_kind_check check (kind in ('receipt', 'creditNote') and (kind = 'creditNote') = (refund_id is not null));
create unique index on app.receipts (order_id) where kind = 'receipt';
create index on app.receipts (order_id);
create index on app.receipts (payment_id);

create or replace function app.check_receipt_at_end() returns trigger
  language plpgsql security definer set search_path = ''
as $$
declare
  v_order uuid := case tg_table_name when 'orders' then (to_jsonb(new) ->> 'id')::uuid else (to_jsonb(new) ->> 'order_id')::uuid end;
begin
  if (select state = 'paid' from app.orders where id = v_order) <> exists (select from app.receipts where order_id = v_order and kind = 'receipt')
    or exists (select from app.receipts join app.payments on payments.id = payment_id where receipts.order_id = v_order and not buys_order) then
    raise exception 'order %: its receipt does not match its state', v_order using errcode = '23514';
  end if;
  return null;
end $$;

-- At the end of each transaction: a refund is `refunded` exactly when its money left, and then its papers are right too.
create function app.check_refund_at_end() returns trigger
  language plpgsql security definer set search_path = ''
as $$
declare
  v_refund app.refunds;
  v_has_lines boolean;
begin
  select * into v_refund from app.refunds
    where id = case tg_table_name when 'refunds' then (to_jsonb(new) ->> 'id')::uuid else (to_jsonb(new) ->> 'refund_id')::uuid end;
  if v_refund.id is null then return null; end if;
  v_has_lines := exists (select from app.refund_lines where refund_id = v_refund.id);
  if (v_refund.state = 'refunded') <> exists (
      select from app.ledger_entries where refund_id = v_refund.id and payment_id = v_refund.payment_id and amount_cents = -v_refund.amount_cents
    ) or (v_refund.state = 'refunded' and v_has_lines) <> exists (select from app.receipts where refund_id = v_refund.id)
    or (v_refund.state = 'processing') <> exists (select from app.refund_tries where refund_id = v_refund.id and state = 'open')
    or (v_refund.amount_cents is not null and v_has_lines
      and v_refund.amount_cents is distinct from (select sum(amount_cents) from app.refund_lines where refund_id = v_refund.id))
    or v_has_lines <> (select buys_order from app.payments where id = v_refund.payment_id)
    or exists (
      select from app.refund_lines lines join app.order_lines on order_lines.id = lines.line_id
      where lines.refund_id = v_refund.id and order_lines.order_id <> v_refund.order_id
    ) then
    raise exception 'refund %: its records do not agree', v_refund.id using errcode = '23514';
  end if;
  return null;
end $$;
create constraint trigger agrees after insert or update on app.refunds
  deferrable initially deferred for each row execute function app.check_refund_at_end();
create constraint trigger agrees after insert or update on app.refund_lines
  deferrable initially deferred for each row execute function app.check_refund_at_end();
create constraint trigger agrees after insert or update on app.refund_tries
  deferrable initially deferred for each row execute function app.check_refund_at_end();
create constraint trigger agrees_with_refund after insert on app.ledger_entries
  deferrable initially deferred for each row execute function app.check_refund_at_end();
create constraint trigger agrees_with_refund after insert on app.receipts
  deferrable initially deferred for each row execute function app.check_refund_at_end();

alter table app.notifications drop constraint notifications_kind_check;
alter table app.notifications add constraint notifications_kind_check
  check (kind in ('orderPaid', 'orderUnderReview', 'orderExpired', 'refundPaid', 'refundRefused'));

alter table app.outbox
  drop constraint outbox_kind_check,
  drop constraint outbox_kind_payment_id_key,
  add column refund_id uuid references app.refunds,
  add constraint outbox_kind_check check (
    kind in ('orderPaid', 'paymentReview', 'refundPaid', 'refundRefused') and (kind in ('refundPaid', 'refundRefused')) = (refund_id is not null)
  );
create unique index on app.outbox (kind, payment_id) where refund_id is null;
create unique index on app.outbox (kind, refund_id) where refund_id is not null;

-- A course that was paid back in full before its batch started has given its place back. Afterwards nobody can take it.
create or replace function app.places_taken(p_batch uuid, p_except uuid default null) returns integer
  language sql stable security definer set search_path = ''
  begin atomic
    select count(distinct orders.id)::integer
    from app.order_courses courses
    join app.order_lines lines on lines.id = courses.line_id
    join app.orders on orders.id = lines.order_id
    left join app.course_access access on access.line_id = courses.line_id and access.course_id = courses.course_id
    where courses.batch_id = p_batch and orders.id is distinct from p_except
      and app.holds_places(orders.state, orders.held_until)
      and (access.withdrawn_at is null or access.withdrawn_at >= courses.starts_at);
  end;

create or replace function app.lock_purchase(p_order uuid) returns void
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
  perform from app.refunds where order_id = p_order order by id for update;
end $$;

-- ---- What is left ----

-- What counts as paid back already, so that two refunds at once cannot promise the same money.
create function app.counts_as_refunded(p_state text) returns boolean
  language sql immutable
  return p_state in ('awaitingSecond', 'processing', 'refunded');

-- What can still be paid back for one course, not counting `p_except`.
create function app.left_to_refund(p_line uuid, p_except uuid default null) returns integer
  language sql stable security definer set search_path = ''
  begin atomic
    select lines.paid_cents - coalesce((
      select sum(parts.amount_cents)::integer from app.refund_lines parts join app.refunds on refunds.id = parts.refund_id
      where parts.line_id = p_line and refunds.id is distinct from p_except and app.counts_as_refunded(refunds.state)
    ), 0)
    from app.order_lines lines where lines.id = p_line;
  end;

-- Whether a second person has to agree. It looks at everything paid back on the order together.
create function app.needs_second(p_refund uuid, p_above integer) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select refund.started_by is not null or refund.amount_cents + coalesce((
      select sum(others.amount_cents) from app.refunds others
      where others.order_id = refund.order_id and others.id <> refund.id and app.counts_as_refunded(others.state)
    ), 0) > p_above
    from app.refunds refund where refund.id = p_refund;
  end;

-- What the student may know about: their own request, or one that staff started once it is on its way.
create function app.refund_is_shown(p_refund uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select started_by is null or exists (select from app.refund_tries where refund_id = p_refund) from app.refunds where id = p_refund;
  end;

create function app.has_open_refund(p_line uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select exists (
      select from app.refund_lines parts join app.refunds on refunds.id = parts.refund_id
      where parts.line_id = p_line and refunds.state in ('requested', 'awaitingSecond', 'processing', 'failed') and app.refund_is_shown(refunds.id)
    );
  end;

-- For the current student: until the access ends, while something is left, and one request at a time.
create function app.can_ask_refund(p_line uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select not app.has_open_refund(p_line)
      and exists (
        select from app.course_access
        where line_id = p_line and person_id = app.current_person() and withdrawn_at is null and ends_at > clock_timestamp()
      )
      and (select paid_cents from app.order_lines where id = p_line) > coalesce((
        select sum(parts.amount_cents) from app.refund_lines parts join app.refunds on refunds.id = parts.refund_id
        where parts.line_id = p_line and refunds.state = 'refunded'
      ), 0);
  end;

-- Whether the current person said the first yes, started it, or sent it again. They cannot give the second yes as well.
create function app.decided_before(p_refund uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select exists (
      select from app.refund_history
      where refund_id = p_refund and person_id = app.current_person() and action in ('request', 'start', 'approve', 'retry')
    );
  end;

-- What the current member of staff can do to a refund now. The pages show it, and the function below asks it again.
create function app.refund_actions(p_refund uuid) returns text[]
  language sql stable security definer set search_path = ''
  begin atomic
    select array(
      select action from (values ('approve', 1), ('confirm', 2), ('retry', 3), ('refuse', 4)) possible (action, place)
      where app.views_payments() and orders.person_id <> app.current_person()
        and case action
          when 'refuse' then refunds.state in ('requested', 'awaitingSecond', 'failed')
          when 'approve' then refunds.state = 'requested' and not app.is_disputed(refunds.payment_id)
          when 'retry' then refunds.state = 'failed' and not app.is_disputed(refunds.payment_id)
          else refunds.state = 'awaitingSecond' and not app.is_disputed(refunds.payment_id) and not app.decided_before(refunds.id)
        end
      order by place
    )
    from app.refunds join app.orders on orders.id = refunds.order_id where refunds.id = p_refund;
  end;

-- What can still go back of a whole payment, not counting `p_except`.
create function app.payment_left(p_payment uuid, p_except uuid) returns integer
  language sql stable security definer set search_path = ''
  begin atomic
    select received_cents - coalesce((
      select sum(amount_cents)::integer from app.refunds
      where payment_id = p_payment and id is distinct from p_except and app.counts_as_refunded(state)
    ), 0)
    from app.payments where id = p_payment;
  end;

-- What the current member of staff can do about a payment that waits for a decision. Nothing while it is being paid back.
create function app.review_actions(p_payment uuid) returns text[]
  language sql stable security definer set search_path = ''
  begin atomic
    select array(
      select action from (values ('giveAccess', 1), ('payBack', 2)) possible (action, place)
      where app.views_payments() and orders.person_id <> app.current_person()
        and payments.review_reason is not null and payments.review_ended_at is null
        and not app.is_disputed(p_payment)
        and not exists (select from app.refunds where payment_id = p_payment and state in ('awaitingSecond', 'processing', 'failed'))
        and (action = 'payBack' or (payments.review_reason not in ('wrongAmount', 'paidTwice') and orders.state = 'underReview'))
      order by place
    )
    from app.payments join app.orders on orders.id = payments.order_id where payments.id = p_payment;
  end;

-- Whether the current member of staff can start paying back courses of a paid order.
create function app.can_start_refund(p_order uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select app.views_payments() and exists (
      select from app.orders join app.payments on payments.order_id = orders.id and payments.buys_order
      where orders.id = p_order and orders.person_id <> app.current_person() and not app.is_disputed(payments.id)
        and exists (select from app.order_lines lines where lines.order_id = p_order and app.left_to_refund(lines.id) > 0)
    );
  end;

-- ---- Asking and deciding, as `dse_request` ----

create function app.add_refund_step(p_refund uuid, p_action text, p_note text) returns void
  language sql security definer set search_path = ''
  begin atomic
    insert into app.refund_history (refund_id, action, person_id, note) values (p_refund, p_action, app.current_person(), p_note);
    update app.refunds set version = version + 1 where id = p_refund;
  end;

create function app.record_money_decision(p_action text, p_record uuid, p_reason text, p_request text) returns void
  language sql security definer set search_path = ''
  begin atomic
    insert into app.audit_events (actor_id, action, record_id, reason, request_id)
      values (app.current_person(), 'commerce.' || p_action, p_record, p_reason, p_request);
  end;

-- The student asks for whole courses of their own order. Finance decides the amounts.
create function app.ask_refund(p_order uuid, p_lines uuid[], p_reason text, p_details text) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.lock_student();
  v_refund uuid;
begin
  if not exists (select from app.orders where id = p_order and person_id = v_person) then
    raise exception 'no such order' using errcode = 'DS404';
  end if;
  perform app.lock_purchase(p_order);
  perform app.refuse_fields((
    select coalesce(jsonb_agg(app.field('lineIds.' || place - 1, 'INVALID_FORMAT') order by place), '[]')
    from unnest(p_lines) with ordinality as asked (id, place)
    where not exists (select from app.order_lines lines where lines.id = asked.id and lines.order_id = p_order)
  ));
  if exists (select from unnest(p_lines) line where app.has_open_refund(line)) then
    raise exception 'one of them is asked for already' using errcode = 'DS409';
  end if;
  if exists (select from unnest(p_lines) line where not app.can_ask_refund(line)) then
    raise exception 'not refundable any more' using errcode = 'DS403';
  end if;
  insert into app.refunds (order_id, payment_id, state, reason, details)
    select p_order, id, 'requested', p_reason, p_details from app.payments where order_id = p_order and buys_order
    returning id into v_refund;
  insert into app.refund_lines (refund_id, line_id) select v_refund, line from unnest(p_lines) line;
  insert into app.refund_history (refund_id, action, person_id) values (v_refund, 'request', v_person);
  return v_refund;
end $$;

-- Withdrawing again changes nothing.
create function app.withdraw_refund(p_order uuid, p_refund uuid) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.lock_student();
  v_state text;
begin
  if not exists (
    select from app.refunds join app.orders on orders.id = refunds.order_id
    where refunds.id = p_refund and orders.id = p_order and orders.person_id = v_person and app.refund_is_shown(refunds.id)
  ) then raise exception 'no such refund' using errcode = 'DS404'; end if;
  perform app.lock_purchase(p_order);
  select state into v_state from app.refunds where id = p_refund and started_by is null;
  if v_state = 'withdrawn' then return; end if;
  if v_state is null or v_state not in ('requested', 'awaitingSecond') then
    raise exception 'it is decided' using errcode = 'DS409';
  end if;
  update app.refunds set state = 'withdrawn', ended_at = clock_timestamp() where id = p_refund;
  perform app.add_refund_step(p_refund, 'withdraw', null);
end $$;

-- Puts the approved amounts on a refund, after checking each against what is left.
create function app.set_refund_amounts(p_refund uuid, p_lines jsonb) returns void
  language plpgsql security definer set search_path = ''
as $$
begin
  perform app.refuse_fields((
    select coalesce(jsonb_agg(
      case when parts.line_id is null then app.field('lines.' || place - 1 || '.lineId', 'INVALID_FORMAT')
        else app.field('lines.' || place - 1 || '.amountCents', 'OUT_OF_RANGE')
          || jsonb_build_object('min', least(1, app.left_to_refund(parts.line_id, p_refund)), 'max', app.left_to_refund(parts.line_id, p_refund)) end
      order by place
    ), '[]')
    from jsonb_array_elements(p_lines) with ordinality as sent (line, place)
    left join app.refund_lines parts on parts.refund_id = p_refund and parts.line_id = (line ->> 'lineId')::uuid
    where parts.line_id is null or (line ->> 'amountCents')::integer > app.left_to_refund(parts.line_id, p_refund)
  ));
  update app.refund_lines set amount_cents = (line ->> 'amountCents')::integer
    from jsonb_array_elements(p_lines) line where refund_id = p_refund and line_id = (line ->> 'lineId')::uuid;
  update app.refunds set amount_cents = (select sum(amount_cents) from app.refund_lines where refund_id = p_refund) where id = p_refund;
end $$;

-- From here on the company may be asked. Our server does that after this transaction.
create function app.send_refund(p_refund uuid) returns void
  language sql security definer set search_path = ''
  begin atomic
    update app.refunds set state = 'processing' where id = p_refund;
    insert into app.refund_tries (refund_id, number)
      select p_refund, coalesce(max(number), 0) + 1 from app.refund_tries where refund_id = p_refund;
  end;

create function app.act_on_refund(
  p_refund uuid, p_action text, p_version integer, p_lines jsonb, p_note text, p_message text, p_second_above integer,
  p_proved boolean, p_request text
) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_order app.orders;
  v_refund app.refunds;
begin
  if not app.views_payments() then raise exception 'not allowed' using errcode = 'DS403'; end if;
  select orders.* into v_order from app.orders join app.refunds on refunds.order_id = orders.id where refunds.id = p_refund;
  if not found then raise exception 'no such refund' using errcode = 'DS404'; end if;
  if v_order.person_id = app.current_person() then raise exception 'their own order' using errcode = 'DS403'; end if;
  if not p_proved then raise exception 'needs proof' using errcode = 'DS401'; end if;
  perform app.lock_purchase(v_order.id);
  select * into v_refund from app.refunds where id = p_refund;
  if v_refund.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  if p_action = 'confirm' and v_refund.state = 'awaitingSecond' and app.decided_before(p_refund) then
    raise exception 'someone else has to agree' using errcode = 'DS403';
  end if;
  if not p_action = any (app.refund_actions(p_refund)) then raise exception 'not possible now' using errcode = 'DS409'; end if;

  if p_action = 'approve' then
    perform app.set_refund_amounts(p_refund, p_lines);
    update app.refunds set message = p_message where id = p_refund;
    if app.needs_second(p_refund, p_second_above) then
      update app.refunds set state = 'awaitingSecond' where id = p_refund;
    else
      perform app.send_refund(p_refund);
    end if;
  elsif p_action = 'confirm' then
    perform app.send_refund(p_refund);
  elsif p_action = 'retry' then
    -- Its amount was free since it failed, so someone may have promised it again. Nobody can correct a field here.
    if exists (select from app.refund_lines where refund_id = p_refund and amount_cents > app.left_to_refund(line_id, p_refund))
      or app.payment_left(v_refund.payment_id, p_refund) < v_refund.amount_cents then
      raise exception 'less is left now' using errcode = 'DS409';
    end if;
    if app.needs_second(p_refund, p_second_above) and not exists (select from app.refund_history where refund_id = p_refund and action = 'confirm') then
      update app.refunds set state = 'awaitingSecond' where id = p_refund;
    else
      perform app.send_refund(p_refund);
    end if;
  else
    update app.refunds set state = 'refused', message = p_message, ended_at = clock_timestamp() where id = p_refund;
    -- The student hears about it only if they ever saw it.
    if app.refund_is_shown(p_refund) then
      insert into app.notifications (person_id, kind, order_id, cause_id) values (v_order.person_id, 'refundRefused', v_order.id, p_refund);
      insert into app.outbox (kind, payment_id, refund_id) values ('refundRefused', v_refund.payment_id, p_refund);
    end if;
  end if;
  perform app.add_refund_step(p_refund, p_action, p_note);
  update app.orders set version = version + 1 where id = v_order.id;
  perform app.record_money_decision('refund' || initcap(p_action), p_refund, p_note, p_request);
end $$;

-- Staff pay back courses that nobody asked for. A second person always has to agree.
create function app.start_refund(p_order uuid, p_lines jsonb, p_note text, p_message text, p_proved boolean, p_request text) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.current_person();
  v_order app.orders;
  v_payment uuid;
  v_refund uuid;
begin
  if not app.views_payments() then raise exception 'not allowed' using errcode = 'DS403'; end if;
  select * into v_order from app.orders where id = p_order;
  if not found then raise exception 'no such order' using errcode = 'DS404'; end if;
  if v_order.person_id = v_person then raise exception 'their own order' using errcode = 'DS403'; end if;
  if not p_proved then raise exception 'needs proof' using errcode = 'DS401'; end if;
  perform app.lock_purchase(p_order);
  select id into v_payment from app.payments where order_id = p_order and buys_order;
  if v_payment is null or app.is_disputed(v_payment) then raise exception 'not possible now' using errcode = 'DS409'; end if;
  insert into app.refunds (order_id, payment_id, state, started_by, amount_cents, message)
    values (p_order, v_payment, 'requested', v_person, null, p_message) returning id into v_refund;
  insert into app.refund_lines (refund_id, line_id)
    select v_refund, lines.id from app.order_lines lines
    where lines.order_id = p_order and lines.id in (select (line ->> 'lineId')::uuid from jsonb_array_elements(p_lines) line);
  perform app.set_refund_amounts(v_refund, p_lines);
  update app.refunds set state = 'awaitingSecond' where id = v_refund;
  insert into app.refund_history (refund_id, action, person_id, note) values (v_refund, 'start', v_person, p_note);
  update app.orders set version = version + 1 where id = p_order;
  perform app.record_money_decision('refundStart', v_refund, p_note, p_request);
  return v_refund;
end $$;

-- A person decides about a payment that arrived and bought nothing.
create function app.resolve_payment(
  p_order uuid, p_payment uuid, p_decision text, p_version integer, p_note text, p_proved boolean, p_request text
) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.current_person();
  v_order app.orders;
  v_refund uuid;
begin
  if not app.views_payments() then raise exception 'not allowed' using errcode = 'DS403'; end if;
  select * into v_order from app.orders where id = p_order;
  if not found then raise exception 'no such order' using errcode = 'DS404'; end if;
  if v_order.person_id = v_person then raise exception 'their own order' using errcode = 'DS403'; end if;
  if not p_proved then raise exception 'needs proof' using errcode = 'DS401'; end if;
  perform app.lock_purchase(p_order);
  select * into v_order from app.orders where id = p_order;
  if v_order.version <> p_version or not p_decision = any (app.review_actions(p_payment)) or not exists (
    select from app.payments where id = p_payment and order_id = p_order
  ) then raise exception 'changed since, or not possible now' using errcode = 'DS409'; end if;

  if p_decision = 'giveAccess' then
    if app.can_give(p_order) is not null then raise exception 'it still does not fit' using errcode = 'DS409'; end if;
    perform app.buy_order(p_payment);
  else
    insert into app.refunds (order_id, payment_id, state, started_by, amount_cents)
      values (p_order, p_payment, 'awaitingSecond', v_person, app.payment_left(p_payment, null)) returning id into v_refund;
    insert into app.refund_history (refund_id, action, person_id, note) values (v_refund, 'start', v_person, p_note);
    update app.orders set version = version + 1 where id = p_order;
  end if;
  perform app.record_money_decision(p_decision, p_order, p_note, p_request);
end $$;

-- ---- What the company said, as `dse_payments` ----

-- The tries that nobody knows the end of, and marks them as asked. For one order, or for all when it is null.
create function app.refunds_to_settle(p_provider text, p_order uuid, p_every interval, p_most integer) returns setof jsonb
  language sql volatile security definer set search_path = ''
  begin atomic
    with due as (
      select tries.refund_id, tries.number, tries.checked_at
      from app.refund_tries tries join app.refunds on refunds.id = tries.refund_id join app.payments on payments.id = refunds.payment_id
      where tries.state = 'open' and payments.provider = p_provider and (p_order is null or refunds.order_id = p_order)
        and (tries.checked_at is null or tries.checked_at < clock_timestamp() - p_every)
      order by tries.checked_at nulls first, tries.created_at limit p_most
      for update of tries skip locked
    )
    update app.refund_tries tries set checked_at = clock_timestamp()
      from due, app.refunds, app.payments
      where tries.refund_id = due.refund_id and tries.number = due.number and refunds.id = due.refund_id and payments.id = refunds.payment_id
      returning jsonb_build_object(
        'refundId', refunds.id, 'try', tries.number, 'reference', tries.reference, 'isFirst', due.checked_at is null,
        'paymentReference', payments.reference, 'amountCents', refunds.amount_cents, 'currency', payments.received_currency
      );
  end;

-- The money has left. Everything that follows from it is saved with it.
create function app.finish_refund(p_refund uuid, p_reference text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_now timestamptz(3) := clock_timestamp();
  v_refund app.refunds;
  v_person uuid;
  v_issuer jsonb := nullif(current_setting('app.receipt_issuer', true), '')::jsonb;
  v_line uuid;
begin
  update app.refunds set state = 'refunded', ended_at = v_now, version = version + 1 where id = p_refund returning * into v_refund;
  insert into app.refund_history (refund_id, action) values (p_refund, 'succeed');
  insert into app.ledger_entries (order_id, payment_id, kind, currency, amount_cents, reference, refund_id)
    select v_refund.order_id, id, 'refund', received_currency, -v_refund.amount_cents, p_reference, p_refund
    from app.payments where id = v_refund.payment_id;
  if exists (select from app.refund_lines where refund_id = p_refund) then
    if v_issuer is null then raise exception 'no receipt details' using errcode = 'DS503'; end if;
    insert into app.receipts (number, kind, order_id, payment_id, refund_id, issued_at, issuer)
      values (app.new_number('CN'), 'creditNote', v_refund.order_id, v_refund.payment_id, p_refund, v_now, v_issuer);
    -- Only the courses that are now paid back in full. Another purchase of the same course keeps its own access.
    for v_line in
      select parts.line_id from app.refund_lines parts join app.order_lines lines on lines.id = parts.line_id
      where parts.refund_id = p_refund and lines.paid_cents <= (
        select sum(all_parts.amount_cents) from app.refund_lines all_parts join app.refunds on refunds.id = all_parts.refund_id
        where all_parts.line_id = parts.line_id and refunds.state = 'refunded'
      )
    loop
      perform app.end_access(v_line);
    end loop;
  else
    update app.payments set review_ended_at = v_now, updated_at = v_now where id = v_refund.payment_id;
    update app.orders set state = 'cancelled' where id = v_refund.order_id and state = 'underReview' and not exists (
      select from app.payments where order_id = v_refund.order_id and review_reason is not null and review_ended_at is null
    );
  end if;
  update app.orders set version = version + 1 where id = v_refund.order_id returning person_id into v_person;
  insert into app.notifications (person_id, kind, order_id, cause_id) values (v_person, 'refundPaid', v_refund.order_id, p_refund);
  insert into app.outbox (kind, payment_id, refund_id) values ('refundPaid', v_refund.payment_id, p_refund);
end $$;

-- As `apply_payment_report`, for one try at a refund. `p_state` is `processing`, `succeeded` or `failed`.
create function app.apply_refund_report(
  p_provider text, p_refund uuid, p_try integer, p_reference text, p_state text, p_currency text, p_cents bigint,
  p_event_key text, p_body_hash text, p_happened_at timestamptz
) returns text
  language plpgsql security definer set search_path = ''
as $$
declare
  v_refund app.refunds;
  v_payment app.payments;
  v_try app.refund_tries;
  v_result text;
begin
  select refunds.* into v_refund from app.refunds join app.payments on payments.id = refunds.payment_id
    where refunds.id = p_refund and payments.provider = p_provider;
  if v_refund.id is not null then
    perform app.lock_purchase(v_refund.order_id);
    select * into v_refund from app.refunds where id = p_refund;
    select * into v_payment from app.payments where id = v_refund.payment_id;
    select * into v_try from app.refund_tries where refund_id = p_refund and number = p_try;
  end if;
  if exists (select from app.provider_events where provider = p_provider and event_key = p_event_key) then return 'repeated'; end if;

  if v_try.refund_id is null or v_try.reference is distinct from p_reference and v_try.reference is not null then
    v_result := 'unknown';
  elsif p_currency is distinct from v_payment.received_currency or p_cents is distinct from v_refund.amount_cents then
    v_result := 'contradicts';
  elsif p_state = v_try.state or (p_state = 'processing' and v_try.state <> 'open') then
    v_result := 'late';
  elsif p_state = 'processing' then
    v_result := case when v_try.reference is null then 'applied' else 'late' end;
    update app.refund_tries set reference = p_reference where refund_id = p_refund and number = p_try;
  elsif v_try.state = 'succeeded' then
    v_result := 'contradicts';
  elsif p_state = 'failed' then
    update app.refund_tries set state = 'failed', reference = p_reference where refund_id = p_refund and number = p_try;
    update app.refunds set state = 'failed', version = version + 1 where id = p_refund;
    insert into app.refund_history (refund_id, action) values (p_refund, 'fail');
    update app.orders set version = version + 1 where id = v_refund.order_id;
    v_result := 'applied';
  elsif v_try.state = 'open' or (v_refund.state = 'failed' and app.payment_left(v_payment.id, p_refund) >= v_refund.amount_cents
    and not exists (select from app.refund_lines where refund_id = p_refund and amount_cents > app.left_to_refund(line_id, p_refund))) then
    update app.refund_tries set state = 'succeeded', reference = p_reference where refund_id = p_refund and number = p_try;
    perform app.finish_refund(p_refund, p_reference);
    v_result := 'applied';
  else
    -- It had failed, and since then it was sent again, refused, or its money was promised to another refund.
    v_result := 'contradicts';
  end if;

  if p_event_key is not null then
    insert into app.provider_events (provider, event_key, body_hash, kind, payment_id, refund_id, state, currency, amount_cents, happened_at, result)
      values (p_provider, p_event_key, p_body_hash, 'refund', case when v_result <> 'unknown' then v_payment.id end,
        case when v_result <> 'unknown' then p_refund end, p_state, p_currency, p_cents, p_happened_at, v_result);
  end if;
  return v_result;
end $$;

-- `p_state` is `open`, `won` or `lost`. It flags the payment and changes nothing else. The first outcome stays.
create function app.apply_dispute_report(
  p_provider text, p_payment uuid, p_payment_reference text, p_reference text, p_state text,
  p_event_key text, p_body_hash text, p_happened_at timestamptz
) returns text
  language plpgsql security definer set search_path = ''
as $$
declare
  v_payment app.payments;
  v_dispute app.disputes;
  v_result text;
begin
  select * into v_payment from app.payments where id = p_payment and provider = p_provider;
  if v_payment.id is not null then
    perform app.lock_purchase(v_payment.order_id);
    select * into v_payment from app.payments where id = p_payment;
  end if;
  if exists (select from app.provider_events where provider = p_provider and event_key = p_event_key) then return 'repeated'; end if;
  select * into v_dispute from app.disputes where provider = p_provider and reference = p_reference;

  -- The message that it was paid is still on its way. Nothing is saved, so the company sends this one again.
  if v_payment.state <> 'paid' and v_payment.reference = p_payment_reference then raise exception 'not paid yet' using errcode = 'DS409'; end if;
  if v_payment.id is null or v_payment.reference is distinct from p_payment_reference
    or v_dispute.payment_id <> p_payment then
    v_result := 'unknown';
  elsif v_dispute.id is null then
    insert into app.disputes (provider, reference, payment_id, outcome, ended_at)
      values (p_provider, p_reference, p_payment, nullif(p_state, 'open'), case when p_state <> 'open' then clock_timestamp() end);
    v_result := 'applied';
  elsif p_state = 'open' or p_state = v_dispute.outcome then
    v_result := 'late';
  elsif v_dispute.outcome is null then
    update app.disputes set outcome = p_state, ended_at = clock_timestamp() where id = v_dispute.id;
    v_result := 'applied';
  else
    v_result := 'contradicts';
  end if;
  if v_result = 'applied' then update app.orders set version = version + 1 where id = v_payment.order_id; end if;

  insert into app.provider_events (provider, event_key, body_hash, kind, payment_id, state, happened_at, result)
    values (p_provider, p_event_key, p_body_hash, 'dispute', case when v_result <> 'unknown' then p_payment end, p_state, p_happened_at, v_result);
  return v_result;
end $$;

-- ---- Comparing our records with the company's ----

-- Payments whose page has closed and whose end we never heard, and marks them as asked.
create function app.payments_to_ask(p_provider text, p_most integer) returns setof jsonb
  language sql volatile security definer set search_path = ''
  begin atomic
    update app.payments set checked_at = clock_timestamp()
      where id in (
        select id from app.payments
        where provider = p_provider and state in ('pending', 'processing') and closes_at < clock_timestamp()
          and closes_at > clock_timestamp() - interval '30 days'
        order by checked_at nulls first, id limit p_most for update skip locked
      )
      returning jsonb_build_object('paymentId', id, 'reference', reference);
  end;

-- Writes down each payment since `p_from` that we have as paid and the company does not list. Says how many are new.
create function app.note_missing(p_provider text, p_from timestamptz, p_to timestamptz, p_listed text[]) returns integer
  language plpgsql security definer set search_path = ''
as $$
declare
  v_count integer;
begin
  insert into app.provider_events (provider, event_key, body_hash, payment_id, state, currency, amount_cents, happened_at, result)
    select provider, 'compare:missing:' || id, repeat('0', 64), id, state, received_currency, received_cents, clock_timestamp(), 'missing'
    from app.payments
    where provider = p_provider and state = 'paid' and created_at between p_from and p_to and not reference = any (p_listed)
    on conflict (provider, event_key) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

alter table app.job_clock add column compared_at timestamptz(3);

-- Since when to compare, if it is time to. Only one of several asks gets an answer. It always looks `p_back` again.
create function app.take_comparison(p_every interval, p_back interval) returns timestamptz
  language sql security definer set search_path = ''
  begin atomic
    update app.job_clock set compared_at = clock_timestamp()
      from (select compared_at as last_at from app.job_clock for update) before
      where before.last_at is null or before.last_at < clock_timestamp() - p_every
      returning coalesce(before.last_at, clock_timestamp()) - p_back;
  end;

-- As before, and also once more after a sale or while a refund is on its way, so that the comparison sees them.
-- A site that sells nothing is not woken.
drop function app.plan_wake(interval);
create function app.plan_wake(p_least interval, p_compare interval) returns integer
  language sql security definer set search_path = ''
  begin atomic
    update app.job_clock set wake_at = next.at
      from (
        select greatest(min(due.at), clock_timestamp() + p_least) as at from (
          select due_at from app.outbox where done_at is null and set_aside_at is null
          union all
          select coalesce(compared_at, clock_timestamp()) + p_compare from app.job_clock
          where exists (select from app.payments where created_at > coalesce(job_clock.compared_at, '-infinity') - p_compare)
            or exists (select from app.refund_tries where state = 'open')
        ) due (at) having count(*) > 0
      ) next
      where wake_at is null or wake_at <= clock_timestamp() or wake_at > next.at
      returning ceil(extract(epoch from wake_at - clock_timestamp()))::integer;
  end;

-- ---- What people may read ----

-- Lower case, with a space before each word, so that a search finds only the start of one. The signs between words are
-- listed, because whether a Chinese character counts as a letter depends on the database's language.
create function app.search_words(p_text text) returns text
  language sql immutable
  return ' ' || lower(regexp_replace(p_text, '[][[:space:]@._+''()/,-]+', ' ', 'g'));

create or replace view app.my_orders with (security_barrier) as
  select id, number, version, app.order_state(state, held_until) as state, locale, currency, subtotal_cents, discount_cents,
    total_cents, coupon_code, created_at, pay_before, held_until, paid_at,
    (
      select coalesce(sum(parts.amount_cents), 0)::integer from app.refund_lines parts join app.refunds on refunds.id = parts.refund_id
      where refunds.order_id = orders.id and refunds.state = 'refunded'
    ) as refunded_cents
  from app.orders where person_id = (select app.current_person());

create or replace view app.my_order_lines with (security_barrier) as
  select lines.*,
    (
      select coalesce(sum(parts.amount_cents), 0)::integer from app.refund_lines parts join app.refunds on refunds.id = parts.refund_id
      where parts.line_id = lines.id and refunds.state = 'refunded'
    ) as refunded_cents,
    app.can_ask_refund(lines.id) as can_ask_refund
  from app.order_lines lines
  where exists (select from app.orders where orders.id = lines.order_id and person_id = (select app.current_person()));

-- What staff are still deciding looks like a request, and one that failed looks as if it is on its way.
create view app.my_refunds with (security_barrier) as
  select refunds.id, refunds.order_id, shown.state, refunds.reason, refunds.requested_at, refunds.ended_at,
    case when shown.state in ('processing', 'refunded') then refunds.amount_cents end as amount_cents,
    case when shown.state <> 'requested' and shown.state <> 'withdrawn' then refunds.message end as message,
    array(
      select parts.line_id from app.refund_lines parts join app.order_lines lines on lines.id = parts.line_id
      where parts.refund_id = refunds.id and (parts.amount_cents is not null or shown.state not in ('processing', 'refunded'))
      order by lines.position
    ) as line_ids
  from app.refunds
  cross join lateral (
    select case refunds.state when 'awaitingSecond' then 'requested' when 'failed' then 'processing' else refunds.state end as state
  ) shown
  where exists (select from app.orders where orders.id = refunds.order_id and person_id = (select app.current_person()))
    and (refunds.started_by is null or exists (select from app.refund_tries where refund_id = refunds.id));

create or replace view app.managed_orders with (security_barrier) as
  select id, number, version, person_id, app.order_state(state, held_until) as state, first_name, last_name, name_order, email,
    currency, subtotal_cents, discount_cents, total_cents, coupon_code, created_at, paid_at,
    (
      select coalesce(sum(parts.amount_cents), 0)::integer from app.refund_lines parts join app.refunds on refunds.id = parts.refund_id
      where refunds.order_id = orders.id and refunds.state = 'refunded'
    ) as refunded_cents,
    (
      select method from app.payments where order_id = orders.id and method is not null order by buys_order desc, created_at desc, id desc limit 1
    ) as method,
    exists (
      select from app.payments join app.disputes on disputes.payment_id = payments.id
      where payments.order_id = orders.id and outcome is distinct from 'won'
    ) as is_disputed,
    exists (select from app.payments where order_id = orders.id and review_reason is not null and review_ended_at is null) as needs_review
  from app.orders where (select app.views_payments());

create or replace view app.managed_order_lines with (security_barrier) as
  select lines.*, (
      select coalesce(sum(parts.amount_cents), 0)::integer from app.refund_lines parts join app.refunds on refunds.id = parts.refund_id
      where parts.line_id = lines.id and refunds.state = 'refunded'
    ) as refunded_cents
  from app.order_lines lines where (select app.views_payments());

create view app.managed_refunds with (security_barrier) as
  select refunds.id, refunds.state, refunds.version, refunds.order_id, orders.number as order_number,
    orders.first_name, orders.last_name, orders.name_order, orders.email, payments.received_currency as currency, refunds.amount_cents,
    refunds.requested_at, refunds.payment_id, payments.reference as payment_reference, payments.received_cents as payment_cents,
    exists (select from app.disputes where payment_id = refunds.payment_id and outcome is distinct from 'won') as is_disputed, refunds.reason, refunds.details, refunds.message,
    app.refund_actions(refunds.id) as actions,
    refunds.state in ('requested', 'awaitingSecond', 'failed') as is_waiting
  from app.refunds join app.orders on orders.id = refunds.order_id join app.payments on payments.id = refunds.payment_id
  where (select app.views_payments());

create view app.managed_refund_lines with (security_barrier) as
  select parts.refund_id, parts.line_id, lines.position, lines.title_en, lines.title_zh, lines.paid_cents,
    lines.paid_cents - (
      select coalesce(sum(others.amount_cents), 0)::integer from app.refund_lines others join app.refunds on refunds.id = others.refund_id
      where others.line_id = parts.line_id and others.refund_id <> parts.refund_id and refunds.state in ('awaitingSecond', 'processing', 'refunded')
    ) as left_cents, parts.amount_cents
  from app.refund_lines parts join app.order_lines lines on lines.id = parts.line_id where (select app.views_payments());

create view app.managed_refund_history with (security_barrier) as
  select history.id, history.refund_id, history.at, history.action, history.note, profiles.first_name, profiles.last_name, profiles.name_order
  from app.refund_history history left join app.profiles on profiles.person_id = history.person_id where (select app.views_payments());

-- The payments that wait for a decision, and what the current person can do about each.
create view app.managed_reviews with (security_barrier) as
  select id as payment_id, order_id, review_reason as reason, paid_at as since, app.review_actions(id) as actions
  from app.payments where review_reason is not null and review_ended_at is null and (select app.views_payments());

drop view app.my_receipts, app.managed_receipts, app.receipt_details;
-- Granted to nobody. A credit note lists what was paid back for each course, and names the receipt that it corrects.
create view app.receipt_details as
  select receipts.id, receipts.number, receipts.kind, receipts.issued_at, receipts.issuer, receipts.order_id,
    orders.number as order_number, corrected.number as receipt_number,
    orders.person_id, orders.first_name, orders.last_name, orders.name_order, orders.email, orders.currency,
    coalesce(refunds.amount_cents, orders.subtotal_cents) as subtotal_cents,
    case when refunds.id is null then orders.discount_cents else 0 end as discount_cents,
    coalesce(refunds.amount_cents, orders.total_cents) as total_cents,
    coalesce(refunds.ended_at, payments.paid_at) as paid_at, payments.method,
    case when refunds.id is null then payments.reference
      else (select reference from app.refund_tries where refund_id = refunds.id and state = 'succeeded') end as reference,
    (
      select jsonb_agg(jsonb_build_object(
        'title', jsonb_build_object('en', title_en, 'zh-HK', title_zh),
        'priceCents', case when refunds.id is null then lines.price_cents else parts.amount_cents end,
        'discountCents', case when refunds.id is null then lines.discount_cents else 0 end
      ) order by position)
      from app.order_lines lines left join app.refund_lines parts on parts.refund_id = refunds.id and parts.line_id = lines.id
      where lines.order_id = receipts.order_id and (refunds.id is null or parts.amount_cents is not null)
    ) as lines
  from app.receipts join app.orders on orders.id = receipts.order_id join app.payments on payments.id = receipts.payment_id
  left join app.refunds on refunds.id = receipts.refund_id
  left join app.receipts corrected on corrected.order_id = receipts.order_id and corrected.kind = 'receipt' and receipts.kind = 'creditNote';

create view app.my_receipts with (security_barrier) as
  select * from app.receipt_details where person_id = (select app.current_person());
create view app.managed_receipts with (security_barrier) as
  select * from app.receipt_details where (select app.views_payments());

grant execute on function app.ask_refund, app.withdraw_refund, app.act_on_refund, app.start_refund, app.resolve_payment,
  app.can_ask_refund, app.refund_actions, app.review_actions, app.can_start_refund, app.search_words to dse_request;
grant select on app.my_refunds, app.managed_refunds, app.managed_refund_lines, app.managed_refund_history, app.managed_reviews,
  app.my_receipts, app.managed_receipts to dse_request;
grant execute on function app.refunds_to_settle, app.apply_refund_report, app.apply_dispute_report, app.payments_to_ask,
  app.note_missing to dse_payments;
grant execute on function app.take_comparison, app.plan_wake to dse_jobs;
