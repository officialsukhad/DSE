-- Disputes, settlement, the finance report and what tutors earn. All of it is worked out from the ledger, and only a lost
-- dispute writes to it.

-- ---- What a bundle gives to each of its courses ----

-- The prices of the courses when the order was made. They share out what the bundle brought.
create table app.course_shares (
  line_id uuid not null,
  course_id uuid not null,
  weight integer not null check (weight >= 0),
  primary key (line_id, course_id),
  foreign key (line_id, course_id) references app.order_courses (line_id, course_id)
);
alter table app.course_shares enable row level security;
create trigger fixed after update or delete on app.course_shares for each row execute function app.keep_unchanged();

create function app.keep_share() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  insert into app.course_shares (line_id, course_id, weight)
    values (new.line_id, new.course_id, coalesce((select price_cents from app.public_courses where id = new.course_id), 0));
  return null;
end $$;
create trigger shared after insert on app.order_courses for each row execute function app.keep_share();
insert into app.course_shares (line_id, course_id, weight)
  select line_id, course_id, coalesce((select price_cents from app.public_courses where id = course_id), 0) from app.order_courses;

-- One part of an amount in whole cents. All parts of it together are exactly the amount.
create function app.share_of(p_amount integer, p_before bigint, p_until bigint, p_whole bigint) returns integer
  language sql immutable
  return (p_amount::bigint * p_until / p_whole - p_amount::bigint * p_before / p_whole)::integer;

-- ---- Disputes ----

alter table app.disputes
  add column version integer not null default 1 check (version > 0),
  -- The company's words and its last day for an answer.
  add column reason text check (reason <> ''),
  add column answer_by timestamptz(3),
  -- What was sent to the company. Without the time, nobody knows yet whether it arrived.
  add column evidence jsonb,
  add column evidence_by uuid references identity.users on delete set null,
  add column evidence_at timestamptz(3),
  add constraint disputes_evidence_check check (evidence_at is null or evidence is not null);

create table app.dispute_notes (
  id bigint generated always as identity primary key,
  dispute_id uuid not null references app.disputes,
  at timestamptz(3) not null default clock_timestamp(),
  author_id uuid references identity.users on delete set null,
  text text not null check (text <> '')
);
create index on app.dispute_notes (dispute_id, id);
alter table app.dispute_notes enable row level security;

-- What an entry of a lost dispute took from each line of the order.
create table app.dispute_lines (
  entry_id uuid not null references app.ledger_entries,
  line_id uuid not null references app.order_lines,
  amount_cents integer not null check (amount_cents > 0),
  primary key (entry_id, line_id)
);
create index on app.dispute_lines (line_id);
alter table app.dispute_lines enable row level security;
create trigger fixed after update or delete on app.dispute_lines for each row execute function app.keep_unchanged();

alter table app.ledger_entries
  add column dispute_id uuid references app.disputes,
  drop constraint ledger_entries_kind_check,
  add constraint ledger_entries_kind_check check (kind in ('payment', 'refund', 'correction', 'dispute')),
  add constraint ledger_entries_dispute_check check ((dispute_id is not null) = (kind = 'dispute') and (kind <> 'dispute' or amount_cents < 0));
create index on app.ledger_entries (recorded_at, id);
create index on app.ledger_entries (dispute_id) where dispute_id is not null;

-- As before, less what lost disputes took. So a refund that failed is not believed to have been paid after all, once the
-- payer had that money through the dispute.
create or replace function app.payment_left(p_payment uuid, p_except uuid) returns integer
  language sql stable security definer set search_path = ''
  begin atomic
    select received_cents - coalesce((
      select sum(amount_cents)::integer from app.refunds
      where payment_id = p_payment and id is distinct from p_except and app.counts_as_refunded(state)
    ), 0) + coalesce((select sum(amount_cents)::integer from app.ledger_entries where payment_id = p_payment and kind = 'dispute'), 0)
    from app.payments where id = p_payment;
  end;

-- Writes what a lost dispute takes: everything that is still ours. What was paid back before is not lost twice.
create function app.write_loss(p_dispute uuid) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_dispute app.disputes;
  v_payment app.payments;
  v_left integer;
  v_entry uuid;
begin
  select * into v_dispute from app.disputes where id = p_dispute;
  select * into v_payment from app.payments where id = v_dispute.payment_id;
  -- A refund that is on its way takes its part itself. If it fails, this is done again.
  v_left := (select coalesce(sum(amount_cents), 0) from app.ledger_entries where payment_id = v_payment.id)
    - (select coalesce(sum(amount_cents), 0) from app.refunds where payment_id = v_payment.id and state = 'processing');
  if v_left <= 0 then return; end if;
  insert into app.ledger_entries (order_id, payment_id, kind, currency, amount_cents, reference, dispute_id)
    values (v_payment.order_id, v_payment.id, 'dispute', v_payment.received_currency, -v_left, v_dispute.reference, p_dispute) returning id into v_entry;
  if v_payment.buys_order then
    insert into app.dispute_lines (entry_id, line_id, amount_cents)
      select v_entry, id, left_cents from (
        select lines.id, lines.paid_cents - (select coalesce(sum(parts.amount_cents), 0) from app.refund_lines parts join app.refunds on refunds.id = parts.refund_id
          where parts.line_id = lines.id and refunds.state in ('refunded', 'processing')) - (select coalesce(sum(taken.amount_cents), 0) from app.dispute_lines taken where taken.line_id = lines.id) as left_cents
        from app.order_lines lines where lines.order_id = v_payment.order_id
      ) lines where left_cents > 0;
  end if;
end $$;

-- The payer has the money back.
create function app.lose_dispute(p_dispute uuid) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_now timestamptz(3) := clock_timestamp();
  v_payment app.payments;
