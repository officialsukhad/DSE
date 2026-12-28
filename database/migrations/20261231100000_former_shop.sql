-- Orders of the former Shopify shop, S14. A batch is read and checked first, and that changes nothing but the batch. Then a
-- Super admin imports exactly what was checked, compares both sides, and opens it: each person is asked, and only whoever
-- accepts gets the course. The money stays in the shop's books. Nothing here is an order, a payment, a receipt or a line of
-- our ledger, so no report, settlement or tutor's earnings can count it.

-- ---- New reasons, files and messages ----

-- `gift` and `group` come with S17.
alter table app.course_access
  drop constraint course_access_source_check, drop constraint course_access_ended_by_check, drop constraint course_access_origin_check,
  add constraint course_access_source_check check (source in ('order', 'staff', 'transfer', 'former', 'gift', 'group')),
  add constraint course_access_ended_by_check check (ended_by in ('refund', 'dispute', 'staff', 'transfer', 'former', 'group')),
  add constraint course_access_origin_check check (
    case source when 'order' then line_id is not null and from_id is null when 'transfer' then from_id is not null else line_id is null and from_id is null end
  );

alter table app.file_uses drop constraint file_uses_kind_check, add constraint file_uses_kind_check
  check (kind in ('document', 'question', 'task', 'import', 'attempt', 'work', 'doubt', 'media', 'statement', 'shopifyOrders'));
alter table app.files drop constraint files_purpose_check, add constraint files_purpose_check
  check (purpose in ('document', 'questionPicture', 'taskFile', 'questionImport', 'studentWork', 'doubtPicture', 'sitePicture', 'settlementStatement', 'shopifyOrders'));

create or replace function app.start_file(p_purpose text, p_name text, p_type text, p_bytes integer, p_staff_help boolean) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not (case
    when p_purpose in ('studentWork', 'doubtPicture') then app.holds('student')
    when p_purpose = 'sitePicture' then app.holds('content') or app.holds('admin')
    when p_purpose = 'settlementStatement' then app.holds('finance')
    when p_purpose = 'shopifyOrders' then app.holds('admin')
    else app.holds('tutor') end)
  then raise exception 'not allowed' using errcode = 'DS403'; end if;
  if p_purpose = 'doubtPicture' and not p_staff_help then raise exception 'off' using errcode = 'DS503'; end if;
  insert into app.files (sender_id, purpose, name, type, bytes) values (app.current_person(), p_purpose, p_name, p_type, p_bytes)
    returning id into v_id;
  return v_id;
end $$;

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
    else kind in ('orderPaid', 'orderUnderReview', 'orderExpired', 'refundPaid', 'refundRefused') and order_id is not null and num_nonnulls(ticket_id, course_id, document_id, attempt_id, detail) = 0
  end
);

-- An email to an address that may have no account. The address is removed as soon as it was sent.
create table app.letters (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('courseWaiting', 'siteAlert')),
  -- What makes it needless when it is gone or answered, such as an invitation.
  about text not null check (about in ('former', 'invitation', 'group', 'alert')),
  record_id uuid not null,
  email text,
  language text not null check (language in ('en', 'zh-HK', 'both')),
  -- What the email says besides its kind. Never a name, a course or anything about a person.
  detail jsonb not null default '{}',
  created_at timestamptz(3) not null default clock_timestamp()
);
create index on app.letters (email) where email is not null;
create index on app.letters (record_id);
alter table app.letters enable row level security;

alter table app.outbox add column letter_id uuid references app.letters,
  drop constraint outbox_kind_check,
  add constraint outbox_kind_check check (
    case
      when kind in ('orderPaid', 'paymentReview') then payment_id is not null and num_nonnulls(refund_id, notification_id, message_id, letter_id) = 0
      when kind in ('refundPaid', 'refundRefused') then payment_id is not null and refund_id is not null and num_nonnulls(notification_id, message_id, letter_id) = 0
      when kind in ('ticketReply', 'enrolmentOpen', 'announcement', 'policyChange', 'dataRequestAnswered', 'communityReply', 'planToday', 'planWeek', 'giftAnswered')
        then notification_id is not null and num_nonnulls(payment_id, refund_id, message_id, letter_id) = 0
      when kind = 'parentCall' then message_id is not null and num_nonnulls(payment_id, refund_id, notification_id, letter_id) = 0
      when kind in ('courseWaiting', 'siteAlert') then letter_id is not null and num_nonnulls(payment_id, refund_id, notification_id, message_id) = 0
      else false
    end
  );
create index on app.outbox (letter_id) where letter_id is not null;

create function app.forget_address() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  update app.letters set email = null where id = new.letter_id;
  return null;
end $$;
create trigger forget_address after update of done_at on app.outbox for each row when (new.done_at is not null and new.letter_id is not null) execute function app.forget_address();

-- For functions only.
create function app.write_letter(p_kind text, p_about text, p_record uuid, p_email text, p_detail jsonb) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into app.letters (kind, about, record_id, email, language, detail)
    values (p_kind, p_about, p_record, p_email, coalesce((select language from identity.users where email = p_email and email_verified), 'both'), p_detail) returning id into v_id;
  insert into app.outbox (kind, letter_id) values (p_kind, v_id);
end $$;

-- ---- The shop and its products ----

create table app.former_shops (
  store text primary key check (store ~ '^[a-z0-9][a-z0-9-]{0,59}\.myshopify\.com$'),
  version integer not null default 1 check (version > 0),
  -- Orders paid after this wait.
  cutoff_at timestamptz(3),
  -- What our key could do when it was last tried.
  connection text check (connection in ('limited', 'ready', 'failing')),
  tried_at timestamptz(3)
);
alter table app.former_shops enable row level security;

create table app.former_products (
  id uuid primary key default gen_random_uuid(),
  store text not null references app.former_shops,
  -- The SKU and the name together, because a shop can use one SKU again for something else.
  key text not null check (char_length(key) <= 600),
  version integer not null default 1 check (version > 0),
  product_id text check (product_id ~ '^[0-9]{1,30}$'),
  variant_id text check (variant_id ~ '^[0-9]{1,30}$'),
  sku text,
  title text not null check (title <> ''),
  variant text,
  state text not null default 'waiting' check (state in ('waiting', 'matched', 'ignored')),
  course_id uuid references app.courses,
  access_start text check (access_start in ('orderPaid', 'opened')),
  access_days integer check (access_days between 1 and 3650),
  decided_by uuid references identity.users on delete set null,
  created_at timestamptz(3) not null default clock_timestamp(),
  unique (store, key),
  check (num_nonnulls(course_id, access_start, access_days) = case state when 'matched' then 3 else 0 end)
);
create index on app.former_products (created_at desc, id desc);
create index on app.former_products (course_id) where course_id is not null;
alter table app.former_products enable row level security;

-- ---- Batches ----

create table app.former_batches (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1 check (version > 0),
  reference text not null unique default app.new_number('M'),
  store text not null references app.former_shops,
  source text not null check (source in ('file', 'connection')),
  file_id uuid references app.files,
  file_name text,
  -- Of the file's bytes, so that the same file under another name is the same batch.
  content_hash text check (content_hash ~ '^[0-9a-f]{64}$'),
  from_day date,
  to_day date,
  state text not null default 'checking' check (state in ('checking', 'checked', 'outdated', 'unreadable', 'importing', 'paused', 'imported', 'opened', 'reversing', 'reversed')),
  -- Why it could not be read, for our own log.
  problem text check (problem ~ '^[A-Za-z]{1,40}$'),
  -- Where the next page of the shop begins. A server that reads it has it alone until `tried_at` is old.
  cursor text,
  tried_at timestamptz(3),
  read_at timestamptz(3),
  rows integer not null default 0 check (rows >= 0),
  -- Of the orders, the products, every decision and the cutoff.
  hash text check (hash ~ '^[0-9a-f]{64}$'),
  created_by uuid references identity.users on delete set null,
  created_at timestamptz(3) not null default clock_timestamp(),
  changed_at timestamptz(3) not null default clock_timestamp(),
  imported_by uuid references identity.users on delete set null,
  imported_at timestamptz(3),
  opened_at timestamptz(3),
  note text,
  reversed_by uuid references identity.users on delete set null,
  reversed_at timestamptz(3),
  -- When the addresses of its buyers were removed.
  cleaned_at timestamptz(3),
  check (source = 'file' or file_id is null),
  check ((source = 'connection') = (from_day is not null and to_day is not null)),
  check (state in ('checking', 'unreadable') or hash is not null)
);
create index on app.former_batches (created_at desc, id desc);
create index on app.former_batches (file_id) where file_id is not null;
create index on app.former_batches (store) where state in ('checking', 'importing', 'reversing');
-- Two windows that add the same file get the same batch.
create unique index former_batches_same_content on app.former_batches (store, content_hash) where content_hash is not null and state not in ('opened', 'reversed');
alter table app.former_batches enable row level security;

-- An order as it was read. The first part never changes, so it stands for the shop when both sides are compared.
create table app.former_orders (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references app.former_batches,
  position integer not null check (position > 0),
  rows integer[] not null default '{}',
  store text not null,
  source_id text check (source_id ~ '^[0-9]{1,30}$'),
  number text not null check (char_length(number) between 1 and 50),
  paid_at timestamptz(3),
  payment text not null check (payment in ('paid', 'partlyRefunded', 'refunded', 'pending', 'cancelled', 'unknown')),
  currency text check (currency ~ '^[A-Z]{3}$'),
  paid_cents bigint check (paid_cents >= 0),
  refunded_cents bigint check (refunded_cents >= 0),
  -- `[{"productId", "title", "quantity"}]`
  lines jsonb not null,
  has_note boolean not null,
  is_test boolean not null,
  -- Something in it could not be read. It can only be put right in the shop.
  is_invalid boolean not null,
  amounts_differ boolean not null,
  -- Of what matters here, so that a later batch knows whether the order changed.
  hash text not null check (hash ~ '^[0-9a-f]{64}$'),

  buyer_email text,

  version integer not null default 1 check (version > 0),
  decision jsonb check (decision ->> 'kind' in ('buyer', 'learner', 'invite', 'recordOnly', 'sameAs', 'takeOver', 'leaveOut')),
  reason text,
  decided_by uuid references identity.users on delete set null,

  outcome text check (outcome in ('ready', 'needsDecision', 'duplicate', 'leftOut', 'rejected', 'imported', 'failed', 'reversed', 'kept')),
  exceptions text[] not null default '{}',
  -- What it will give: `[{"courseId", "days", "endsAt", "places"}]`. Without an end, the days count from the acceptance.
  gives jsonb not null default '[]',
  -- What the record of this order was, when this batch took over a change.
  before jsonb,
  unique (batch_id, position)
);
create index on app.former_orders (batch_id, outcome, position);
create index on app.former_orders (batch_id, number);
create index on app.former_orders (buyer_email) where buyer_email is not null;
alter table app.former_orders enable row level security;
create trigger fixed after update on app.former_orders for each row execute function app.keep_unchanged(
  'buyer_email', 'version', 'decision', 'reason', 'decided_by', 'outcome', 'exceptions', 'gives', 'before');