begin
  perform app.write_loss(p_dispute);
  select payments.* into v_payment from app.payments join app.disputes on disputes.payment_id = payments.id where disputes.id = p_dispute;
  if v_payment.buys_order then
    -- Also for whoever has it now, after it was moved.
    update app.course_access set withdrawn_at = v_now, ended_by = 'dispute', version = version + 1
      where withdrawn_at is null and line_id in (select id from app.order_lines where order_id = v_payment.order_id);
  elsif v_payment.review_reason is not null and v_payment.review_ended_at is null then
    -- Nothing is left to decide about.
    update app.payments set review_ended_at = v_now, updated_at = v_now where id = v_payment.id;
    update app.orders set state = 'cancelled' where id = v_payment.order_id and state = 'underReview' and not exists (
      select from app.payments where order_id = v_payment.order_id and review_reason is not null and review_ended_at is null
    );
  end if;
end $$;
select app.lose_dispute(id) from app.disputes where outcome = 'lost';

-- Its part was left out while it was on its way. Now it never leaves, so the lost dispute has it as well.
create function app.lose_failed_refund() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  perform app.write_loss(id) from (select id from app.disputes where payment_id = new.payment_id and outcome = 'lost' order by ended_at limit 1) lost;
  return null;
end $$;
create trigger lost_after_all after update of state on app.refunds for each row
  when (old.state = 'processing' and new.state = 'failed') execute function app.lose_failed_refund();

-- As before. Now losing one ends the access and writes the loss, and the company may say why and until when we can answer.
drop function app.apply_dispute_report(text, uuid, text, text, text, text, text, timestamptz);
create function app.apply_dispute_report(
  p_provider text, p_payment uuid, p_payment_reference text, p_reference text, p_state text, p_reason text, p_answer_by timestamptz,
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
  select * into v_dispute from app.disputes where provider = p_provider and reference = p_reference for update;

  -- The message that it was paid is still on its way. Nothing is saved, so the company sends this one again.
  if v_payment.state <> 'paid' and v_payment.reference = p_payment_reference then raise exception 'not paid yet' using errcode = 'DS409'; end if;
  if v_payment.id is null or v_payment.reference is distinct from p_payment_reference
    or v_dispute.payment_id <> p_payment then
    v_result := 'unknown';
  elsif v_dispute.id is null then
    insert into app.disputes (provider, reference, payment_id, reason, answer_by, outcome, ended_at)
      values (p_provider, p_reference, p_payment, p_reason, p_answer_by, nullif(p_state, 'open'), case when p_state <> 'open' then clock_timestamp() end)
      returning * into v_dispute;
    v_result := 'applied';
  elsif p_state = 'open' or p_state = v_dispute.outcome then
    v_result := 'late';
  elsif v_dispute.outcome is null then
    update app.disputes set outcome = p_state, ended_at = clock_timestamp(), version = version + 1 where id = v_dispute.id;
    v_result := 'applied';
  else
    v_result := 'contradicts';
  end if;
  if v_result = 'applied' then
    if p_state = 'lost' then perform app.lose_dispute(v_dispute.id); end if;
    update app.orders set version = version + 1 where id = v_payment.order_id;
  end if;

  insert into app.provider_events (provider, event_key, body_hash, kind, payment_id, state, happened_at, result)
    values (p_provider, p_event_key, p_body_hash, 'dispute', case when v_result <> 'unknown' then p_payment end, p_state, p_happened_at, v_result);
  return v_result;
end $$;
grant execute on function app.apply_dispute_report to dse_payments;

create function app.require_finance() returns void
  language plpgsql stable security definer set search_path = ''
as $$
begin
  if not app.holds('finance') then raise exception 'not allowed' using errcode = 'DS403'; end if;
end $$;

-- How much was used, and never what of it.
create function app.dispute_facts(p_payment uuid) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    with known as (select orders.id, orders.person_id, orders.created_at, payments.paid_at from app.payments join app.orders on orders.id = payments.order_id where payments.id = p_payment),
      given as (select distinct courses.course_id from app.order_courses courses join app.order_lines lines on lines.id = courses.line_id where lines.order_id = (select id from known))
    select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'value', value) order by place) filter (where value is not null), '[]') from (
      select 1, 'orderedAt', (select app.iso(created_at) from known)
      union all select 2, 'paidAt', (select app.iso(paid_at) from known)
      union all select 3, 'accessFrom', (select app.iso(min(access.starts_at)) from app.course_access access join app.order_lines lines on lines.id = access.line_id where lines.order_id = (select id from known) and access.source = 'order')
      union all select 4, 'lessonsOpened', (select count(*)::text from app.lesson_progress where person_id = (select person_id from known) and course_id in (select course_id from given))
      union all select 5, 'watchedPercent', (
        select app.percent_of((select coalesce(sum(days.seconds), 0)::integer from app.watched_days days where days.person_id = (select person_id from known) and days.course_id in (select course_id from given)), sum(videos.seconds)::integer)::text
        from app.videos where videos.course_id in (select course_id from given) and not videos.archived having sum(videos.seconds) > 0)
      union all select 6, 'refundedCents', (select coalesce(-sum(amount_cents), 0)::text from app.ledger_entries where payment_id = p_payment and kind = 'refund')
    ) facts (place, kind, value) where app.holds('finance');
  end;

create view app.managed_disputes with (security_barrier) as
  select disputes.id, disputes.version, disputes.opened_at, disputes.reason, disputes.answer_by, disputes.reference, payments.reference as payment_reference,
    orders.id as order_id, orders.number as order_number, payments.method, payments.received_cents as amount_cents,
    coalesce(disputes.outcome, case when disputes.evidence_at is null then 'open' else 'evidenceSent' end) as state,
    coalesce(disputes.evidence -> 'facts', app.dispute_facts(payments.id)) as facts,
    (select coalesce(jsonb_agg(jsonb_build_object('at', app.iso(notes.at), 'byName', coalesce(app.staff_name(notes.author_id), '–'), 'text', notes.text) order by notes.id), '[]')
      from (select * from app.dispute_notes where dispute_id = disputes.id order by id desc limit 100) notes) as notes,
    disputes.outcome is null and disputes.evidence_at is null and coalesce(disputes.answer_by > clock_timestamp(), true) as can_send_evidence,
    case when disputes.evidence_at is null then disputes.evidence ->> 'words' end as tried_words
  from app.disputes join app.payments on payments.id = disputes.payment_id join app.orders on orders.id = payments.order_id where (select app.holds('finance'));

create function app.add_dispute_note(p_dispute uuid, p_text text) returns uuid
  language plpgsql security definer set search_path = ''
as $$
begin
  perform app.require_finance();
  if not exists (select from app.disputes where id = p_dispute) then raise exception 'no such dispute' using errcode = 'DS404'; end if;
  insert into app.dispute_notes (dispute_id, author_id, text) values (p_dispute, app.current_person(), p_text);
  return p_dispute;
end $$;

-- Keeps what is about to be sent, facts and words. Null if it was sent already. Our server then sends it, after this
-- transaction, under the name of the dispute, so that the company takes it once. Until it is known to have arrived, only
-- exactly the same can be sent again, by anyone in Finance: the company keeps the first one, and so do we.
create function app.prepare_evidence(p_dispute uuid, p_version integer, p_words text, p_proved boolean) returns jsonb
  language plpgsql security definer set search_path = ''
as $$
declare
  v_dispute app.disputes;
begin
  perform app.require_finance();
  if not p_proved then raise exception 'needs proof' using errcode = 'DS401'; end if;
  select * into v_dispute from app.disputes where id = p_dispute for update;
  if not found then raise exception 'no such dispute' using errcode = 'DS404'; end if;
  -- The first reply may have been lost.
  if v_dispute.evidence_at is not null and v_dispute.evidence ->> 'words' = p_words and v_dispute.evidence_by = app.current_person() then return null; end if;
  if v_dispute.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  if v_dispute.outcome is not null or v_dispute.evidence_at is not null or v_dispute.answer_by <= clock_timestamp() then raise exception 'not now' using errcode = 'DS403'; end if;
  if v_dispute.evidence ->> 'words' <> p_words then raise exception 'something else is on its way' using errcode = 'DS409'; end if;
  update app.disputes set evidence = coalesce(evidence, jsonb_build_object('words', p_words, 'facts', app.dispute_facts(payment_id))), evidence_by = app.current_person() where id = p_dispute returning * into v_dispute;
  return jsonb_build_object('disputeId', v_dispute.id, 'reference', v_dispute.reference) || v_dispute.evidence;
end $$;