-- An order of the former shop as it is known here. It is a record of its own, and never one of our orders.
create table app.former_records (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1 check (version > 0),
  store text not null,
  number text not null,
  source_id text,
  batch_id uuid not null references app.former_batches,
  order_id uuid not null unique references app.former_orders,
  currency text,
  paid_cents bigint,
  refunded_cents bigint,
  hash text not null,
  -- Who is asked: the owner of this verified address, or the student that staff chose.
  email text,
  learner_id uuid references identity.users on delete set null,
  acceptance text not null default 'notAsked' check (acceptance in ('notAsked', 'waiting', 'accepted', 'declined', 'expired')),
  asked_at timestamptz(3),
  answer_by timestamptz(3),
  reminded_at timestamptz(3),
  answered_at timestamptz(3),
  created_at timestamptz(3) not null default clock_timestamp(),
  -- Its batch was taken back.
  removed_at timestamptz(3),
  check (acceptance <> 'waiting' or num_nulls(asked_at, answer_by) = 0),
  check (acceptance <> 'accepted' or answered_at is not null)
);
-- Whatever goes wrong elsewhere, an order of the shop is here once.
create unique index former_records_number on app.former_records (store, number) where removed_at is null;
create unique index former_records_source on app.former_records (store, source_id) where removed_at is null and source_id is not null;
create index on app.former_records (batch_id);
create index on app.former_records (email) where email is not null;
create index on app.former_records (learner_id) where learner_id is not null;
alter table app.former_records enable row level security;

create table app.former_courses (
  record_id uuid not null references app.former_records,
  course_id uuid not null references app.courses,
  days integer not null check (days > 0),
  -- Null: the days count from the acceptance.
  ends_at timestamptz(3),
  access_id uuid unique references app.course_access,
  primary key (record_id, course_id)
);
create index on app.former_courses (course_id);
alter table app.former_courses enable row level security;

-- What a person wrote about a difference. It counts only while both sides are what they were.
create table app.former_explanations (
  problem_id uuid not null,
  batch_id uuid not null references app.former_batches,
  source text,
  here text,
  text text not null,
  written_by uuid references identity.users on delete set null,
  at timestamptz(3) not null default clock_timestamp(),
  primary key (batch_id, problem_id)
);
alter table app.former_explanations enable row level security;

-- ---- Reading ----

create function app.know_former_shop(p_store text) returns void
  language sql security definer set search_path = ''
  begin atomic
    insert into app.former_shops (store) values (p_store) on conflict do nothing;
  end;