create function app.evidence_sent(p_dispute uuid, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
begin
  perform app.require_finance();
  update app.disputes set evidence_at = clock_timestamp(), version = version + 1 where id = p_dispute and evidence is not null and evidence_at is null;
  if found then insert into app.audit_events (action, actor_id, record_id, request_id) values ('finance.evidenceSent', app.current_person(), p_dispute, p_request); end if;
end $$;

-- ---- Settlement ----

create table app.settlements (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1 check (version > 0),
  reference text not null check (reference <> ''),
  file_id uuid not null unique references app.files,
  -- Of the content, so that the same statement is never counted twice.
  file_hash text not null unique check (file_hash ~ '^[0-9a-f]{64}$'),
  from_day date not null,
  to_day date not null check (to_day >= from_day),
  currency text not null check (currency = 'HKD'),
  payout_cents integer not null,
  received_at timestamptz(3) not null default clock_timestamp(),
  accepted_by uuid references identity.users on delete set null,
  accepted_at timestamptz(3),
  note text check (note <> '')
);
create index on app.settlements (received_at desc, id desc);
alter table app.settlements enable row level security;
create trigger fixed after update or delete on app.settlements for each row execute function app.keep_unchanged('version', 'accepted_by', 'accepted_at', 'note');

create table app.settlement_lines (
  settlement_id uuid not null references app.settlements,
  position integer not null check (position > 0),
  -- As the company wrote it, and the payment of ours that it means.
  payment text not null,
  payment_id uuid references app.payments,
  kind text not null check (kind in ('payment', 'refund', 'dispute')),
  -- What was paid back or lost is below zero.
  amount_cents integer not null,
  fee_cents integer not null,
  paid_on date not null,
  -- The line of our ledger that it is about. No other statement can have the same.
  entry_id uuid unique references app.ledger_entries,
  primary key (settlement_id, position)
);
create index on app.settlement_lines (payment_id);
alter table app.settlement_lines enable row level security;
create trigger fixed after update or delete on app.settlement_lines for each row execute function app.keep_unchanged('payment_id', 'entry_id');

create table app.settlement_problems (
  id uuid primary key default gen_random_uuid(),
  settlement_id uuid not null references app.settlements,
  position integer not null,
  why text not null check (why in ('notInLedger', 'notInStatement', 'amountDiffers', 'repeated')),
  payment text,
  order_id uuid references app.orders,
  statement_cents integer,
  ledger_cents integer,
  explanation text check (explanation <> ''),
  explained_by uuid references identity.users on delete set null,
  explained_at timestamptz(3),
  unique (settlement_id, position)
);
alter table app.settlement_problems enable row level security;
create trigger fixed after update or delete on app.settlement_problems for each row execute function app.keep_unchanged('explanation', 'explained_by', 'explained_at');

-- `p_lines` is what the file says, already read. The same file twice is the first settlement.
create function app.add_settlement(p_file uuid, p_hash text, p_reference text, p_payout integer, p_lines jsonb, p_request text) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
  v_first date;
  v_last date;
begin
  perform app.require_finance();
  -- One at a time, so that no line of the ledger is taken by two.
  perform pg_advisory_xact_lock(hashtextextended('settlements', 0));
  select id into v_id from app.settlements where file_hash = p_hash;
  if found then return v_id; end if;
  v_id := gen_random_uuid();
  if app.use_files('statement', v_id, 0, jsonb_build_array(jsonb_build_object('id', p_file, 'purpose', 'settlementStatement'))) <> '{}' then
    perform app.refuse_fields(jsonb_build_array(app.field('fileId', 'INVALID_FORMAT')));
  end if;
  select min(paid_on), max(paid_on) into v_first, v_last from jsonb_to_recordset(p_lines) lines (paid_on date);
  insert into app.settlements (id, reference, file_id, file_hash, from_day, to_day, currency, payout_cents) values (v_id, p_reference, p_file, p_hash, v_first, v_last, 'HKD', p_payout);
  insert into app.settlement_lines (settlement_id, position, payment, payment_id, kind, amount_cents, fee_cents, paid_on)
    select v_id, lines.place, lines.payment, (select id from app.payments where payments.reference = lines.payment or payments.id::text = lines.payment order by payments.reference = lines.payment desc nulls last limit 1),
      lines.kind, lines.amount, lines.fee, lines.paid_on
    from rows from (jsonb_to_recordset(p_lines) as (payment text, kind text, amount integer, fee integer, paid_on date)) with ordinality lines (payment, kind, amount, fee, paid_on, place);

  -- The same amount first. Then whatever is left of the same payment and kind, which differs.
  for v_pass in 1..2 loop
    with asked as (
      select position, payment_id, kind, amount_cents, row_number() over (partition by payment_id, kind, case v_pass when 1 then amount_cents end order by position) as nth
      from app.settlement_lines where settlement_id = v_id and payment_id is not null and entry_id is null
    ), free as (
      select entries.id, entries.payment_id, entries.kind, entries.amount_cents, row_number() over (partition by entries.payment_id, entries.kind, case v_pass when 1 then entries.amount_cents end order by entries.recorded_at, entries.id) as nth
      from app.ledger_entries entries where entries.payment_id in (select payment_id from asked) and entries.currency = 'HKD'
        and not exists (select from app.settlement_lines where entry_id = entries.id)
    )
    update app.settlement_lines lines set entry_id = free.id from asked join free using (payment_id, kind, nth)
      where lines.settlement_id = v_id and lines.position = asked.position and (v_pass = 2 or asked.amount_cents = free.amount_cents);
  end loop;

  insert into app.settlement_problems (settlement_id, position, why, payment, order_id, statement_cents, ledger_cents)
    select v_id, row_number() over (order by place, at, id), why, payment, order_id, statement_cents, ledger_cents from (
      select lines.position as place, null::timestamptz as at, null::uuid as id, case
          when entries.id is not null then 'amountDiffers'
          when exists (select from app.ledger_entries known where known.payment_id = lines.payment_id and known.kind = lines.kind) then 'repeated'
          else 'notInLedger' end as why,
        lines.payment, payments.order_id, lines.amount_cents as statement_cents, entries.amount_cents as ledger_cents
      from app.settlement_lines lines left join app.payments on payments.id = lines.payment_id left join app.ledger_entries entries on entries.id = lines.entry_id
      where lines.settlement_id = v_id and lines.amount_cents is distinct from entries.amount_cents
      union all
      -- What we have for these days and no statement has.
      select null, entries.recorded_at, entries.id, 'notInStatement', payments.reference, entries.order_id, null, entries.amount_cents
      from app.ledger_entries entries join app.payments on payments.id = entries.payment_id
      where entries.recorded_at >= app.start_of_day(v_first) and entries.recorded_at < app.start_of_day(v_last + 1) and entries.currency = 'HKD' and entries.kind <> 'correction'
        and not exists (select from app.settlement_lines where entry_id = entries.id)
    ) found;
  insert into app.audit_events (action, actor_id, record_id, record_key, request_id) values ('finance.settlementAdded', app.current_person(), v_id, p_reference, p_request);
  return v_id;
end $$;

create function app.settlement_sums(p_settlement uuid) returns table (lines integer, paid_cents integer, refunded_cents integer, fee_cents integer, ledger_cents integer, problems integer, unexplained integer)
  language sql stable security definer set search_path = ''
  begin atomic
    select count(*)::integer, coalesce(sum(lines.amount_cents) filter (where lines.kind = 'payment'), 0)::integer, coalesce(-sum(lines.amount_cents) filter (where lines.kind <> 'payment'), 0)::integer,
      coalesce(sum(lines.fee_cents), 0)::integer,
      (coalesce(sum(entries.amount_cents), 0) + (select coalesce(sum(ledger_cents), 0) from app.settlement_problems where settlement_id = p_settlement and why = 'notInStatement'))::integer,
      (select count(*)::integer from app.settlement_problems where settlement_id = p_settlement),
      (select count(*)::integer from app.settlement_problems where settlement_id = p_settlement and explanation is null)
    from app.settlement_lines lines left join app.ledger_entries entries on entries.id = lines.entry_id where lines.settlement_id = p_settlement and app.holds('finance');
  end;

create view app.managed_settlements with (security_barrier) as
  select known.id, known.version, known.reference, known.from_day::text as from_day, known.to_day::text as to_day, known.currency,
    case when known.accepted_at is not null then 'accepted' when sums.problems = 0 and known.payout_cents = sums.ledger_cents - sums.fee_cents then 'matched' else 'differs' end as state,
    sums.lines, sums.paid_cents, sums.refunded_cents, sums.fee_cents, known.payout_cents, sums.ledger_cents,
    -- What reached the bank, against what should have.
    known.payout_cents - (sums.ledger_cents - sums.fee_cents) as difference_cents,
    known.received_at, case when known.accepted_at is not null then coalesce(app.staff_name(known.accepted_by), '–') end as accepted_by, known.accepted_at is null and sums.unexplained = 0 as can_accept
  from app.settlements known cross join lateral app.settlement_sums(known.id) sums where (select app.holds('finance'));

create view app.managed_settlement_problems with (security_barrier) as
  select problems.id, problems.settlement_id, problems.position, problems.why, problems.payment, problems.order_id, orders.number as order_number, problems.statement_cents, problems.ledger_cents, problems.explanation
  from app.settlement_problems problems left join app.orders on orders.id = problems.order_id where (select app.holds('finance'));

create function app.explain_problem(p_settlement uuid, p_problem uuid, p_text text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_accepted timestamptz;
begin
  perform app.require_finance();
  select accepted_at into v_accepted from app.settlements where id = p_settlement for share;
  if not found or not exists (select from app.settlement_problems where id = p_problem and settlement_id = p_settlement) then raise exception 'no such problem' using errcode = 'DS404'; end if;
  if exists (select from app.settlement_problems where id = p_problem and explanation = p_text) then return; end if;
  if v_accepted is not null then raise exception 'it is accepted' using errcode = 'DS403'; end if;
  update app.settlement_problems set explanation = p_text, explained_by = app.current_person(), explained_at = clock_timestamp() where id = p_problem;
end $$;

create function app.accept_settlement(p_settlement uuid, p_version integer, p_note text, p_proved boolean, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_known app.settlements;
  v_shown app.managed_settlements;
begin
  perform app.require_finance();
  select * into v_known from app.settlements where id = p_settlement for update;
  if not found then raise exception 'no such settlement' using errcode = 'DS404'; end if;
  if v_known.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  if not p_proved then raise exception 'needs proof' using errcode = 'DS401'; end if;
  select * into v_shown from app.managed_settlements where id = p_settlement;
  if not v_shown.can_accept then raise exception 'not explained, or done' using errcode = 'DS403'; end if;
  -- No line explains such a difference, so the note has to.
  if p_note is null and v_shown.difference_cents <> 0 then perform app.refuse_fields(jsonb_build_array(app.field('note', 'REQUIRED'))); end if;
  update app.settlements set version = version + 1, accepted_by = app.current_person(), accepted_at = clock_timestamp(), note = p_note where id = p_settlement;
  insert into app.audit_events (action, actor_id, record_id, record_key, request_id) values ('finance.settlementAccepted', app.current_person(), p_settlement, v_known.reference, p_request);
end $$;

-- ---- Every cent of the ledger, by course ----

-- Each line of the ledger in this time, shared out over the courses that it is about. All parts of a line together are
-- the line. What belongs to no course is `other_cents`. The fee is known once a statement with it is accepted.
create function app.money_parts(p_from timestamptz, p_to timestamptz) returns table (
  entry_id uuid, recorded_at timestamptz, kind text, order_id uuid, payment_id uuid, sold_at timestamptz, method text, course_id uuid,
  sales_cents integer, discount_cents integer, refunded_cents integer, disputed_cents integer, other_cents integer, fee_cents integer, is_settled boolean
)
  language sql stable security definer set search_path = ''
  begin atomic
    with entries as (
      select ledger.id, ledger.recorded_at, ledger.kind, ledger.order_id, ledger.payment_id, ledger.refund_id, ledger.amount_cents, payments.method, payments.buys_order, payments.paid_at, settled.fee_cents
      from app.ledger_entries ledger join app.payments on payments.id = ledger.payment_id
      left join (select lines.entry_id, lines.fee_cents from app.settlement_lines lines join app.settlements on settlements.id = lines.settlement_id where settlements.accepted_at is not null) settled on settled.entry_id = ledger.id
      where ledger.recorded_at >= p_from and ledger.recorded_at < p_to and ledger.currency = 'HKD'
    ), amounts as (
      select entries.id, lines.id as line_id, lines.position, lines.price_cents as sales, lines.discount_cents as discount, 0 as refunded, 0 as disputed
        from entries join app.order_lines lines on lines.order_id = entries.order_id where entries.kind = 'payment' and entries.buys_order
      union all select entries.id, lines.id, lines.position, 0, 0, parts.amount_cents, 0
        from entries join app.refund_lines parts on parts.refund_id = entries.refund_id join app.order_lines lines on lines.id = parts.line_id where parts.amount_cents is not null
      union all select entries.id, lines.id, lines.position, 0, 0, 0, parts.amount_cents
        from entries join app.dispute_lines parts on parts.entry_id = entries.id join app.order_lines lines on lines.id = parts.line_id
    ), weights as (
      -- Courses that had no price count alike.
      select shares.line_id, shares.course_id, courses.position, case when sum(shares.weight) over (partition by shares.line_id) = 0 then 1 else shares.weight end as weight
      from app.course_shares shares join app.order_courses courses using (line_id, course_id) where shares.line_id in (select line_id from amounts)
    ), placed as (
      select amounts.*, weights.course_id, weights.position as course_position, weights.weight,
        sum(weights.weight) over (partition by amounts.id, amounts.line_id order by weights.position) as until, sum(weights.weight) over (partition by amounts.id, amounts.line_id) as whole
      from amounts join weights using (line_id)
    ), shared as (
      select id, position, course_position, course_id, app.share_of(sales, until - weight, until, whole) as sales, app.share_of(discount, until - weight, until, whole) as discount,
        app.share_of(refunded, until - weight, until, whole) as refunded, app.share_of(disputed, until - weight, until, whole) as disputed
      from placed
    ), summed as (
      -- For the fee, by what each part paid.
      select shared.*, sales - discount + refunded + disputed as size, sum(sales - discount + refunded + disputed) over (partition by id order by position, course_position) as until,
        sum(sales - discount + refunded + disputed) over (partition by id) as whole
      from shared
    )
    select entries.id, entries.recorded_at, entries.kind, entries.order_id, entries.payment_id, entries.paid_at, entries.method, summed.course_id,
      coalesce(summed.sales, 0), coalesce(summed.discount, 0), coalesce(summed.refunded, 0), coalesce(summed.disputed, 0), case when summed.id is null then entries.amount_cents else 0 end,
      case when summed.whole > 0 then app.share_of(entries.fee_cents, summed.until - summed.size, summed.until, summed.whole) else entries.fee_cents end, entries.fee_cents is not null
    from entries left join summed on summed.id = entries.id;
  end;

create function app.finance_report(p_from date, p_to date) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    with parts as materialized (
      select *, app.day_in_hong_kong(recorded_at) as day from app.money_parts(app.start_of_day(p_from), app.start_of_day(p_to + 1))
    ), sums as (
      select grouping(day, course_id, method) as level, day, course_id, method, jsonb_build_object(
          'orders', count(distinct order_id) filter (where sales_cents > 0),
          'salesCents', coalesce(sum(sales_cents), 0), 'discountCents', coalesce(sum(discount_cents), 0), 'refundedCents', coalesce(sum(refunded_cents), 0),
          'disputedCents', coalesce(sum(disputed_cents), 0), 'otherCents', coalesce(sum(other_cents), 0), 'feesCents', sum(fee_cents),
          'netCents', coalesce(sum(sales_cents - discount_cents - refunded_cents - disputed_cents + other_cents - coalesce(fee_cents, 0)), 0)
        ) as money, sum(sales_cents) as sales
      from parts group by grouping sets ((), (day), (course_id), (method))
    ), nothing as (
      select jsonb_build_object('orders', 0, 'salesCents', 0, 'discountCents', 0, 'refundedCents', 0, 'disputedCents', 0, 'otherCents', 0, 'feesCents', null, 'netCents', 0) as money
    )
    select jsonb_build_object(
      'total', (select money from sums where level = 7),
      'unsettledCents', (select coalesce(sum(ledger.amount_cents), 0) from app.ledger_entries ledger where ledger.currency = 'HKD' and not exists (
        select from app.settlement_lines lines join app.settlements on settlements.id = lines.settlement_id where lines.entry_id = ledger.id and settlements.accepted_at is not null)),
      'days', (select jsonb_agg(jsonb_build_object('day', days.day::date::text) || coalesce(sums.money, nothing.money) order by days.day)
        from generate_series(p_from::timestamp, p_to::timestamp, '1 day') days (day) cross join nothing left join sums on sums.level = 3 and sums.day = days.day::date),
      'courses', (select coalesce(jsonb_agg(jsonb_build_object('courseId', best.course_id, 'title', app.course_title(best.course_id)) || best.money order by best.sales desc, best.course_id), '[]')
        from (select * from sums where level = 5 and course_id is not null order by sales desc, course_id limit 300) best),
      'methods', (select coalesce(jsonb_agg(jsonb_build_object('method', method) || money order by method), '[]') from sums where level = 6 and method is not null)
    ) where app.holds('finance');
  end;

-- ---- What tutors earn ----

create table app.compensation_rules (
  id uuid primary key default gen_random_uuid(),
  tutor_id uuid not null references identity.users,
  course_id uuid references app.courses,
  -- Hundredths of a percent.
  share integer not null check (share between 0 and 10000),
  fees_first boolean not null,
  starts_on date not null,
  reason text not null check (reason <> ''),
  added_by uuid references identity.users on delete set null,
  created_at timestamptz(3) not null default clock_timestamp(),
  unique nulls not distinct (tutor_id, course_id, starts_on)
);
alter table app.compensation_rules enable row level security;
create trigger fixed after update or delete on app.compensation_rules for each row execute function app.keep_unchanged('added_by');

-- A month that Finance approved. It never changes again, and what is paid back later is in a later month.
create table app.approved_earnings (
  id uuid primary key,
  tutor_id uuid not null references identity.users,
  month text not null check (month ~ '^\d{4}-\d{2}$'),
  version integer not null check (version > 1),
  figures jsonb not null,
  approved_by uuid references identity.users on delete set null,
  approved_at timestamptz(3) not null default clock_timestamp(),
  paid_on date,
  unique (tutor_id, month)
);
alter table app.approved_earnings enable row level security;
create trigger fixed after update or delete on app.approved_earnings for each row execute function app.keep_unchanged('version', 'paid_on', 'approved_by');

-- The same for one tutor and month every time, because nothing is saved before it is approved.
create function app.earning_id(p_tutor uuid, p_month text) returns uuid
  language sql immutable
  return overlay(overlay(md5(p_tutor || ' ' || p_month) placing '8' from 13) placing '8' from 17)::uuid;

create function app.month_start(p_month text) returns timestamptz
  language sql stable
  return app.start_of_day((p_month || '-01')::date);

-- Each part of the money that a rule gives a share of. The tutor who had the course on the day of the sale earns from it
-- by the rule of that day, and bears its later refund by the same rule.
create function app.earning_parts(p_tutor uuid, p_month text) returns table (
  tutor_id uuid, month text, course_id uuid, share integer, fees_first boolean, entry_id uuid, order_id uuid, sales_cents integer, refunds_cents integer, fee_cents integer, is_settled boolean
)
  language sql stable security definer set search_path = ''
  begin atomic
    select owners.owner_id, to_char(parts.recorded_at at time zone 'Asia/Hong_Kong', 'YYYY-MM'), parts.course_id, rules.share, rules.fees_first, parts.entry_id, parts.order_id,
      parts.sales_cents - parts.discount_cents, parts.refunded_cents + parts.disputed_cents, parts.fee_cents, parts.is_settled
    from app.money_parts(
      case when p_month is null then (select app.start_of_day(min(starts_on)) from app.compensation_rules) else app.month_start(p_month) end,
      case when p_month is null then 'infinity' else app.month_start(to_char((p_month || '-01')::date + interval '1 month', 'YYYY-MM')) end
    ) parts
    cross join lateral (select owner_id from app.course_owners where course_id = parts.course_id and since <= parts.sold_at order by since desc limit 1) owners
    cross join lateral (
      select share, fees_first from app.compensation_rules known where known.tutor_id = owners.owner_id and (known.course_id is null or known.course_id = parts.course_id)
        and known.starts_on <= app.day_in_hong_kong(parts.sold_at) order by known.course_id is null, known.starts_on desc limit 1
    ) rules
    where parts.course_id is not null and (p_tutor is null or owners.owner_id = p_tutor);
  end;

-- What an approval would fix now. The version grows with everything that can change a month that is over.
create function app.working_earnings(p_tutor uuid, p_month text) returns table (id uuid, tutor_id uuid, month text, version integer, figures jsonb, fees_known boolean)
  language sql stable security definer set search_path = ''
  begin atomic
    with lines as (
      select tutor_id, month, course_id, share, fees_first, count(distinct order_id) filter (where sales_cents > 0) as sold, count(distinct entry_id) filter (where refunds_cents > 0) as refunded,
        sum(sales_cents) as sales, sum(refunds_cents) as refunds, coalesce(sum(fee_cents), 0) as fees, bool_and(is_settled) as is_settled,
        round((sum(sales_cents) - sum(refunds_cents) - case when fees_first then coalesce(sum(fee_cents), 0) else 0 end) * share / 10000.0) as earned
      from app.earning_parts(p_tutor, p_month) group by tutor_id, month, course_id, share, fees_first
    )
    select app.earning_id(tutor_id, month), tutor_id, month,
      1 + (select count(*)::integer from app.compensation_rules known where known.tutor_id = lines.tutor_id) + (select count(*)::integer from app.settlements where accepted_at is not null),
      jsonb_build_object('salesCents', sum(sales), 'refundsCents', sum(refunds), 'feesCents', sum(fees), 'earnedCents', sum(earned),
        'lines', jsonb_agg(jsonb_build_object('courseId', course_id, 'sold', sold, 'refunded', refunded, 'salesCents', sales, 'refundsCents', refunds, 'shareBasisPoints', share, 'earnedCents', earned)
          order by sales desc, course_id, share)),
      bool_and(is_settled or not fees_first)
    from lines group by tutor_id, month;
  end;

-- For Finance, or a tutor's own.
create function app.show_earnings(p_tutor uuid, p_month text) returns table (id uuid, version integer, tutor_id uuid, tutor_name text, month text, state text, figures jsonb, fees_known boolean, approved_at timestamptz, paid_on text, actions text[])
  language sql stable security definer set search_path = ''
  begin atomic
    select known.id, known.version, known.tutor_id, coalesce(app.staff_name(known.tutor_id), '–'), known.month, known.state,
      known.figures || jsonb_build_object('lines', (select jsonb_agg(line - 'courseId' || jsonb_build_object('course', jsonb_build_object('id', line -> 'courseId', 'title', app.course_title((line ->> 'courseId')::uuid))) order by place)
        from jsonb_array_elements(known.figures -> 'lines') with ordinality listed (line, place))),
      known.fees_known, known.approved_at, known.paid_on::text,
      case when not app.holds('finance') then '{}'::text[] when known.state = 'approved' then array['markPaid']
        when known.state = 'working' and known.fees_known and app.month_start(known.month) < app.month_start(to_char(app.today_in_hong_kong(), 'YYYY-MM')) then array['approve'] else '{}'::text[] end
    from (
      select id, version, tutor_id, month, case when paid_on is null then 'approved' else 'paid' end as state, figures, approved_at, paid_on, true as fees_known from app.approved_earnings
      union all
      select id, version, tutor_id, month, 'working', figures, null, null, fees_known from app.working_earnings(p_tutor, p_month) working
        where not exists (select from app.approved_earnings approved where approved.id = working.id)
    ) known
    where (p_tutor is null or known.tutor_id = p_tutor) and (p_month is null or known.month = p_month) and (app.holds('finance') or (app.holds('tutor') and p_tutor = app.current_person()));
  end;

create view app.managed_rules with (security_barrier) as
  select rules.id, rules.tutor_id, coalesce(app.staff_name(rules.tutor_id), '–') as tutor_name, rules.course_id, app.course_title(rules.course_id) as course_title, rules.share as share_basis_points,
    rules.fees_first as fees_taken_off_first, rules.starts_on::text as starts_on, coalesce(app.staff_name(rules.added_by), '–') as added_by_name, rules.created_at
  from app.compensation_rules rules where (select app.holds('finance'));

create function app.has_rules() returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select exists (select from app.compensation_rules where app.holds('finance') or tutor_id = app.current_person());
  end;

create function app.add_rule(p_rule jsonb, p_proved boolean, p_request text) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
  v_tutor uuid := (p_rule ->> 'tutorId')::uuid;
  v_course uuid := (p_rule ->> 'courseId')::uuid;
  v_starts date := (p_rule ->> 'startsOn')::date;
  v_wrong jsonb;
begin
  perform app.require_finance();
  if not p_proved then raise exception 'needs proof' using errcode = 'DS401'; end if;
  -- The approval of a month waits, or this does.
  perform pg_advisory_xact_lock(hashtextextended('earnings:' || v_tutor, 0));
  select jsonb_agg(app.field(path, 'INVALID_FORMAT')) into v_wrong from (
    select 'tutorId' where not exists (select from app.workspace_access where person_id = v_tutor and workspace = 'tutor') and not exists (select from app.course_owners where owner_id = v_tutor)
    union all select 'courseId' where v_course is not null and not exists (select from app.course_owners where course_id = v_course and owner_id = v_tutor)
    -- A rule is never changed, and no month that was approved gets another.
    union all select 'startsOn' where exists (select from app.compensation_rules where tutor_id = v_tutor and course_id is not distinct from v_course and starts_on >= v_starts)
      or exists (select from app.approved_earnings where tutor_id = v_tutor and month >= to_char(v_starts, 'YYYY-MM'))
  ) wrong (path);
  if v_wrong is not null then perform app.refuse_fields(v_wrong); end if;
  insert into app.compensation_rules (tutor_id, course_id, share, fees_first, starts_on, reason, added_by)
    values (v_tutor, v_course, (p_rule ->> 'shareBasisPoints')::integer, (p_rule ->> 'feesTakenOffFirst')::boolean, v_starts, p_rule ->> 'reason', app.current_person()) returning id into v_id;
  insert into app.audit_events (action, actor_id, subject_id, record_id, reason, request_id) values ('finance.ruleAdded', app.current_person(), v_tutor, v_id, p_rule ->> 'reason', p_request);
  return v_id;
end $$;

create function app.act_on_earning(p_id uuid, p_action text, p_version integer, p_paid_on date, p_proved boolean, p_request text) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_tutor uuid;
  v_known record;
begin
  perform app.require_finance();
  if not p_proved then raise exception 'needs proof' using errcode = 'DS401'; end if;
  select tutor_id into v_tutor from app.show_earnings(null, null) where id = p_id;
  if not found then raise exception 'no such month' using errcode = 'DS404'; end if;
  perform pg_advisory_xact_lock(hashtextextended('earnings:' || v_tutor, 0));
  select * into v_known from app.show_earnings(v_tutor, null) where id = p_id;
  if v_known.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  if v_tutor = app.current_person() or not p_action = any (v_known.actions) then raise exception 'not now' using errcode = 'DS403'; end if;
  if p_action = 'approve' then
    insert into app.approved_earnings (id, tutor_id, month, version, figures, approved_by)
      select id, tutor_id, month, version + 1, figures, app.current_person() from app.working_earnings(v_tutor, v_known.month) where id = p_id;
  else
    if p_paid_on > app.today_in_hong_kong() then perform app.refuse_fields(jsonb_build_array(app.field('paidOn', 'INVALID_FORMAT'))); end if;
    update app.approved_earnings set version = version + 1, paid_on = p_paid_on where id = p_id;
  end if;
  insert into app.audit_events (action, actor_id, subject_id, record_id, record_key, request_id)
    values (case p_action when 'approve' then 'finance.earningApproved' else 'finance.earningPaid' end, app.current_person(), v_tutor, p_id, v_known.month, p_request);
  return p_id;
end $$;

-- ---- Files for Finance ----

create function app.export_money(p_from date, p_to date) returns table (
  entry_id uuid, recorded_at timestamptz, kind text, order_id uuid, order_number text, payment text, method text, course_id uuid, title jsonb,
  sales_cents integer, discount_cents integer, refunded_cents integer, disputed_cents integer, other_cents integer, fee_cents integer, net_cents integer
)
  language sql stable security definer set search_path = ''
  begin atomic
    select parts.entry_id, parts.recorded_at, parts.kind, parts.order_id, orders.number, payments.reference, parts.method, parts.course_id, app.course_title(parts.course_id),
      parts.sales_cents, parts.discount_cents, parts.refunded_cents, parts.disputed_cents, parts.other_cents, parts.fee_cents,
      parts.sales_cents - parts.discount_cents - parts.refunded_cents - parts.disputed_cents + parts.other_cents - coalesce(parts.fee_cents, 0)
    from app.money_parts(app.start_of_day(p_from), app.start_of_day(p_to + 1)) parts join app.orders on orders.id = parts.order_id join app.payments on payments.id = parts.payment_id
    where app.holds('finance');
  end;

create view app.managed_settlement_lines with (security_barrier) as
  select settlements.reference as statement, settlements.received_at, settlements.accepted_at, lines.settlement_id, lines.position, lines.payment, orders.number as order_number, lines.kind, lines.amount_cents, lines.fee_cents,
    lines.paid_on::text as paid_on, entries.amount_cents as ledger_cents
  from app.settlement_lines lines join app.settlements on settlements.id = lines.settlement_id left join app.payments on payments.id = lines.payment_id left join app.orders on orders.id = payments.order_id
  left join app.ledger_entries entries on entries.id = lines.entry_id where (select app.holds('finance'));

grant select on app.managed_disputes, app.managed_settlements, app.managed_settlement_problems, app.managed_settlement_lines, app.managed_rules to dse_request;
grant execute on function app.dispute_facts, app.add_dispute_note, app.prepare_evidence, app.evidence_sent, app.settlement_sums, app.add_settlement, app.explain_problem, app.accept_settlement, app.finance_report,
  app.show_earnings, app.has_rules, app.add_rule, app.act_on_earning, app.export_money to dse_request;