create function app.set_former_cutoff(p_store text, p_version integer, p_at timestamptz, p_reason text, p_proved boolean, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_known app.former_shops;
begin
  perform app.require_super_admin();
  if not p_proved then raise exception 'needs proof' using errcode = 'DS401'; end if;
  perform app.know_former_shop(p_store);
  select * into v_known from app.former_shops where store = p_store for update;
  if v_known.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  if exists (select from app.former_batches where store = p_store and state in ('importing', 'paused')) then raise exception 'a batch is being imported' using errcode = 'DS403'; end if;
  update app.former_shops set version = version + 1, cutoff_at = p_at where store = p_store;
  update app.former_batches set state = 'outdated', version = version + 1, changed_at = clock_timestamp() where store = p_store and state = 'checked';
  insert into app.audit_events (action, actor_id, record_key, reason, request_id, changes) values ('commerce.formerCutoffSet', app.current_person(), p_store, p_reason, p_request,
    jsonb_build_array(jsonb_build_object('field', 'cutoffAt', 'before', app.iso(v_known.cutoff_at), 'after', app.iso(p_at))));
end $$;

-- The batch that has this content already, or a new one.
create function app.add_former_batch(p_store text, p_file uuid, p_content text, p_from date, p_to date, p_is_limited boolean, p_request text) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform app.require_super_admin();
  perform app.know_former_shop(p_store);
  -- For one request at a time, so that two windows cannot both find nothing.
  perform from app.former_shops where store = p_store for update;
  select id into v_id from app.former_batches where store = p_store and content_hash = p_content and state not in ('opened', 'reversed');
  if found then return v_id; end if;
  -- A key that sees only the last 60 days would leave out older orders and say nothing.
  if p_file is null and p_is_limited and (p_from < app.today_in_hong_kong() - 59 or not exists (select from app.former_batches where store = p_store and imported_at is not null and state <> 'reversed')) then
    raise exception 'needs a full batch first' using errcode = 'DS403';
  end if;
  insert into app.former_batches (store, source, file_id, file_name, content_hash, from_day, to_day, created_by)
    values (p_store, case when p_file is null then 'connection' else 'file' end, p_file, (select name from app.files where id = p_file and sender_id = app.current_person()), p_content, p_from, p_to, app.current_person())
    returning id into v_id;
  if p_file is not null and app.use_files('shopifyOrders', v_id, 0, jsonb_build_array(jsonb_build_object('id', p_file, 'purpose', 'shopifyOrders'))) <> '{}' then
    perform app.refuse_fields(jsonb_build_array(app.field('fileId', 'INVALID_FORMAT')));
  end if;
  insert into app.audit_events (action, actor_id, record_id, record_key, request_id) values ('commerce.formerBatchAdded', app.current_person(), v_id, p_store, p_request);
  return v_id;
end $$;

-- The next batch to read, for one server alone. The storage and the shop are asked outside of this transaction.
create function app.take_former_reading(p_lease interval) returns jsonb
  language sql security definer set search_path = ''
  begin atomic
    update app.former_batches batches set tried_at = clock_timestamp() where id = (
      select id from app.former_batches where state = 'checking' and read_at is null and (tried_at is null or tried_at < clock_timestamp() - p_lease) order by created_at limit 1 for update skip locked
    ) returning jsonb_build_object('id', id, 'store', store, 'source', source, 'place', (select place from app.files where files.id = batches.file_id), 'cursor', cursor,
      'from', app.iso(app.start_of_day(from_day)), 'to', app.iso(app.start_of_day(to_day + 1)));
  end;

-- Orders with the same place as one that is there already are left out, so that reading a file again from its start adds nothing.
create function app.keep_former_orders(p_batch uuid, p_orders jsonb) returns void
  language plpgsql security definer set search_path = '' set jit = off
as $$
declare
  v_store text;
begin
  select store into v_store from app.former_batches where id = p_batch and state = 'checking' and read_at is null for update;
  if not found then return; end if;
  insert into app.former_products as known (store, key, product_id, variant_id, sku, title, variant)
    select distinct on (line.value ->> 'key') v_store, line.value ->> 'key', line.value ->> 'productId', line.value ->> 'variantId', line.value ->> 'sku', line.value ->> 'title', line.value ->> 'variant'
    from jsonb_array_elements(p_orders) given cross join lateral jsonb_array_elements(given.value -> 'lines') line order by line.value ->> 'key'
    -- A file knows no identifiers, and the connection may bring them later.
    on conflict (store, key) do update set product_id = excluded.product_id, variant_id = excluded.variant_id, variant = excluded.variant where known.variant_id is null and excluded.variant_id is not null;
  insert into app.former_orders (batch_id, position, rows, store, source_id, number, paid_at, payment, currency, paid_cents, refunded_cents, lines, has_note, is_test, is_invalid, amounts_differ, hash, buyer_email)
    select p_batch, read.position, coalesce(array(select value::integer from jsonb_array_elements_text(read.rows)), '{}'), v_store, read."sourceId", read.number, read."paidAt", read.payment, read.currency, read."paidCents", read."refundedCents",
      told.lines, read."hasNote", read."isTest", read."isInvalid", read."amountsDiffer",
      encode(sha256(convert_to(jsonb_build_array(read.payment, read.currency, read."paidCents", read."refundedCents", (select jsonb_agg(jsonb_build_array(value -> 'productId', value -> 'quantity') order by value ->> 'productId', value ->> 'quantity') from jsonb_array_elements(told.lines)))::text, 'UTF8')), 'hex'),
      read.email
    from jsonb_to_recordset(p_orders) read (position integer, rows jsonb, "sourceId" text, number text, "paidAt" timestamptz(3), payment text, currency text, "paidCents" bigint, "refundedCents" bigint, lines jsonb,
      "hasNote" boolean, "isTest" boolean, "isInvalid" boolean, "amountsDiffer" boolean, email text)
    cross join lateral (
      select coalesce(jsonb_agg(jsonb_build_object('productId', products.id, 'title', line.value ->> 'title', 'quantity', line.value -> 'quantity') order by line.place), '[]') as lines
      from jsonb_array_elements(read.lines) with ordinality line (value, place) join app.former_products products on products.store = v_store and products.key = line.value ->> 'key'
    ) told
    on conflict (batch_id, position) do nothing;
end $$;

-- One page of the shop, and where the next begins. Only the page that was asked for, so that one that comes twice adds nothing.
create function app.keep_former_page(p_batch uuid, p_cursor text, p_orders jsonb, p_next text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_last integer;
begin
  perform from app.former_batches where id = p_batch and state = 'checking' and read_at is null and cursor is not distinct from p_cursor for update;
  if not found then return; end if;
  v_last := (select coalesce(max(position), 0) from app.former_orders where batch_id = p_batch);
  perform app.keep_former_orders(p_batch, (select coalesce(jsonb_agg(value || jsonb_build_object('position', v_last + place)), '[]') from jsonb_array_elements(p_orders) with ordinality orders (value, place)));
  update app.former_batches set cursor = p_next, tried_at = null, read_at = case when p_next is null then clock_timestamp() end where id = p_batch;
end $$;

-- The shop asked to be left alone for a while.
create function app.postpone_former_reading(p_batch uuid, p_wait interval, p_lease interval) returns void
  language sql security definer set search_path = ''
  begin atomic
    update app.former_batches set tried_at = clock_timestamp() + p_wait - p_lease where id = p_batch and state = 'checking' and read_at is null;
  end;

create function app.end_former_reading(p_batch uuid, p_rows integer, p_problem text) returns void
  language sql security definer set search_path = ''
  begin atomic
    update app.former_batches set rows = p_rows, read_at = clock_timestamp(), changed_at = clock_timestamp(), problem = p_problem, version = version + case when p_problem is null then 0 else 1 end,
        state = case when p_problem is null then state else 'unreadable' end
      where id = p_batch and state = 'checking' and read_at is null;
  end;

-- What our key could do, as it was last tried.
create function app.keep_former_connection(p_store text, p_state text) returns void
  language sql security definer set search_path = ''
  begin atomic
    insert into app.former_shops as known (store, connection, tried_at) values (p_store, p_state, clock_timestamp())
      on conflict (store) do update set connection = excluded.connection, tried_at = excluded.tried_at;
  end;
create function app.save_former_connection(p_store text, p_state text) returns void
  language plpgsql security definer set search_path = ''
as $$
begin
  perform app.require_super_admin();
  perform app.keep_former_connection(p_store, p_state);
end $$;

-- ---- Working out each order ----

-- A bundle gives what is in it.
create function app.former_parts(p_course uuid) returns uuid[]
  language sql stable security definer set search_path = ''
  begin atomic
    select case when versions.type = 'bundle' then versions.bundled_ids else array[p_course] end
      from app.course_versions versions where versions.course_id = p_course and versions.number = app.seen_version(p_course);
  end;

create function app.judge_former_orders(p_batch uuid) returns table (id uuid, outcome text, exceptions text[], gives jsonb)
  language sql stable security definer set search_path = '' set jit = off
  begin atomic
    with shop as (
      select shops.cutoff_at from app.former_batches batches join app.former_shops shops on shops.store = batches.store where batches.id = p_batch
    ), lines as (
      select orders.id, products.state, products.course_id, products.access_start, products.access_days, line.quantity,
        case products.access_start when 'orderPaid' then orders.paid_at + products.access_days * interval '24 hours' end as ends_at
      from app.former_orders orders cross join lateral jsonb_to_recordset(orders.lines) line ("productId" uuid, quantity integer)
      join app.former_products products on products.id = line."productId" where orders.batch_id = p_batch
    ), parts as (
      -- Asked once for each course, not once for each order.
      select courses.course_id, part.id as part_id from (select distinct course_id from lines where course_id is not null) courses cross join lateral unnest(app.former_parts(courses.course_id)) part (id)
    ), courses as (
      -- Two products of one order can be the same course. The longer one counts.
      select distinct on (lines.id, parts.part_id) lines.id, parts.part_id as course_id, lines.access_start, lines.access_days, lines.ends_at, sum(lines.quantity) over (partition by lines.id, parts.part_id) as places
      from lines join parts on parts.course_id = lines.course_id order by lines.id, parts.part_id, lines.ends_at desc nulls first, lines.access_days desc
    ), given as (
      select courses.id, max(courses.places) as places, bool_or(courses.access_start = 'orderPaid') as needs_day,
        coalesce(jsonb_agg(jsonb_build_object('courseId', courses.course_id, 'days', courses.access_days, 'endsAt', app.iso(courses.ends_at), 'places', courses.places) order by courses.course_id)
          filter (where courses.access_start = 'opened' or courses.ends_at > clock_timestamp()), '[]') as gives
      from courses group by courses.id
    ), facts as (
      select orders.*, known.hash as known_hash, given.gives as could_give, coalesce(given.places, 0) as places, coalesce(given.needs_day, false) as needs_day, accounts.id as account_id,
        exists (select from lines where lines.id = orders.id and lines.state = 'waiting') as has_waiting,
        exists (select from jsonb_to_recordset(orders.lines) line (quantity integer) where line.quantity > 1) as has_many,
        -- The same order at two places of one file.
        row_number() over (partition by orders.number order by orders.position) > 1 or (orders.source_id is not null and row_number() over (partition by orders.source_id order by orders.position) > 1) as is_again,
        not orders.is_invalid and not orders.is_test and orders.payment not in ('pending', 'cancelled') as counts,
        -- Two orders of one buyer that are the same in everything but their number, within a day.
        orders.paid_at - lag(orders.paid_at) over (partition by orders.buyer_email, orders.lines, orders.currency, orders.paid_cents order by orders.paid_at, orders.position) <= interval '1 day' as is_like_another
      from app.former_orders orders left join given on given.id = orders.id
      left join lateral (
        select records.hash from app.former_records records where records.store = orders.store and records.removed_at is null and (records.number = orders.number or records.source_id = orders.source_id) order by records.number = orders.number desc limit 1
      ) known on true
      left join identity.users accounts on accounts.email = orders.buyer_email and accounts.email_verified
      where orders.batch_id = p_batch
    ), repeated as (
      -- The later of two orders for one course by one address, in this batch or in an earlier one.
      select numbered.id from (
        select courses.id, row_number() over (partition by courses.course_id, facts.buyer_email order by facts.paid_at, facts.position) as place
        from courses join facts on facts.id = courses.id where facts.counts and facts.buyer_email is not null and facts.payment <> 'refunded' and not facts.is_again and facts.known_hash is null
      ) numbered where numbered.place > 1
      union
      select courses.id from courses join facts on facts.id = courses.id
        join app.former_courses had on had.course_id = courses.course_id join app.former_records records on records.id = had.record_id and records.removed_at is null
        join app.former_orders earlier on earlier.id = records.order_id and earlier.buyer_email = facts.buyer_email
      where facts.known_hash is null
    ), judged as (
      select facts.*, coalesce(facts.is_like_another, false) and facts.counts and facts.buyer_email is not null as is_twin,
        coalesce(facts.could_give, '[]') as can_give, facts.decision ->> 'kind' as chosen,
        facts.has_note or facts.has_many or facts.id in (select repeated.id from repeated) as for_someone_else,
        facts.decision ->> 'kind' = 'learner' and (not exists (select from app.workspace_access where person_id = (facts.decision ->> 'learnerId')::uuid and workspace = 'student') or app.is_blocked((facts.decision ->> 'learnerId')::uuid)) as is_gone
      from facts
    )
    select judged.id, result.outcome, array_remove(array[
        case when is_invalid then 'invalidRow' end,
        case when not is_invalid and known_hash <> hash then 'changedSince' end,
        case when is_twin and known_hash is null and not is_again then 'possibleDuplicate' end,
        case when has_waiting and result.is_open then 'productNotMatched' end,
        case when payment = 'unknown' then 'paymentUnknown' end,
        case when buyer_email is null and result.is_open and can_give <> '[]' then 'noEmail' end,
        case when for_someone_else and result.is_open and can_give <> '[]' then 'buyerNotLearner' end,
        case when amounts_differ then 'amountsDiffer' end,
        case when payment = 'partlyRefunded' then 'partlyRefunded' end,
        case when result.is_open and could_give = '[]' and not (needs_day and paid_at is null) then 'accessOver' end,
        case when account_id is not null and result.is_open and exists (select from jsonb_array_elements(can_give) give where app.owns_course(account_id, (give.value ->> 'courseId')::uuid)) then 'alreadyHasCourse' end,
        case when currency <> 'HKD' then 'otherCurrency' end,
        case when counts and paid_at > shop.cutoff_at and known_hash is null then 'afterCutoff' end
      ], null),
      case when result.outcome = 'ready' and payment <> 'refunded' and chosen is distinct from 'recordOnly' and chosen is distinct from 'takeOver' then can_give else '[]' end
    from judged left join shop on true cross join lateral (
      -- `is_open`: it can still give something, so what a person has to know about that is worth telling.
      select steps.outcome, steps.place > 7 as is_open from (values
        (1, is_invalid, 'rejected'),
        (2, is_again or known_hash = hash, 'duplicate'),
        (3, known_hash <> hash, case chosen when 'takeOver' then 'ready' when 'leaveOut' then 'leftOut' else 'needsDecision' end),
        (4, not counts or paid_at > shop.cutoff_at or chosen = 'leaveOut', 'leftOut'),
        (5, chosen = 'sameAs', 'duplicate'),
        (6, chosen = 'recordOnly', 'ready'),
        (7, payment = 'refunded' and not is_twin, 'ready'),
        (8, has_waiting or is_gone or chosen = 'buyer' and buyer_email is null or needs_day and paid_at is null, 'needsDecision'),
        (9, chosen in ('buyer', 'learner', 'invite'), 'ready'),
        (10, payment = 'unknown' or is_twin or can_give <> '[]' and (buyer_email is null or for_someone_else), 'needsDecision'),
        (11, true, 'ready')
      ) steps (place, fits, outcome) where steps.fits order by steps.place limit 1
    ) result;
  end;

-- What an import has to name. For functions only.
create function app.hash_former_batch(p_batch uuid) returns text
  language sql stable security definer set search_path = ''
  begin atomic
    select encode(sha256(convert_to(concat_ws('#', app.iso(shops.cutoff_at),
      (select string_agg(concat_ws('|', position, number, source_id, orders.hash, outcome, gives, decision), ',' order by position) from app.former_orders orders where batch_id = p_batch),
      (select string_agg(concat_ws('|', products.id, state, course_id, access_start, access_days), ',' order by products.id) from app.former_products products
        where products.id in (select (line.value ->> 'productId')::uuid from app.former_orders orders cross join lateral jsonb_array_elements(orders.lines) line where orders.batch_id = p_batch))), 'UTF8')), 'hex')
    from app.former_batches batches join app.former_shops shops on shops.store = batches.store where batches.id = p_batch;
  end;

-- For the job. True when there was one to check.
create function app.check_former_batch() returns boolean
  language plpgsql security definer set search_path = '' set jit = off
as $$
declare
  v_id uuid;
begin
  select id into v_id from app.former_batches where state = 'checking' and read_at is not null order by read_at limit 1 for update skip locked;
  if not found then return false; end if;
  update app.former_orders orders set outcome = judged.outcome, exceptions = judged.exceptions, gives = judged.gives from app.judge_former_orders(v_id) judged
    where judged.id = orders.id and (orders.outcome, orders.exceptions, orders.gives) is distinct from (judged.outcome, judged.exceptions, judged.gives);
  update app.former_batches set state = 'checked', version = version + 1, changed_at = clock_timestamp(), hash = app.hash_former_batch(v_id) where id = v_id;
  return true;
end $$;

-- ---- What a Super admin decides ----

create function app.lock_former_batch(p_batch uuid, p_version integer, p_states text[]) returns app.former_batches
  language plpgsql security definer set search_path = ''
as $$
declare
  v_batch app.former_batches;
begin
  perform app.require_super_admin();
  select * into v_batch from app.former_batches where id = p_batch for update;
  if not found then raise exception 'no such batch' using errcode = 'DS404'; end if;
  if v_batch.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  if not v_batch.state = any (p_states) then raise exception 'not now' using errcode = 'DS403'; end if;
  return v_batch;
end $$;

create function app.is_former_product_used(p_product uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select exists (select from app.former_records records join app.former_orders orders on orders.id = records.order_id
      where records.removed_at is null and orders.lines @> jsonb_build_array(jsonb_build_object('productId', p_product)));
  end;
create index on app.former_orders using gin (lines jsonb_path_ops);

create function app.match_former_product(p_product uuid, p_version integer, p_state text, p_course uuid, p_start text, p_days integer, p_reason text, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_known app.former_products;
begin
  perform app.require_super_admin();
  -- No import of this shop begins in between.
  perform from app.former_batches where store = (select store from app.former_products where id = p_product) and state in ('checking', 'checked', 'outdated') order by id for update;
  select * into v_known from app.former_products where id = p_product for update;
  if not found then raise exception 'no such product' using errcode = 'DS404'; end if;
  if v_known.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  if app.is_former_product_used(p_product) or exists (select from app.former_batches where store = v_known.store and state in ('importing', 'paused')) then raise exception 'orders with it are here' using errcode = 'DS403'; end if;
  if p_state = 'matched' then
    if not exists (select from app.courses where id = p_course) or app.seen_version(p_course) is null then perform app.refuse_fields(jsonb_build_array(app.field('courseId', 'INVALID_FORMAT'))); end if;
    if app.has_batches(p_course) then raise exception 'it has batches' using errcode = 'DS403'; end if;
  end if;
  update app.former_products set version = version + 1, state = p_state, course_id = p_course, access_start = p_start, access_days = p_days, decided_by = app.current_person() where id = p_product;
  update app.former_batches batches set state = 'outdated', version = version + 1, changed_at = clock_timestamp()
    where store = v_known.store and state = 'checked' and exists (select from app.former_orders orders where orders.batch_id = batches.id and orders.lines @> jsonb_build_array(jsonb_build_object('productId', p_product)));
  insert into app.audit_events (action, actor_id, record_id, record_key, reason, request_id, changes) values ('commerce.formerProductMatched', app.current_person(), p_product, left(v_known.title, 200), p_reason, p_request,
    jsonb_build_array(jsonb_build_object('field', 'courseId', 'before', v_known.course_id, 'after', p_course), jsonb_build_object('field', 'accessStart', 'before', v_known.access_start, 'after', p_start),
      jsonb_build_object('field', 'accessDays', 'before', v_known.access_days, 'after', p_days)));
end $$;

-- Which decisions fit an order now.
create function app.former_choices(p_order app.former_orders, p_batch_state text) returns text[]
  language sql stable security definer set search_path = ''
  begin atomic
    select case
      when p_batch_state = 'opened' then case when exists (
        select from app.former_records where order_id = p_order.id and removed_at is null and (acceptance in ('declined', 'expired') or acceptance = 'waiting' and answer_by <= clock_timestamp())
          and exists (select from app.former_courses courses where courses.record_id = former_records.id and (courses.ends_at is null or courses.ends_at > clock_timestamp()))
      ) then array['learner', 'invite', 'recordOnly'] else '{}' end
      when p_batch_state not in ('checked', 'outdated') or p_order.outcome = 'rejected' then '{}'
      when 'changedSince' = any (p_order.exceptions) then array['takeOver', 'leaveOut']
      -- It is here already, or was never paid. Nothing has to be decided.
      when p_order.outcome in ('duplicate', 'leftOut') and p_order.decision is null then '{}'
      when p_order.payment = 'refunded' then array['recordOnly'] || case when 'possibleDuplicate' = any (p_order.exceptions) then array['sameAs'] else '{}' end || array['leaveOut']
      else case when p_order.paid_at is null then '{}' when p_order.buyer_email is null then array['learner', 'invite'] else array['buyer', 'learner', 'invite'] end
        || array['recordOnly'] || case when 'possibleDuplicate' = any (p_order.exceptions) or p_order.decision ->> 'kind' = 'sameAs' then array['sameAs'] else '{}' end || array['leaveOut']
    end;
  end;

-- Asks one person, or one address. For functions only.
create function app.ask_former_buyer(p_record uuid, p_days integer, p_sends boolean) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_record app.former_records;
  v_person uuid;
begin
  update app.former_records set acceptance = 'waiting', version = version + 1, asked_at = clock_timestamp(), answered_at = null, reminded_at = null,
      -- Nobody can accept what is over.
      answer_by = least(clock_timestamp() + p_days * interval '24 hours', (select max(coalesce(ends_at, 'infinity')) from app.former_courses where record_id = p_record))
    where id = p_record and exists (select from app.former_courses where record_id = p_record and (ends_at is null or ends_at > clock_timestamp())) returning * into v_record;
  if not found then return; end if;
  v_person := coalesce(v_record.learner_id, (select id from identity.users where email = v_record.email and email_verified));
  -- One message is enough for all that waits for one person.
  if v_person is not null and not exists (select from app.notifications where person_id = v_person and kind = 'courseWaiting' and read_at is null and detail ->> 'from' = 'former') then
    insert into app.notifications (person_id, kind, detail, cause_id) values (v_person, 'courseWaiting', jsonb_build_object('from', 'former'), gen_random_uuid());
  end if;
  v_record.email := coalesce(v_record.email, (select email from identity.users where id = v_person));
  if p_sends and v_record.email is not null and not exists (select from app.letters where email = v_record.email and about = 'former') then
    perform app.write_letter('courseWaiting', 'former', v_record.id, v_record.email, jsonb_build_object('from', 'former', 'isReminder', false));
  end if;
end $$;

create function app.decide_former_order(p_order uuid, p_version integer, p_decision jsonb, p_reason text, p_days integer, p_sends boolean, p_proved boolean, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_batch app.former_batches;
  v_order app.former_orders;
  v_kind text := p_decision ->> 'kind';
  v_record uuid;
begin
  perform app.require_super_admin();
  select * into v_batch from app.former_batches where id = (select batch_id from app.former_orders where id = p_order) for update;
  if not found then raise exception 'no such order' using errcode = 'DS404'; end if;
  if not p_proved then raise exception 'needs proof' using errcode = 'DS401'; end if;
  select * into v_order from app.former_orders where id = p_order for update;
  if v_order.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  if app.former_choices(v_order, v_batch.state) = '{}' then raise exception 'nothing to decide' using errcode = 'DS403'; end if;
  if not v_kind = any (app.former_choices(v_order, v_batch.state)) then perform app.refuse_fields(jsonb_build_array(app.field('decision.kind', 'INVALID_FORMAT'))); end if;
  if v_kind = 'learner' and (not app.sees_learner((p_decision ->> 'learnerId')::uuid) or app.is_blocked((p_decision ->> 'learnerId')::uuid)) then
    perform app.refuse_fields(jsonb_build_array(app.field('decision.learnerId', 'INVALID_FORMAT')));
  end if;
  if v_kind = 'sameAs' and (p_decision ->> 'sourceNumber' = v_order.number or not exists (
    select from app.former_orders where batch_id = v_order.batch_id and number = p_decision ->> 'sourceNumber' union all select from app.former_records where store = v_order.store and number = p_decision ->> 'sourceNumber' and removed_at is null
  )) then perform app.refuse_fields(jsonb_build_array(app.field('decision.sourceNumber', 'INVALID_FORMAT'))); end if;

  update app.former_orders set version = version + 1, decision = p_decision, reason = p_reason, decided_by = app.current_person() where id = p_order;
  if v_batch.state = 'opened' then
    -- Whoever said no, or nothing, is not asked again. Someone else is, at once.
    update app.former_records set version = version + 1, email = p_decision ->> 'email', learner_id = (p_decision ->> 'learnerId')::uuid, acceptance = 'notAsked', asked_at = null, answer_by = null, answered_at = null
      where order_id = p_order returning id into v_record;
    if v_kind <> 'recordOnly' then perform app.ask_former_buyer(v_record, p_days, p_sends); end if;
    update app.former_batches set cleaned_at = null, changed_at = clock_timestamp() where id = v_batch.id;
  else
    update app.former_batches set state = 'outdated', version = version + 1, changed_at = clock_timestamp() where id = v_batch.id and state = 'checked';
  end if;
  insert into app.audit_events (action, actor_id, subject_id, record_id, record_key, reason, request_id)
    values ('commerce.formerOrderDecided', app.current_person(), (p_decision ->> 'learnerId')::uuid, p_order, v_kind, p_reason, p_request);
end $$;

-- ---- Both sides next to each other ----

-- The same words always give the same identifier.
create function app.steady_id(p_text text) returns uuid
  language sql immutable set search_path = ''
  return overlay(overlay(md5(p_text) placing '8' from 13) placing '8' from 17)::uuid;

-- Every order of the batch that counts in the shop, with what is here. One that is here through an earlier batch is that
-- batch's to compare, and one that waits for a later batch is not compared yet.
create function app.compare_former_orders(p_batch uuid) returns table (number text, currency text, source_paid bigint, source_refunded bigint, record_id uuid, here_currency text, here_paid bigint, here_refunded bigint, source_places bigint, here_places bigint, source_days bigint, here_days bigint, source_ends text, here_ends text, decision text)
  language sql stable security definer set search_path = ''
  begin atomic
    select orders.number, orders.currency, coalesce(orders.paid_cents, 0), coalesce(orders.refunded_cents, 0), records.id, records.currency, records.paid_cents, records.refunded_cents,
      coalesce(gives.places, 0), coalesce(has.places, 0), coalesce(gives.days, 0), coalesce(has.days, 0), gives.ends, has.ends, orders.reason
    from app.former_orders orders
    left join app.former_records records on records.store = orders.store and records.number = orders.number and records.removed_at is null
    -- The shop sold every place of a line. One person gets one of them.
    left join lateral (select sum((give.value ->> 'places')::bigint) as places, sum((give.value ->> 'places')::bigint * (give.value ->> 'days')::bigint) as days,
        string_agg(concat_ws(' ', give.value ->> 'courseId', coalesce(app.day_in_hong_kong((give.value ->> 'endsAt')::timestamptz)::text, (give.value ->> 'days') || ' d')), ', ' order by give.value ->> 'courseId') as ends
      from jsonb_array_elements(orders.gives) give) gives on true
    left join lateral (select count(*) as places, sum(courses.days) as days,
        string_agg(concat_ws(' ', courses.course_id, coalesce(app.day_in_hong_kong(courses.ends_at)::text, courses.days || ' d')), ', ' order by courses.course_id::text) as ends
      from app.former_courses courses where courses.record_id = records.id and records.order_id = orders.id) has on true
    where orders.batch_id = p_batch and orders.outcome in ('needsDecision', 'imported', 'failed', 'rejected', 'reversed', 'kept') or orders.batch_id = p_batch and orders.outcome = 'leftOut' and orders.decision ->> 'kind' = 'leaveOut';
  end;

create function app.former_problems(p_batch uuid) returns table (id uuid, why text, number text, source text, here text, explanation text)
  language sql stable security definer set search_path = ''
  begin atomic
    select found.id, found.why, found.number, found.source, found.here,
      -- Whoever left an order out has said why already.
      coalesce(told.text, case when found.why = 'missingHere' then found.decision end)
    from (
      select app.steady_id(concat_ws('|', p_batch, problem.why, compared.number)) as id, problem.why, compared.number, problem.source, problem.here, compared.decision
      from app.compare_former_orders(p_batch) compared cross join lateral (values
        ('missingHere', compared.record_id is null, concat_ws(' ', compared.currency, to_char(compared.source_paid / 100.0, 'FM999999999990.00')), null),
        ('paidDiffers', (compared.here_paid, compared.here_currency) is distinct from (compared.source_paid, compared.currency), concat_ws(' ', compared.currency, to_char(compared.source_paid / 100.0, 'FM999999999990.00')), concat_ws(' ', compared.here_currency, to_char(compared.here_paid / 100.0, 'FM999999999990.00'))),
        ('refundDiffers', compared.here_refunded is distinct from compared.source_refunded, concat_ws(' ', compared.currency, to_char(compared.source_refunded / 100.0, 'FM999999999990.00')), concat_ws(' ', compared.here_currency, to_char(compared.here_refunded / 100.0, 'FM999999999990.00'))),
        ('accessDiffers', compared.source_places <> compared.here_places or compared.source_days <> compared.here_days or compared.source_ends is distinct from compared.here_ends,
          -- One course needs only its last day. Several places need their number.
          case when compared.source_places <> compared.here_places then compared.source_places || ' × ' else '' end || coalesce(regexp_replace(compared.source_ends, '[0-9a-f-]{36} ', '', 'g'), '–'),
          case when compared.source_places <> compared.here_places then compared.here_places || ' × ' else '' end || coalesce(regexp_replace(compared.here_ends, '[0-9a-f-]{36} ', '', 'g'), '–'))
      ) problem (why, applies, source, here) where problem.applies and (compared.record_id is not null or problem.why = 'missingHere')
      union all
      -- Something is here that the source does not have, or did not pay for.
      select app.steady_id(concat_ws('|', p_batch, 'missingInSource', records.number)), 'missingInSource', records.number, null, records.currency || ' ' || to_char(records.paid_cents / 100.0, 'FM999999999990.00'), null
      from app.former_records records where records.batch_id = p_batch and records.removed_at is null
        -- Looked up once for the whole batch, however little the database knows yet about how large it is.
        and records.number not in (select orders.number from app.former_orders orders where orders.batch_id = p_batch and orders.outcome in ('imported', 'kept'))
    ) found left join app.former_explanations told on told.batch_id = p_batch and told.problem_id = found.id and (told.source, told.here) is not distinct from (found.source, found.here);
  end;

create function app.compare_former_batch(p_batch uuid) returns jsonb
  language sql stable security definer set search_path = '' set jit = off
  begin atomic
    with compared as materialized (select * from app.compare_former_orders(p_batch)), problems as materialized (select * from app.former_problems(p_batch)),
    sides as (
      select currency, count(*) as orders, sum(source_paid) as paid, sum(source_refunded) as refunded, 0 as here_orders, 0::numeric as here_paid, 0::numeric as here_refunded from compared where currency is not null group by currency
      union all
      select here_currency, 0, 0, 0, count(*), sum(here_paid), sum(here_refunded) from compared where record_id is not null and here_currency is not null group by here_currency
    ), sums as (
      select sides.currency, thing.place, thing.what, thing.source, thing.here from (select currency, sum(orders) as orders, sum(paid) as paid, sum(refunded) as refunded, sum(here_orders) as here_orders, sum(here_paid) as here_paid, sum(here_refunded) as here_refunded from sides group by currency) sides
      cross join lateral (values (1, 'orders', orders, here_orders), (2, 'paid', paid, here_paid), (3, 'refunded', refunded, here_refunded)) thing (place, what, source, here)
      union all
      select null, thing.place, thing.what, thing.source, thing.here from (select coalesce(sum(source_places), 0) as source_places, coalesce(sum(here_places), 0) as here_places, coalesce(sum(source_days), 0) as source_days, coalesce(sum(here_days), 0) as here_days from compared) found
      cross join lateral (values (4, 'access', source_places, here_places), (5, 'accessDays', source_days, here_days)) thing (place, what, source, here)
    )
    select jsonb_build_object('at', app.iso(clock_timestamp()),
      'isBalanced', not exists (select from problems) and not exists (select from sums where source <> here),
      'sums', (select coalesce(jsonb_agg(jsonb_build_object('what', what, 'currency', currency, 'source', source, 'here', here, 'difference', here - source) order by currency nulls last, place), '[]') from sums),
      'problems', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'why', why, 'sourceNumber', number, 'source', source, 'here', here, 'explanation', explanation) order by explanation is not null, number, why), '[]')
        from (select * from problems order by explanation is not null, number, why limit 500) shown))
    where app.holds('admin') and exists (select from app.former_batches where id = p_batch);
  end;

create function app.explain_former_problem(p_batch uuid, p_problem uuid, p_text text, p_request text) returns jsonb
  language plpgsql security definer set search_path = ''
as $$
declare
  v_found record;
begin
  perform app.require_super_admin();
  if not exists (select from app.former_batches where id = p_batch) then raise exception 'no such batch' using errcode = 'DS404'; end if;
  select * into v_found from app.former_problems(p_batch) where id = p_problem;
  if not found then raise exception 'no such problem' using errcode = 'DS404'; end if;
  insert into app.former_explanations as known (problem_id, batch_id, source, here, text, written_by) values (p_problem, p_batch, v_found.source, v_found.here, p_text, app.current_person())
    on conflict (batch_id, problem_id) do update set source = excluded.source, here = excluded.here, text = excluded.text, written_by = excluded.written_by, at = excluded.at;
  insert into app.audit_events (action, actor_id, record_id, record_key, reason, request_id) values ('commerce.formerDifferenceExplained', app.current_person(), p_batch, v_found.number, p_text, p_request);
  return jsonb_build_object('id', p_problem, 'why', v_found.why, 'sourceNumber', v_found.number, 'source', v_found.source, 'here', v_found.here, 'explanation', p_text);
end $$;

-- ---- Taking a batch back: what stays ----

-- Null: it goes. An access that staff touched, or a course that the person also bought here, stays as it is.
create function app.why_former_stays(p_record uuid) returns text
  language sql stable security definer set search_path = ''
  begin atomic
    select reasons.why from app.former_courses courses join app.course_access access on access.id = courses.access_id
    cross join lateral (values
      (1, 'movedHere', access.ended_by = 'transfer'),
      (2, 'extendedHere', access.withdrawn_at is null and access.version > 1),
      (3, 'alsoBoughtHere', access.withdrawn_at is null and access.ends_at > clock_timestamp() and exists (select from app.course_access other where other.person_id = access.person_id and other.course_id = access.course_id and other.line_id is not null and other.withdrawn_at is null and other.ends_at > clock_timestamp()))
    ) reasons (place, why, fits)
    where courses.record_id = p_record and reasons.fits order by reasons.place limit 1;
  end;

create function app.preview_former_reversal(p_batch uuid) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    with records as materialized (select records.id, records.number, records.acceptance, records.answer_by, app.why_former_stays(records.id) as why from app.former_records records where records.batch_id = p_batch and records.removed_at is null)
    select jsonb_build_object('orders', (select count(*) from records where why is null) + (select count(*) from app.former_orders where batch_id = p_batch and outcome = 'imported' and before is not null),
      'access', (select count(*) from records join app.former_courses courses on courses.record_id = records.id join app.course_access access on access.id = courses.access_id where records.why is null and access.withdrawn_at is null and access.ends_at > clock_timestamp()),
      'invitations', (select count(*) from records where why is null and acceptance = 'waiting' and answer_by > clock_timestamp()),
      'kept', (select coalesce(jsonb_agg(jsonb_build_object('sourceNumber', number, 'why', why) order by number), '[]') from (select * from records where why is not null order by number limit 500) kept))
    where app.holds('admin') and exists (select from app.former_batches where id = p_batch);
  end;

-- ---- Actions on a batch ----

-- False: something has changed since it was checked, and the batch says so from now on. The request is then refused, but this
-- must be kept, so it is a transaction of its own.
create function app.is_former_batch_current(p_batch uuid, p_version integer, p_hash text) returns boolean
  language plpgsql security definer set search_path = '' set jit = off
as $$
declare
  v_batch app.former_batches := app.lock_former_batch(p_batch, p_version, array['checked']);
begin
  if v_batch.hash = p_hash and app.hash_former_batch(p_batch) = p_hash and not exists (
    select from app.judge_former_orders(p_batch) judged join app.former_orders orders on orders.id = judged.id where (orders.outcome, orders.gives) is distinct from (judged.outcome, judged.gives)
  ) then return true; end if;
  if v_batch.hash = p_hash then update app.former_batches set state = 'outdated', version = version + 1, changed_at = clock_timestamp() where id = p_batch; end if;
  return false;
end $$;

create function app.act_on_former_batch(p_batch uuid, p_action text, p_version integer, p_hash text, p_reason text, p_days integer, p_sends boolean, p_proved boolean, p_request text) returns void
  language plpgsql security definer set search_path = '' set jit = off
as $$
declare
  v_batch app.former_batches := app.lock_former_batch(p_batch, p_version, case p_action when 'recheck' then array['checked', 'outdated'] when 'import' then array['checked'] when 'pause' then array['importing']
    when 'resume' then array['paused', 'imported'] when 'open' then array['imported'] else array['paused', 'imported', 'opened'] end);
begin
  if p_action in ('import', 'open', 'reverse') and not p_proved then raise exception 'needs proof' using errcode = 'DS401'; end if;
  if p_action in ('import', 'resume', 'reverse') then
    -- One batch of a shop at a time, because each is checked against what the others wrote.
    perform from app.former_shops where store = v_batch.store for update;
    if exists (select from app.former_batches where store = v_batch.store and id <> p_batch and state in ('importing', 'reversing')) then raise exception 'another one is running' using errcode = 'DS403'; end if;
  end if;
  if p_action = 'recheck' then
    update app.former_batches set state = 'checking', version = version + 1, changed_at = clock_timestamp() where id = p_batch;
  elsif p_action = 'import' then
    if v_batch.hash <> p_hash then raise exception 'not what was checked' using errcode = 'DS409'; end if;
    if (select cutoff_at from app.former_shops where store = v_batch.store) is null or not exists (select from app.former_orders where batch_id = p_batch and outcome = 'ready') then
      raise exception 'no cutoff, or nothing to import' using errcode = 'DS403';
    end if;
    update app.former_batches set state = 'importing', version = version + 1, changed_at = clock_timestamp(), imported_by = app.current_person() where id = p_batch;
  elsif p_action = 'pause' then
    update app.former_batches set state = 'paused', version = version + 1, changed_at = clock_timestamp() where id = p_batch;
  elsif p_action = 'resume' then
    if v_batch.state = 'imported' and not exists (select from app.former_orders where batch_id = p_batch and outcome = 'failed') then raise exception 'nothing is left' using errcode = 'DS403'; end if;
    update app.former_orders set outcome = 'ready' where batch_id = p_batch and outcome = 'failed';
    update app.former_batches set state = 'importing', version = version + 1, changed_at = clock_timestamp() where id = p_batch;
  elsif p_action = 'open' then
    if exists (select from app.former_problems(p_batch) where explanation is null) then raise exception 'a difference has no explanation' using errcode = 'DS403'; end if;
    if p_reason is null and not (app.compare_former_batch(p_batch) ->> 'isBalanced')::boolean then perform app.refuse_fields(jsonb_build_array(app.field('note', 'REQUIRED'))); end if;
    update app.former_batches set state = 'opened', version = version + 1, changed_at = clock_timestamp(), opened_at = clock_timestamp(), note = p_reason where id = p_batch;
    perform app.ask_former_buyer(records.id, p_days, p_sends) from app.former_records records where records.batch_id = p_batch and records.removed_at is null and records.acceptance = 'notAsked'
      and exists (select from app.former_courses where record_id = records.id) order by records.number;
  else
    update app.former_batches set state = 'reversing', version = version + 1, changed_at = clock_timestamp(), reversed_by = app.current_person() where id = p_batch;
  end if;
  if p_action <> 'recheck' then
    insert into app.audit_events (action, actor_id, record_id, record_key, reason, request_id)
      values ('commerce.formerBatch' || case p_action when 'import' then 'Imported' when 'pause' then 'Paused' when 'resume' then 'Resumed' when 'open' then 'Opened' else 'Reversed' end, app.current_person(), p_batch, v_batch.reference, p_reason, p_request);
  end if;
end $$;

-- ---- Doing it, order by order ----

-- Ends what a record gave, and closes its invitation. For functions only.
create function app.end_former_record(p_record uuid, p_actor uuid) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_ended record;
begin
  for v_ended in
    update app.course_access access set withdrawn_at = clock_timestamp(), ended_by = 'former', version = version + 1 from app.former_courses courses
      where courses.record_id = p_record and access.id = courses.access_id and access.withdrawn_at is null and access.ends_at > clock_timestamp() returning access.person_id, access.course_id
  loop
    insert into app.notifications (person_id, kind, detail, cause_id) values (v_ended.person_id, 'accessChanged', jsonb_build_object('change', 'ended', 'title', app.course_title(v_ended.course_id)), gen_random_uuid());
    insert into app.audit_events (action, actor_id, subject_id, record_id) values ('account.formerCourseEnded', p_actor, v_ended.person_id, v_ended.course_id);
  end loop;
  update app.former_records set acceptance = 'expired', version = version + 1 where id = p_record and acceptance = 'waiting';
end $$;

create function app.import_former_order(p_order app.former_orders, p_actor uuid) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_record app.former_records;
begin
  if p_order.decision ->> 'kind' = 'takeOver' then
    select * into v_record from app.former_records where store = p_order.store and removed_at is null and (number = p_order.number or source_id = p_order.source_id) order by number = p_order.number desc limit 1 for update;
    if not found then raise exception 'its record is gone'; end if;
    update app.former_orders set before = jsonb_build_object('recordId', v_record.id, 'currency', v_record.currency, 'paidCents', v_record.paid_cents, 'refundedCents', v_record.refunded_cents, 'hash', v_record.hash) where id = p_order.id;
    update app.former_records set currency = p_order.currency, paid_cents = p_order.paid_cents, refunded_cents = p_order.refunded_cents, hash = p_order.hash, version = version + 1 where id = v_record.id;
    if p_order.payment in ('refunded', 'cancelled') then perform app.end_former_record(v_record.id, p_actor); end if;
    return;
  end if;
  insert into app.former_records (store, number, source_id, batch_id, order_id, currency, paid_cents, refunded_cents, hash, learner_id, email)
    values (p_order.store, p_order.number, p_order.source_id, p_order.batch_id, p_order.id, p_order.currency, coalesce(p_order.paid_cents, 0), coalesce(p_order.refunded_cents, 0), p_order.hash,
      case when p_order.gives <> '[]' then (p_order.decision ->> 'learnerId')::uuid end,
      case when p_order.gives <> '[]' then case p_order.decision ->> 'kind' when 'learner' then null when 'invite' then p_order.decision ->> 'email' else p_order.buyer_email end end) returning * into v_record;
  insert into app.former_courses (record_id, course_id, days, ends_at)
    select v_record.id, (give.value ->> 'courseId')::uuid, (give.value ->> 'days')::integer, (give.value ->> 'endsAt')::timestamptz from jsonb_array_elements(p_order.gives) give;
end $$;

-- What became of this order: `reversed` or `kept`.
create function app.reverse_former_order(p_order app.former_orders, p_actor uuid) returns text
  language plpgsql security definer set search_path = ''
as $$
declare
  v_record app.former_records;
begin
  if p_order.before is not null then
    -- What it ended stays ended. The next batch asks about the same change again.
    update app.former_records set currency = p_order.before ->> 'currency', paid_cents = (p_order.before ->> 'paidCents')::bigint, refunded_cents = (p_order.before ->> 'refundedCents')::bigint, hash = p_order.before ->> 'hash', version = version + 1
      where id = (p_order.before ->> 'recordId')::uuid and hash = p_order.hash and removed_at is null;
    return 'reversed';
  end if;
  select * into v_record from app.former_records where order_id = p_order.id and removed_at is null;
  if not found then return 'reversed'; end if;
  -- As accepting, buying and staff's changes do, so that none of them happens in between.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('buying:' || person_id, 0)) from (select distinct access.person_id from app.former_courses courses join app.course_access access on access.id = courses.access_id where courses.record_id = v_record.id order by 1) people;
  perform from app.former_records where id = v_record.id for update;
  if app.why_former_stays(v_record.id) is not null then return 'kept'; end if;
  perform app.end_former_record(v_record.id, p_actor);
  update app.former_records set removed_at = clock_timestamp(), email = null where id = v_record.id;
  return 'reversed';
end $$;

-- The next few orders of a batch. True while there is more. Whole orders stay done when a server stops in between.
create function app.run_former_batch(p_most integer) returns boolean
  language plpgsql security definer set search_path = '' set jit = off
as $$
declare
  v_batch app.former_batches;
  v_order app.former_orders;
  v_count integer := 0;
  v_outcome text;
begin
  select * into v_batch from app.former_batches where state in ('importing', 'reversing') order by changed_at limit 1 for update skip locked;
  if not found then return false; end if;
  for v_order in select * from app.former_orders where batch_id = v_batch.id and outcome = case v_batch.state when 'importing' then 'ready' else 'imported' end order by position limit p_most loop
    v_count := v_count + 1;
    if v_batch.state = 'reversing' then
      v_outcome := app.reverse_former_order(v_order, v_batch.reversed_by);
    else
      begin
        perform app.import_former_order(v_order, v_batch.imported_by);
        v_outcome := 'imported';
      exception when others then
        -- One order that cannot be written never holds up the others.
        v_outcome := 'failed';
      end;
    end if;
    update app.former_orders set outcome = v_outcome where id = v_order.id;
  end loop;
  if v_count = p_most then return true; end if;
  update app.former_batches set version = version + 1, changed_at = clock_timestamp(), state = case state when 'importing' then 'imported' else 'reversed' end,
      imported_at = case state when 'importing' then coalesce(imported_at, clock_timestamp()) else imported_at end, reversed_at = case state when 'reversing' then clock_timestamp() end where id = v_batch.id;
  return true;
end $$;

-- ---- The person a course is for ----

create view app.my_former_purchases with (security_barrier) as
  select records.id, records.version, case when records.acceptance = 'waiting' and records.answer_by <= clock_timestamp() then 'expired' else records.acceptance end as state, records.asked_at, records.answer_by,
    (select jsonb_agg(jsonb_build_object('id', courses.course_id, 'title', app.course_title(courses.course_id),
        'access', case when courses.ends_at is null then jsonb_build_object('kind', 'days', 'days', courses.days) else jsonb_build_object('kind', 'until', 'endsAt', app.iso(courses.ends_at)) end) order by courses.course_id) from app.former_courses courses where courses.record_id = records.id) as courses
  from app.former_records records where records.removed_at is null and records.acceptance <> 'notAsked'
    and (records.learner_id = (select app.current_person()) or records.learner_id is null and records.email = (select email from identity.users where id = (select app.current_person()) and email_verified));

create function app.answer_former_purchase(p_record uuid, p_version integer, p_accepts boolean, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.current_person();
  v_record app.former_records;
  v_course record;
  v_access uuid;
begin
  if not app.holds('student') then raise exception 'needs a student' using errcode = 'DS403'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('buying:' || v_person, 0));
  -- An account that is being deleted has ended this first.
  perform from identity.users where id = v_person for share;
  -- The record waits for another answer first, and its state is looked at afterwards.
  perform from app.former_records where id = p_record for update;
  if not exists (select from app.my_former_purchases where id = p_record) then raise exception 'nothing waits' using errcode = 'DS404'; end if;
  select * into v_record from app.former_records where id = p_record;
  -- The same answer again changes nothing.
  if v_record.acceptance = (case when p_accepts then 'accepted' else 'declined' end) then return; end if;
  if v_record.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  if v_record.acceptance <> 'waiting' or v_record.answer_by <= clock_timestamp() then raise exception 'too late' using errcode = 'DS403'; end if;
  if p_accepts then
    for v_course in select * from app.former_courses where record_id = p_record and (ends_at is null or ends_at > clock_timestamp()) order by course_id loop
      insert into app.course_access (person_id, course_id, source, starts_at, ends_at)
        values (v_person, v_course.course_id, 'former', clock_timestamp(), coalesce(v_course.ends_at, clock_timestamp() + v_course.days * interval '24 hours')) returning id into v_access;
      update app.former_courses set access_id = v_access where record_id = p_record and course_id = v_course.course_id;
    end loop;
  end if;
  -- An address is not needed any more once its owner has an account here.
  update app.former_records set acceptance = case when p_accepts then 'accepted' else 'declined' end, version = version + 1, answered_at = clock_timestamp(), learner_id = v_person, email = null where id = p_record;
  insert into app.audit_events (action, actor_id, subject_id, record_id, request_id) values (case when p_accepts then 'account.formerCourseAccepted' else 'account.formerCourseDeclined' end, v_person, v_person, p_record, p_request);
end $$;

-- A second and last email, a week before the end.
create function app.remind_former_buyers(p_before interval, p_sends boolean) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_address record;
begin
  for v_address in
    with due as (
      update app.former_records set reminded_at = clock_timestamp() where acceptance = 'waiting' and removed_at is null and reminded_at is null and answer_by between clock_timestamp() and clock_timestamp() + p_before
        and asked_at < answer_by - p_before returning id, coalesce(email, (select users.email from identity.users where users.id = learner_id)) as email
    ) select distinct on (email) id, email from due where email is not null order by email, id
  loop
    if p_sends then perform app.write_letter('courseWaiting', 'former', v_address.id, v_address.email, jsonb_build_object('from', 'former', 'isReminder', true)); end if;
  end loop;
end $$;

-- When the addresses of a batch have no use any more: 90 days after nobody can accept anything of it.
create function app.former_addresses_end(p_batch app.former_batches) returns timestamptz
  language sql stable security definer set search_path = ''
  begin atomic
    select case when p_batch.state in ('checking', 'importing', 'reversing', 'paused', 'imported') then null
      else greatest(p_batch.changed_at, (select max(answer_by) from app.former_records where batch_id = p_batch.id and removed_at is null)) + interval '90 days' end;
  end;
-- A batch has its file for 30 days after it was opened or taken back, and for 7 if it could not be read.
create function app.former_file_ends(p_batch app.former_batches) returns timestamptz
  language sql immutable
  return case p_batch.state when 'unreadable' then p_batch.changed_at + interval '7 days' when 'opened' then p_batch.opened_at + interval '30 days' when 'reversed' then p_batch.reversed_at + interval '30 days' end;

create function app.clean_former_batches() returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_batch app.former_batches;
begin
  for v_batch in select * from app.former_batches batches where file_id is not null and app.former_file_ends(batches) <= clock_timestamp() for update skip locked loop
    delete from app.file_uses where owner_id = v_batch.id and kind = 'shopifyOrders';
    -- Its time is over already, so the job that removes files does not wait another week.
    update app.files set unused_since = '-infinity' where id = v_batch.file_id and not exists (select from app.file_uses where file_id = v_batch.file_id);
    update app.former_batches set file_id = null where id = v_batch.id;
  end loop;
  for v_batch in select * from app.former_batches batches where cleaned_at is null and app.former_addresses_end(batches) <= clock_timestamp() for update skip locked loop
    update app.former_orders set buyer_email = null, decision = case when decision ->> 'kind' = 'invite' then null else decision end where batch_id = v_batch.id and (buyer_email is not null or decision ->> 'kind' = 'invite');
    update app.former_records set email = null where batch_id = v_batch.id and email is not null;
    update app.former_batches set cleaned_at = clock_timestamp(), state = case when state = 'checked' then 'outdated' else state end, version = version + 1 where id = v_batch.id;
  end loop;
end $$;

-- ---- Emails ----

-- Whether what a letter is about still waits. S17 adds its own.
create function app.is_letter_wanted(p_letter uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select email is not null and case about
      when 'former' then exists (
        select from app.former_records records left join identity.users on users.id = records.learner_id
        where coalesce(records.email, users.email) = letters.email and records.acceptance = 'waiting' and records.removed_at is null and records.answer_by > clock_timestamp()
      )
      else true end
    from app.letters where id = p_letter;
  end;

create or replace function app.is_email_wanted(p_job app.outbox) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select case
      -- It closed again, or they no longer wait. An email would only disappoint them.
      when p_job.kind = 'enrolmentOpen' then exists (
        select from app.notifications notices
        join app.waitlist_openings openings on openings.opening_id = notices.cause_id and openings.is_open
        join app.saved_courses saved on saved.person_id = notices.person_id and saved.course_id = notices.course_id and saved.list = 'waitlist'
        where notices.id = p_job.notification_id
      )
      when p_job.kind in ('announcement', 'communityReply', 'planToday', 'planWeek') then exists (
        select from app.notifications notices
        where notices.id = p_job.notification_id and app.goes_by_email(notices.kind, notices.detail, notices.person_id)
          -- Whoever has seen it on the site needs no email about an answer.
          and (p_job.kind = 'announcement' or notices.read_at is null)
          -- A plan for a day that is over helps nobody.
          and (p_job.kind <> 'planToday' or (notices.detail ->> 'day')::date = app.today_in_hong_kong())
          and (p_job.kind <> 'planWeek' or (notices.detail ->> 'day')::date > app.today_in_hong_kong() - 14)
          and (p_job.kind <> 'announcement' or exists (select from app.announcements where id = (notices.detail ->> 'announcementId')::uuid and state = 'sent'))
          and not exists (select from app.learner_states where person_id = notices.person_id and blocked_at is not null)
      )
      when p_job.letter_id is not null then app.is_letter_wanted(p_job.letter_id)
      else true end;
  end;

-- As before, with letters. An alert goes first, and an invitation from the former shop last.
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
    when v_job.kind in ('announcement', 'policyChange', 'dataRequestAnswered', 'communityReply', 'planToday', 'planWeek', 'giftAnswered') then (
      select jsonb_build_object('to', users.email, 'language', users.language, 'content', jsonb_build_object('kind', v_job.kind) || case v_job.kind
        when 'announcement' then (select jsonb_build_object('announcementId', id, 'title', title ->> users.language, 'isMarketing', is_marketing) from app.announcements where id = (notices.detail ->> 'announcementId')::uuid)
        when 'communityReply' then jsonb_build_object('threadId', notices.detail ->> 'threadId')
        when 'giftAnswered' then jsonb_build_object('answer', notices.detail ->> 'answer')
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

-- What the former shop still has to do, and when.
create function app.former_moments() returns table (at timestamptz)
  language sql stable security definer set search_path = ''
  begin atomic
    select clock_timestamp() from app.former_batches where state in ('importing', 'reversing') or state = 'checking' and read_at is not null
    union all
    select coalesce(tried_at + interval '2 minutes', clock_timestamp()) from app.former_batches where state = 'checking' and read_at is null
    union all
    select answer_by - interval '7 days' from app.former_records where acceptance = 'waiting' and removed_at is null and reminded_at is null and answer_by > clock_timestamp() and asked_at < answer_by - interval '7 days'
    union all
    select app.former_file_ends(batches) from app.former_batches batches where file_id is not null and app.former_file_ends(batches) is not null
    union all
    select app.former_addresses_end(batches) from app.former_batches batches where cleaned_at is null and app.former_addresses_end(batches) is not null;
  end;

-- ---- What earlier functions ask of the new parts ----

-- Later stages add theirs here, so that the long list below is written once.
create function app.later_moments() returns table (at timestamptz)
  language sql stable security definer set search_path = ''
  begin atomic
    select at from app.former_moments();
  end;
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
      where coupons.referrer_id is not null and orders.state = 'paid' and orders.paid_at + app.referral_wait() > clock_timestamp()
    union all
    select at from app.later_moments();
  end;

-- What the former shop knows about someone. The order itself stays, without them.
create function app.erase_from_former_shop(p_person uuid, p_email text) returns void
  language plpgsql security definer set search_path = ''
as $$
begin
  update app.former_records set email = null, learner_id = null, acceptance = case when acceptance = 'waiting' then 'expired' else acceptance end, version = version + 1 where learner_id = p_person or email = p_email;
  update app.former_orders set buyer_email = case when buyer_email = p_email then null else buyer_email end,
      decision = case when decision ->> 'learnerId' = p_person::text or decision ->> 'email' = p_email then null else decision end,
      -- Staff may have written about them there.
      reason = case when decision ->> 'learnerId' = p_person::text or decision ->> 'email' = p_email then null else reason end, version = version + 1
    where buyer_email = p_email or decision ->> 'learnerId' = p_person::text or decision ->> 'email' = p_email;
end $$;

-- What later parts of the site know about someone. A later migration replaces this one, and calls what is here again.
create function app.erase_later_records(p_person uuid, p_email text) returns void
  language plpgsql security definer set search_path = ''
as $$
begin
  perform app.erase_from_former_shop(p_person, p_email);
end $$;

alter function app.erase_person rename to erase_learner;
create function app.erase_person(p_person uuid) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_email text := (select email from identity.users where id = p_person);
begin
  perform app.erase_later_records(p_person, v_email);
  update app.outbox set done_at = clock_timestamp(), was_unwanted = true, held = false, problem = null where done_at is null and letter_id in (select id from app.letters where email = v_email);
  update app.letters set email = null where email = v_email;
  perform app.erase_learner(p_person);
end $$;

-- The buyer reads what they paid. Whoever only learns with it reads only that.
create function app.copy_of_former_orders(p_person uuid) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    select jsonb_build_object('formerShop', jsonb_build_object(
      'orders', (select jsonb_agg(jsonb_build_object('number', number, 'paidAt', paid_at, 'state', payment, 'currency', currency, 'paidCents', paid_cents, 'refundedCents', refunded_cents, 'products', (select jsonb_agg(value -> 'title') from jsonb_array_elements(lines))) order by paid_at)
        from (select distinct on (store, number) * from app.former_orders where buyer_email = (select email from identity.users where id = p_person and email_verified) order by store, number, id) own),
      'courses', (select jsonb_agg(jsonb_build_object('askedAt', asked_at, 'answer', acceptance, 'answeredAt', answered_at) order by asked_at) from app.former_records where learner_id = p_person and asked_at is not null)));
  end;

-- The same for a copy of their data.
create function app.copy_of_later_records(p_person uuid) returns jsonb
  language sql stable security definer set search_path = ''
  return app.copy_of_former_orders(p_person);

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
  return query select v_known.id, jsonb_pretty(jsonb_build_object('madeAt', clock_timestamp()) || app.personal_copy(v_known.person_id) || app.copy_of_offers(v_known.person_id) || app.copy_of_later_records(v_known.person_id));
end $$;

-- ---- What a Super admin sees ----

create function app.masked_email(p_email text) returns text
  language sql immutable set search_path = ''
  return left(p_email, 1) || '•••@' || split_part(p_email, '@', 2);

create function app.show_former_shop(p_store text) returns table (version integer, cutoff_at timestamptz, connection text, tried_at timestamptz, waiting integer, matched integer, ignored integer)
  language sql stable security definer set search_path = ''
  begin atomic
    select coalesce(shops.version, 1), shops.cutoff_at, shops.connection, shops.tried_at, count(*) filter (where products.state = 'waiting')::integer, count(*) filter (where products.state = 'matched')::integer, count(*) filter (where products.state = 'ignored')::integer
    from (select p_store as store) asked left join app.former_shops shops using (store) left join app.former_products products using (store)
    where app.holds('admin') group by shops.version, shops.cutoff_at, shops.connection, shops.tried_at;
  end;

create view app.managed_former_products with (security_barrier) as
  select products.id, products.store, products.version, products.product_id, products.variant_id, products.sku, products.title, products.variant, products.state, products.course_id, app.course_title(products.course_id) as course_title,
    products.access_start, products.access_days, app.staff_name(products.decided_by) as decided_by, products.created_at,
    -- An order that is in two batches is one order.
    (select count(distinct orders.number)::integer from app.former_orders orders where orders.lines @> jsonb_build_array(jsonb_build_object('productId', products.id))) as orders,
    not app.is_former_product_used(products.id) as can_change
  from app.former_products products where (select app.holds('admin'));

create view app.managed_former_batches with (security_barrier) as
  select batches.id, batches.version, batches.reference, batches.store, batches.source, batches.file_name, batches.hash, batches.state, batches.rows, batches.created_at, app.staff_name(batches.created_by) as created_by, batches.imported_at, batches.opened_at, counted.*,
    shops.cutoff_at is not null as has_cutoff
  from app.former_batches batches join app.former_shops shops on shops.store = batches.store cross join lateral (
    select count(*)::integer as orders, count(distinct orders.buyer_email)::integer as buyers, count(*) filter (where orders.refunded_cents > 0)::integer as refunds, count(*) filter (where orders.buyer_email is null)::integer as without_email,
      count(*) filter (where orders.has_note)::integer as with_note,
      (select count(distinct line.value ->> 'productId')::integer from app.former_orders inner_orders cross join lateral jsonb_array_elements(inner_orders.lines) line where inner_orders.batch_id = batches.id and inner_orders.outcome is not null) as products,
      (select coalesce(jsonb_object_agg(outcome, number), '{}') from (select outcome, count(*) as number from app.former_orders where batch_id = batches.id and outcome is not null group by outcome) found) as counts,
      (select coalesce(jsonb_agg(jsonb_build_object('currency', currency, 'orders', number, 'paidCents', paid, 'refundedCents', refunded) order by currency), '[]') from (
        select currency, count(*) as number, coalesce(sum(paid_cents), 0) as paid, coalesce(sum(refunded_cents), 0) as refunded from app.former_orders where batch_id = batches.id and outcome is not null and not is_invalid and currency is not null group by currency order by currency limit 20) sums) as totals
    from app.former_orders orders where orders.batch_id = batches.id and orders.outcome is not null
  ) counted
  where (select app.holds('admin'));

create function app.show_former_orders(p_batch uuid, p_outcome text, p_exception text, p_number text, p_after integer, p_id uuid, p_most integer) returns setof jsonb
  language sql stable security definer set search_path = '' set jit = off
  begin atomic
    select jsonb_build_object('position', orders.position, 'id', orders.id, 'version', orders.version, 'sourceNumber', orders.number, 'paidAt', app.iso(orders.paid_at), 'payment', orders.payment, 'currency', orders.currency,
      'paidCents', orders.paid_cents, 'refundedCents', orders.refunded_cents, 'buyer', app.masked_email(orders.buyer_email),
      'lines', (select coalesce(jsonb_agg(jsonb_build_object('title', line.value ->> 'title', 'quantity', line.value -> 'quantity', 'course', app.course_title(products.course_id),
          'endsAt', case products.access_start when 'orderPaid' then app.iso(orders.paid_at + products.access_days * interval '24 hours') end) order by line.place), '[]')
        from jsonb_array_elements(orders.lines) with ordinality line (value, place) join app.former_products products on products.id = (line.value ->> 'productId')::uuid),
      'outcome', orders.outcome, 'exceptions', orders.exceptions, 'rows', orders.rows, 'decision', orders.decision, 'reason', orders.reason, 'decidedBy', app.staff_name(orders.decided_by),
      'learner', case
        when records.learner_id is not null or orders.decision ->> 'kind' = 'learner' then (select jsonb_build_object('id', users.id, 'label', coalesce(app.shown_name(users.id), app.masked_email(users.email))) from identity.users where users.id = coalesce(records.learner_id, (orders.decision ->> 'learnerId')::uuid))
        when orders.decision ->> 'kind' = 'invite' then jsonb_build_object('id', null, 'label', app.masked_email(orders.decision ->> 'email'))
        when orders.decision ->> 'kind' = 'buyer' or orders.decision is null and orders.gives <> '[]' then (
          select jsonb_build_object('id', learners.id, 'label', coalesce(app.shown_name(learners.id), app.masked_email(orders.buyer_email))) from (select orders.buyer_email where orders.buyer_email is not null) buyer
          left join identity.users learners on learners.email = buyer.buyer_email and learners.email_verified and app.sees_learner(learners.id))
        end,
      'acceptance', case when records.acceptance = 'waiting' and records.answer_by <= clock_timestamp() then 'expired' else coalesce(records.acceptance, 'notAsked') end,
      'choices', app.former_choices(orders, batches.state))
    from app.former_orders orders join app.former_batches batches on batches.id = orders.batch_id left join app.former_records records on records.order_id = orders.id
    where orders.batch_id = coalesce(p_batch, (select batch_id from app.former_orders where id = p_id)) and orders.outcome is not null and app.holds('admin') and (p_outcome is null or orders.outcome = p_outcome) and (p_exception is null or p_exception = any (orders.exceptions))
      and (p_number is null or orders.number ilike '%' || p_number || '%') and orders.position > p_after and (p_id is null or orders.id = p_id)
    order by orders.position limit p_most;
  end;

-- For the report: no address and no name.
create function app.report_former_orders(p_batch uuid) returns table (source_order text, outcome text, exceptions text, decision text, currency text, paid_cents bigint, refunded_cents bigint, acceptance text)
  language sql stable security definer set search_path = ''
  begin atomic
    select orders.number, orders.outcome, array_to_string(orders.exceptions, ' '), orders.decision ->> 'kind', orders.currency, orders.paid_cents, orders.refunded_cents,
      case when records.acceptance = 'waiting' and records.answer_by <= clock_timestamp() then 'expired' else coalesce(records.acceptance, 'notAsked') end
    from app.former_orders orders left join app.former_records records on records.order_id = orders.id where orders.batch_id = p_batch and orders.outcome is not null and app.holds('admin') order by orders.position;
  end;

grant select on app.my_former_purchases, app.managed_former_products, app.managed_former_batches to dse_request;
grant execute on function app.set_former_cutoff, app.add_former_batch, app.save_former_connection, app.match_former_product, app.decide_former_order, app.compare_former_batch, app.explain_former_problem, app.preview_former_reversal,
  app.is_former_batch_current, app.is_former_product_used, app.act_on_former_batch, app.answer_former_purchase, app.show_former_shop, app.show_former_orders, app.report_former_orders to dse_request;
grant execute on function app.take_former_reading, app.postpone_former_reading, app.keep_former_orders, app.keep_former_page, app.end_former_reading, app.keep_former_connection, app.check_former_batch, app.run_former_batch, app.remind_former_buyers, app.clean_former_batches to dse_jobs;
