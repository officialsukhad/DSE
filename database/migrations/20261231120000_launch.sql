-- The pilot and the launch, S16: the stage of the site, what has to be true first, who agreed, faults, who tries it, and
-- what went live. Only a person moves the site on. The stage closes sales here, in the function that starts a payment.

-- ---- What is written down ----

create table app.launch (
  is_only boolean primary key default true check (is_only),
  version integer not null default 1 check (version > 0),
  stage text not null default 'building' check (stage in ('building', 'pilot', 'open')),
  is_paused boolean not null default false,
  course_id uuid references app.courses,
  most_learners integer check (most_learners between 1 and 500),
  -- Days in Hong Kong, both included.
  starts_on date,
  ends_on date check (ends_on >= starts_on),
  purpose text check (purpose <> ''),
  check (num_nulls(course_id, most_learners, starts_on, ends_on, purpose) in (0, 5)),
  check (stage = 'building' or course_id is not null)
);
alter table app.launch enable row level security;
insert into app.launch default values;

create table app.launch_checks (
  -- The same as in `src/contracts/launch.ts`. A test compares them.
  key text primary key,
  place integer not null unique,
  needed_for text not null check (needed_for in ('pilot', 'open')),
  -- The kind of rehearsal without which nobody can say that it passed.
  drill text check (drill in ('restore', 'load', 'alert')),
  version integer not null default 0 check (version >= 0),
  state text not null default 'notYet' check (state in ('notYet', 'passed', 'failed')),
  evidence text check (evidence <> ''),
  written_by uuid references identity.users on delete set null,
  written_at timestamptz(3),
  check ((state = 'notYet') = (evidence is null) and (written_at is null) = (evidence is null))
);
alter table app.launch_checks enable row level security;
insert into app.launch_checks (key, needed_for, place, drill)
  select key, needed_for, place, case key when 'backupRestored' then 'restore' when 'alertsReach' then 'alert' when 'loadHeld' then 'load' end
  from (values ('W01', 'pilot'), ('W02', 'pilot'), ('W03', 'open'), ('W04', 'pilot'), ('W05', 'pilot'), ('W06', 'pilot'), ('W07', 'pilot'), ('W08', 'open'), ('W09', 'pilot'), ('W11', 'open'), ('W12', 'pilot'),
    ('accounts', 'pilot'), ('educationBureau', 'pilot'), ('businessDetails', 'pilot'), ('legalTexts', 'pilot'), ('paymentAccount', 'pilot'), ('tutorAgreements', 'pilot'), ('chineseReview', 'pilot'), ('ownership', 'pilot'),
    ('supportReady', 'pilot'), ('staffTrained', 'pilot'), ('backupRestored', 'pilot'), ('alertsReach', 'pilot'), ('realDevices', 'pilot'), ('accessibility', 'pilot'), ('securityReview', 'pilot'), ('loadHeld', 'open'), ('pilotReviewed', 'open')) as list (key, needed_for)
  cross join lateral (select array_position(array['W01', 'W02', 'W03', 'W04', 'W05', 'W06', 'W07', 'W08', 'W09', 'W11', 'W12', 'accounts', 'educationBureau', 'businessDetails', 'legalTexts', 'paymentAccount', 'tutorAgreements', 'chineseReview', 'ownership',
    'supportReady', 'staffTrained', 'backupRestored', 'alertsReach', 'realDevices', 'accessibility', 'securityReview', 'loadHeld', 'pilotReviewed'], key) as place) places;

-- One that was taken back stays, because someone did say it.
create table app.launch_agreements (
  id uuid primary key default gen_random_uuid(),
  stage text not null check (stage in ('pilot', 'open')),
  role text not null check (role in ('client', 'owner')),
  name text not null check (name <> ''),
  evidence text not null check (evidence <> ''),
  written_by uuid references identity.users on delete set null,
  agreed_at timestamptz(3) not null default clock_timestamp(),
  taken_back_at timestamptz(3)
);
alter table app.launch_agreements enable row level security;
create unique index one_agreement_of_each on app.launch_agreements (stage, role) where taken_back_at is null;
create trigger fixed after update or delete on app.launch_agreements for each row execute function app.keep_unchanged('taken_back_at', 'written_by');

create table app.launch_issues (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1 check (version > 0),
  number integer not null generated always as identity unique,
  title text not null check (title <> ''),
  details text not null check (details <> ''),
  severity text not null check (severity in ('blocking', 'major', 'minor')),
  check_key text references app.launch_checks,
  state text not null default 'open' check (state in ('open', 'fixed', 'checked', 'accepted')),
  note text,
  written_by uuid references identity.users on delete set null,
  created_at timestamptz(3) not null default clock_timestamp(),
  updated_at timestamptz(3) not null default clock_timestamp(),
  check (severity <> 'blocking' or state <> 'accepted')
);
create index on app.launch_issues (created_at desc, id desc);
alter table app.launch_issues enable row level security;

create table app.pilot_learners (
  person_id uuid primary key references identity.users on delete cascade,
  added_by uuid references identity.users on delete set null,
  added_at timestamptz(3) not null default clock_timestamp()
);
alter table app.pilot_learners enable row level security;

create table app.releases (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1 check (version > 0),
  sha text not null check (sha ~ '^[0-9a-f]{40}$'),
  -- The hosting's own name for it. Writing the same one down twice gives the first.
  deployment_id text not null unique check (deployment_id ~ '^[A-Za-z0-9._:-]{1,200}$'),
  deployed_at timestamptz(3) not null default clock_timestamp(),
  approved_by text check (approved_by <> ''),
  state text not null default 'live' check (state in ('live', 'replaced', 'rolledBack')),
  was_automatic boolean not null default false,
  -- The version before can work with the database as this one left it. Unless its migrations say so, it is false.
  can_go_back boolean not null,
  previous_id uuid references app.releases,
  -- Everything else as it was at that moment, as `GET /releases/{id}` shows it.
  record jsonb not null,
  check (not was_automatic or state = 'rolledBack')
);
create index on app.releases (deployed_at desc, id desc);
create unique index one_release_is_live on app.releases ((true)) where state = 'live';
alter table app.releases enable row level security;
create trigger fixed after update on app.releases for each row execute function app.keep_unchanged('version', 'state', 'was_automatic');

create table app.release_reviews (
  release_id uuid not null references app.releases,
  point text not null check (point in ('first15Minutes', 'firstHour', 'nextWorkingDay')),
  is_fine boolean not null,
  note text not null check (note <> ''),
  written_by uuid references identity.users on delete set null,
  at timestamptz(3) not null default clock_timestamp(),
  primary key (release_id, point)
);
alter table app.release_reviews enable row level security;
create trigger fixed after update on app.release_reviews for each row execute function app.keep_unchanged('written_by');

-- ---- What the stage closes ----

-- The server says so in each of its transactions, and never in production. Whoever forgets to say it finds the stages closed.
create function app.is_launch_enforced() returns boolean
  language sql stable security definer set search_path = ''
  return current_setting('app.launch_gate', true) is distinct from 'off';

-- Whether this person can buy exactly these courses now. `p_kind` is `course`, or what else an order is for.
create function app.may_buy(p_person uuid, p_courses uuid[], p_kind text) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select not app.is_launch_enforced() or (not is_paused and case stage
        when 'open' then true
        when 'pilot' then p_kind = 'course' and p_courses <@ array[course_id] and app.today_in_hong_kong() between starts_on and ends_on and exists (select from app.pilot_learners where person_id = p_person)
        else false
      end) from app.launch;
  end;

-- Whether everyone can, so that nobody is told of a sale that is not for them.
create function app.sells_to_everyone(p_enforced boolean) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select not p_enforced or (stage = 'open' and not is_paused) from app.launch;
  end;

create function app.is_launch_paused() returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select is_paused from app.launch;
  end;

create function app.order_courses_of(p_order uuid) returns uuid[]
  language sql stable security definer set search_path = ''
  begin atomic
    select coalesce(array_agg(distinct course_id), '{}') from app.order_lines where order_id = p_order;
  end;

-- As before, and only while the stage lets this person buy it. Every way to a payment page comes through here.
create or replace function app.start_payment(p_order uuid, p_provider text, p_closes_early interval, p_least interval) returns jsonb
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.lock_student();
  v_order app.orders;
  v_payment app.payments;
begin
  select * into v_order from app.orders where id = p_order and person_id = v_person for update;
  if not found then raise exception 'no such order' using errcode = 'DS404'; end if;
  select * into v_payment from app.payments where order_id = p_order and state in ('pending', 'processing') for update;
  -- Our server is asking for this money by itself.
  if v_payment.id in (select payment_id from app.subscription_charges) then raise exception 'it is being charged' using errcode = 'DS409'; end if;
  if app.order_state(v_order.state, v_order.held_until) <> 'awaitingPayment' or v_payment.state = 'processing'
    or v_payment.closes_at <= clock_timestamp() or (v_payment.id is null and v_order.pay_before < clock_timestamp() + p_least) then
    raise exception 'it cannot be paid now' using errcode = 'DS409';
  end if;
  -- A pause that is being saved is waited for, so that nothing starts after it.
  perform from app.launch for share;
  if not app.may_buy(v_person, app.order_courses_of(p_order), case when v_order.subscription_id is null then 'course' else 'subscription' end) then
    raise exception 'not for sale at this stage' using errcode = 'DS503';
  end if;
  if v_payment.id is null then
    insert into app.payments (order_id, provider, amount_cents, closes_at)
      values (p_order, p_provider, v_order.total_cents, v_order.pay_before - p_closes_early) returning * into v_payment;
  end if;
  return jsonb_build_object(
    'paymentId', v_payment.id, 'orderId', v_order.id, 'orderNumber', v_order.number, 'amountCents', v_payment.amount_cents,
    'currency', v_payment.currency, 'locale', v_order.locale, 'closesAt', v_payment.closes_at, 'url', v_payment.page_url,
    'renews', v_order.subscription_id is not null
  );
end $$;

-- ---- What is shown ----

create function app.launch_scope() returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    select case when course_id is not null then jsonb_build_object('course', jsonb_build_object('id', course_id, 'title', app.course_title(course_id)), 'maximumLearners', most_learners, 'from', starts_on, 'to', ends_on, 'purpose', purpose) end from app.launch;
  end;

create function app.agreements_to(p_stage text) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    select coalesce(jsonb_agg(jsonb_build_object('role', role, 'name', name, 'at', app.iso(agreed_at)) order by role), '[]') from app.launch_agreements where stage = p_stage and taken_back_at is null;
  end;

-- For functions only. The job that writes a release down is nobody, and still needs the names.
create function app.show_launch_checks() returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    select jsonb_agg(jsonb_build_object('key', key, 'version', version, 'state', state, 'evidence', evidence, 'byName', app.shown_name(written_by), 'at', app.iso(written_at)) order by place) from app.launch_checks;
  end;

create function app.stage_after(p_stage text) returns text
  language sql immutable set search_path = ''
  return case p_stage when 'building' then 'pilot' when 'pilot' then 'open' end;

-- What the next stage still needs, always in this order.
create function app.launch_blockers() returns text[]
  language sql stable security definer set search_path = ''
  begin atomic
    select array_remove(array[
        case when exists (select from app.launch_checks where state = 'notYet' and (needed_for = 'pilot' or stage = 'pilot')) then 'checksMissing' end,
        case when exists (select from app.launch_checks where state = 'failed' and (needed_for = 'pilot' or stage = 'pilot')) then 'checksFailed' end,
        case when exists (select from app.launch_issues where severity = 'blocking' and launch_issues.state in ('open', 'fixed')) then 'blockingIssues' end,
        case when course_id is null then 'noScope' end,
        case when (select count(*) from app.launch_agreements where launch_agreements.stage = app.stage_after(launch.stage) and taken_back_at is null) < 2 then 'notAgreed' end,
        case when stage = 'pilot' and app.today_in_hong_kong() <= ends_on then 'pilotNotEnded' end
      ], null) from app.launch where stage <> 'open'
    union all select '{}' from app.launch where stage = 'open';
  end;

create function app.show_launch(p_enforced boolean) returns jsonb
  language plpgsql stable security definer set search_path = ''
as $$
declare
  v_launch app.launch;
  v_next text;
  v_blockers text[];
begin
  perform app.require_super_admin();
  select * into v_launch from app.launch;
  v_next := app.stage_after(v_launch.stage);
  v_blockers := app.launch_blockers();
  return jsonb_build_object(
    'version', v_launch.version, 'stage', v_launch.stage, 'isEnforced', p_enforced, 'isPaused', v_launch.is_paused, 'scope', app.launch_scope(),
    'learners', (select count(*) from app.pilot_learners), 'agreements', app.agreements_to(v_next), 'next', v_next, 'blockers', to_jsonb(v_blockers),
    'actions', to_jsonb(array_remove(array[
      case when v_next is not null then 'editScope' end,
      case when v_next is not null and jsonb_array_length(app.agreements_to(v_next)) < 2 then 'agree' end,
      case when v_next is not null and cardinality(v_blockers) = 0 then 'goOn' end,
      case when v_launch.is_paused then 'resume' else 'pause' end
    ], null)));
end $$;

create view app.managed_issues with (security_barrier) as
  select id, version, number, title, details, severity, check_key, state, note, app.staff_name(written_by) as by_name, created_at, updated_at from app.launch_issues where (select app.holds('admin'));

create function app.list_launch_checks() returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    select app.show_launch_checks() where app.holds('admin');
  end;

create function app.list_pilot_learners(p_before timestamptz, p_before_id uuid, p_limit integer, p_only uuid) returns table (id uuid, name text, email text, added_at timestamptz, has_bought boolean)
  language sql stable security definer set search_path = ''
  begin atomic
    select learners.person_id, app.shown_name(learners.person_id), users.email, learners.added_at,
        exists (select from app.course_access access where access.person_id = learners.person_id and access.course_id = (select course_id from app.launch) and access.source = 'order')
      from app.pilot_learners learners join identity.users on users.id = learners.person_id
      where app.holds('admin') and (p_only is null or learners.person_id = p_only) and (p_before is null or (learners.added_at, learners.person_id) < (p_before, p_before_id))
      order by learners.added_at desc, learners.person_id desc limit p_limit;
  end;

-- ---- What a Super admin does ----

-- The row of the launch, for one change at a time.
create function app.change_launch(p_version integer) returns app.launch
  language plpgsql security definer set search_path = ''
as $$
declare
  v_launch app.launch;
begin
  perform app.require_super_admin();
  select * into v_launch from app.launch for update;
  if v_launch.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  return v_launch;
end $$;

-- Whoever agreed did so to something else.
create function app.take_back_agreements(p_needed_for text) returns void
  language sql security definer set search_path = ''
  begin atomic
    with taken as (
      update app.launch_agreements set taken_back_at = clock_timestamp()
        where taken_back_at is null and stage = app.stage_after((select launch.stage from app.launch)) and (p_needed_for = 'pilot' or stage = 'open') returning 1
    ) update app.launch set version = version + 1 where exists (select from taken);
  end;

create function app.save_scope(p_version integer, p_course uuid, p_most integer, p_from date, p_to date, p_purpose text, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_launch app.launch := app.change_launch(p_version);
  v_problems jsonb := '[]';
begin
  if v_launch.stage = 'open' then raise exception 'it is open already' using errcode = 'DS403'; end if;
  if not exists (select from app.public_courses where id = p_course) then v_problems := v_problems || app.field('courseId', 'INVALID_FORMAT'); end if;
  if p_most < (select count(*) from app.pilot_learners) then v_problems := v_problems || app.field('maximumLearners', 'INVALID_FORMAT'); end if;
  if p_to < app.today_in_hong_kong() then v_problems := v_problems || app.field('to', 'INVALID_FORMAT'); end if;
  if v_problems <> '[]' then perform app.refuse_fields(v_problems); end if;
  update app.launch set version = version + 1, course_id = p_course, most_learners = p_most, starts_on = p_from, ends_on = p_to, purpose = p_purpose;
  perform app.take_back_agreements('pilot');
  insert into app.audit_events (action, actor_id, request_id, changes) values ('site.launchScopeChanged', app.current_person(), p_request, jsonb_build_array(
    jsonb_build_object('field', 'courseId', 'before', v_launch.course_id, 'after', p_course), jsonb_build_object('field', 'maximumLearners', 'before', v_launch.most_learners, 'after', p_most),
    jsonb_build_object('field', 'from', 'before', v_launch.starts_on, 'after', p_from), jsonb_build_object('field', 'to', 'before', v_launch.ends_on, 'after', p_to)));
end $$;

-- However it was typed.
create function app.plain_name(p_name text) returns text
  language sql immutable set search_path = ''
  return lower(regexp_replace(normalize(p_name, NFKC), '\s+', '', 'g'));

create function app.agree_to_stage(p_version integer, p_stage text, p_role text, p_name text, p_evidence text, p_proved boolean, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_launch app.launch := app.change_launch(p_version);
  v_id uuid;
begin
  if not p_proved then raise exception 'needs proof' using errcode = 'DS401'; end if;
  if p_stage is distinct from app.stage_after(v_launch.stage) or exists (select from app.launch_agreements where stage = p_stage and role = p_role and taken_back_at is null) then
    raise exception 'nothing to agree to' using errcode = 'DS403';
  end if;
  if exists (select from app.launch_agreements where stage = p_stage and taken_back_at is null and app.plain_name(name) = app.plain_name(p_name)) then perform app.refuse_fields(jsonb_build_array(app.field('name', 'INVALID_FORMAT'))); end if;
  insert into app.launch_agreements (stage, role, name, evidence, written_by) values (p_stage, p_role, p_name, p_evidence, app.current_person()) returning id into v_id;
  update app.launch set version = version + 1;
  insert into app.audit_events (action, actor_id, record_id, record_key, reason, request_id) values ('site.launchAgreed', app.current_person(), v_id, p_stage || ' ' || p_role, p_evidence, p_request);
end $$;

create function app.go_to_stage(p_version integer, p_stage text, p_reason text, p_proved boolean, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_launch app.launch := app.change_launch(p_version);
begin
  if not p_proved then raise exception 'needs proof' using errcode = 'DS401'; end if;
  -- Nobody can save a check or a fault between here and the end.
  lock table app.launch_checks, app.launch_issues, app.launch_agreements in share mode;
  if p_stage is distinct from app.stage_after(v_launch.stage) or cardinality(app.launch_blockers()) > 0 then raise exception 'not yet' using errcode = 'DS403'; end if;
  update app.launch set version = version + 1, stage = p_stage;
  insert into app.audit_events (action, actor_id, record_key, reason, request_id, changes) values ('site.launchStageChanged', app.current_person(), p_stage, p_reason, p_request, jsonb_build_array(jsonb_build_object('field', 'stage', 'before', v_launch.stage, 'after', p_stage)));
end $$;

create function app.pause_launch(p_version integer, p_paused boolean, p_reason text, p_proved boolean, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_launch app.launch := app.change_launch(p_version);
begin
  if not p_proved then raise exception 'needs proof' using errcode = 'DS401'; end if;
  if v_launch.is_paused = p_paused then return; end if;
  update app.launch set version = version + 1, is_paused = p_paused;
  insert into app.audit_events (action, actor_id, reason, request_id, changes) values (case when p_paused then 'site.launchPaused' else 'site.launchResumed' end, app.current_person(), p_reason, p_request, jsonb_build_array(jsonb_build_object('field', 'isPaused', 'before', v_launch.is_paused, 'after', p_paused)));
end $$;

create function app.save_launch_check(p_key text, p_version integer, p_state text, p_evidence text, p_request text) returns jsonb
  language plpgsql security definer set search_path = ''
as $$
declare
  v_known app.launch_checks;
begin
  perform app.require_super_admin();
  -- First the launch, as everywhere here, so that two changes never wait for each other.
  perform from app.launch for update;
  select * into v_known from app.launch_checks where key = p_key for update;
  if not found then raise exception 'no such check' using errcode = 'DS404'; end if;
  if v_known.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  -- The newest rehearsal of this kind says whether it works now.
  if p_state = 'passed' and v_known.drill is not null and not coalesce((select has_passed from app.drills where kind = v_known.drill order by created_at desc, id desc limit 1), false) then
    raise exception 'no passed rehearsal' using errcode = 'DS403';
  end if;
  update app.launch_checks set version = version + 1, state = p_state, evidence = p_evidence, written_by = app.current_person(), written_at = clock_timestamp() where key = p_key;
  perform app.take_back_agreements(v_known.needed_for);
  insert into app.audit_events (action, actor_id, record_key, reason, request_id, changes) values ('site.launchCheckSaved', app.current_person(), p_key, left(p_evidence, 500), p_request, jsonb_build_array(jsonb_build_object('field', 'state', 'before', v_known.state, 'after', p_state)));
  return (select value from jsonb_array_elements(app.show_launch_checks()) where value ->> 'key' = p_key);
end $$;

create function app.add_issue(p_issue jsonb, p_request text) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform app.require_super_admin();
  insert into app.launch_issues (title, details, severity, check_key, written_by) values (p_issue ->> 'title', p_issue ->> 'details', p_issue ->> 'severity', p_issue ->> 'check', app.current_person()) returning id into v_id;
  insert into app.audit_events (action, actor_id, record_id, record_key, request_id) values ('site.launchIssueAdded', app.current_person(), v_id, p_issue ->> 'severity', p_request);
  return v_id;
end $$;

create function app.save_issue(p_id uuid, p_version integer, p_severity text, p_state text, p_note text, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_known app.launch_issues;
begin
  perform app.require_super_admin();
  select * into v_known from app.launch_issues where id = p_id for update;
  if not found then raise exception 'no such fault' using errcode = 'DS404'; end if;
  if v_known.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  update app.launch_issues set version = version + 1, severity = p_severity, state = p_state, note = p_note, written_by = app.current_person(), updated_at = clock_timestamp() where id = p_id;
  insert into app.audit_events (action, actor_id, record_id, reason, request_id, changes) values ('site.launchIssueSaved', app.current_person(), p_id, left(p_note, 500), p_request,
    jsonb_build_array(jsonb_build_object('field', 'severity', 'before', v_known.severity, 'after', p_severity), jsonb_build_object('field', 'state', 'before', v_known.state, 'after', p_state)));
end $$;

create function app.set_pilot_learner(p_person uuid, p_is_in boolean, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_launch app.launch;
begin
  perform app.require_super_admin();
  select * into v_launch from app.launch for update;
  if not exists (select from app.workspace_access where person_id = p_person and workspace = 'student') then raise exception 'no such student' using errcode = 'DS404'; end if;
  if p_is_in = exists (select from app.pilot_learners where person_id = p_person) then return; end if;
  if p_is_in then
    -- Without a scope nobody has said how many.
    if (select count(*) from app.pilot_learners) >= coalesce(v_launch.most_learners, 0) then raise exception 'no room' using errcode = 'DS403'; end if;
    insert into app.pilot_learners (person_id, added_by) values (p_person, app.current_person());
  else
    delete from app.pilot_learners where person_id = p_person;
  end if;
  insert into app.audit_events (action, actor_id, subject_id, request_id) values (case when p_is_in then 'site.pilotLearnerAdded' else 'site.pilotLearnerRemoved' end, app.current_person(), p_person, p_request);
end $$;

-- ---- Releases ----

-- When each look is due.
create function app.look_due(p_deployed timestamptz, p_point text) returns timestamptz
  language sql stable security definer set search_path = ''
  begin atomic
    select case p_point
      when 'first15Minutes' then p_deployed + interval '15 minutes'
      when 'firstHour' then p_deployed + interval '1 hour'
      else (select min(day) at time zone 'Asia/Hong_Kong' from app.site_settings settings cross join lateral generate_series((p_deployed at time zone 'Asia/Hong_Kong')::date + interval '1 day', (p_deployed at time zone 'Asia/Hong_Kong')::date + interval '100 days', interval '1 day') day
        where extract(isodow from day) < 6 and not day::date = any (settings.holidays))
    end;
  end;

create function app.show_release(p_release app.releases) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    select jsonb_build_object('id', p_release.id, 'version', p_release.version, 'sha', p_release.sha, 'deploymentId', p_release.deployment_id, 'deployedAt', app.iso(p_release.deployed_at), 'approvedBy', p_release.approved_by, 'state', p_release.state, 'wasAutomatic', p_release.was_automatic,
      'reviews', (select coalesce(jsonb_agg(jsonb_build_object('point', point, 'isFine', is_fine, 'note', note, 'byName', app.staff_name(written_by), 'at', app.iso(at)) order by at), '[]') from app.release_reviews where release_id = p_release.id),
      -- Nobody has to look at one that is not live any more.
      'dueReview', case when p_release.state = 'live' then (select point from unnest(array['first15Minutes', 'firstHour', 'nextWorkingDay']) with ordinality list (point, place)
        where not exists (select from app.release_reviews done where release_id = p_release.id and done.point = list.point) and app.look_due(p_release.deployed_at, point) <= clock_timestamp() order by place limit 1) end);
  end;

create function app.list_releases(p_before timestamptz, p_before_id uuid, p_limit integer) returns table (id uuid, deployed_at timestamptz, release jsonb)
  language sql stable security definer set search_path = ''
  begin atomic
    select id, deployed_at, app.show_release(releases) from app.releases where app.holds('admin') and (p_before is null or (deployed_at, id) < (p_before, p_before_id)) order by deployed_at desc, id desc limit p_limit;
  end;

create function app.show_record(p_id uuid) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    select record || jsonb_build_object('release', app.show_release(releases)) from app.releases where id = p_id and app.holds('admin');
  end;

create function app.review_release(p_id uuid, p_version integer, p_point text, p_fine boolean, p_note text, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_release app.releases;
begin
  perform app.require_super_admin();
  select * into v_release from app.releases where id = p_id for update;
  if not found then raise exception 'no such release' using errcode = 'DS404'; end if;
  if v_release.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  if exists (select from app.release_reviews where release_id = p_id and point = p_point) or app.look_due(v_release.deployed_at, p_point) > clock_timestamp() then raise exception 'not now' using errcode = 'DS403'; end if;
  insert into app.release_reviews (release_id, point, is_fine, note, written_by) values (p_id, p_point, p_fine, p_note, app.current_person());
  update app.releases set version = version + 1 where id = p_id;
  insert into app.audit_events (action, actor_id, record_id, record_key, reason, request_id) values ('site.releaseReviewed', app.current_person(), p_id, p_point || case when p_fine then ' fine' else ' not fine' end, left(p_note, 500), p_request);
end $$;

create function app.newest_drill(p_kind text) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    select jsonb_build_object('id', id, 'kind', kind, 'ranOn', ran_on, 'hasPassed', has_passed, 'minutesToReturn', minutes_to_return, 'minutesOfLoss', minutes_of_loss, 'learners', learners, 'note', note, 'release', release, 'byName', app.shown_name(written_by), 'createdAt', app.iso(created_at))
      from app.drills where kind = p_kind order by created_at desc, id desc limit 1;
  end;

-- For the owner of the tables only, which the job that deploys signs in as. No request of the site can do this.
-- `p_switches` is `[{"key", "isOn"}]`, and `p_compatible` the migrations that say that the version before still works with them.
create function app.write_release(p_sha text, p_deployment text, p_approved_by text, p_switches jsonb, p_compatible text[]) returns uuid
  language plpgsql set search_path = ''
as $$
declare
  v_id uuid;
  v_before app.releases;
  v_stage text;
  v_new text[];
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('releases', 0));
  select id into v_id from app.releases where deployment_id = p_deployment;
  if found then return v_id; end if;
  select stage into v_stage from app.launch;
  select * into v_before from app.releases where state = 'live' for update;
  v_new := array(select regexp_replace(name, '\.sql$', '') from migrations.applied where v_before.id is null or applied_at > v_before.deployed_at order by name);
  update app.releases set state = 'replaced', version = version + 1 where id = v_before.id;
  insert into app.releases (sha, deployment_id, approved_by, can_go_back, previous_id, record) values (p_sha, p_deployment, p_approved_by, v_before.id is not null and v_new <@ p_compatible, v_before.id, jsonb_build_object(
      'stage', v_stage, 'scope', app.launch_scope(), 'agreements', app.agreements_to(case when v_stage = 'building' then 'pilot' else v_stage end), 'checks', app.show_launch_checks(),
      'openIssues', (select jsonb_build_object('blocking', count(*) filter (where severity = 'blocking'), 'major', count(*) filter (where severity = 'major'), 'minor', count(*) filter (where severity = 'minor')) from app.launch_issues where state in ('open', 'fixed')),
      -- The newest 200, for the very first release, which has them all.
      'switches', p_switches, 'migrations', to_jsonb(v_new[greatest(1, cardinality(v_new) - 199):]), 'previousSha', v_before.sha,
      'limits', (select jsonb_agg(jsonb_build_object('key', key, 'limit', limit_value) order by place) from app.site_measures),
      'restore', app.newest_drill('restore'), 'rollback', app.newest_drill('rollback')))
    returning id into v_id;
  return v_id;
end $$;

-- Claims the one way back of the release that is live. It says what to put back, or why nothing may be. Whoever asks second gets `taken`.
create function app.claim_way_back(p_deployment text, p_automatic boolean) returns table (outcome text, deployment_id text, sha text)
  language plpgsql set search_path = ''
as $$
declare
  v_release app.releases;
  v_before app.releases;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('releases', 0));
  select * into v_release from app.releases releases where releases.deployment_id = p_deployment for update;
  if not found then return query select 'unknown', null::text, null::text; return; end if;
  if v_release.state <> 'live' then return query select 'taken', null::text, null::text; return; end if;
  if v_release.previous_id is null then return query select 'nothingBefore', null::text, null::text; return; end if;
  if not v_release.can_go_back then return query select 'incompatible', null::text, null::text; return; end if;
  select * into v_before from app.releases where id = v_release.previous_id;
  -- If it came back in place of a bad one and fails as well, the cause is somewhere else, and a person has to look.
  if v_before.state <> 'replaced' or exists (select from app.releases later where later.previous_id = v_release.id and later.state = 'rolledBack') then return query select 'taken', null::text, null::text; return; end if;
  update app.releases set state = 'rolledBack', was_automatic = p_automatic, version = version + 1 where id = v_release.id;
  update app.releases set state = 'live', version = version + 1 where id = v_before.id;
  return query select 'goBack', v_before.deployment_id, v_before.sha;
end $$;

-- ---- Personal data ----

-- Being chosen for the pilot is something that we know about a student.
create or replace function app.erase_later_records(p_person uuid, p_email text) returns void
  language plpgsql security definer set search_path = ''
as $$
begin
  perform app.erase_from_former_shop(p_person, p_email);
  delete from app.pilot_learners where person_id = p_person;
end $$;
create or replace function app.copy_of_later_records(p_person uuid) returns jsonb
  language sql stable security definer set search_path = ''
  return app.copy_of_former_orders(p_person) || jsonb_build_object('pilot', (select jsonb_build_object('addedAt', added_at) from app.pilot_learners where person_id = p_person));

grant select on app.managed_issues to dse_request;
grant execute on function app.may_buy, app.is_launch_paused, app.sells_to_everyone, app.show_launch, app.save_scope, app.agree_to_stage, app.go_to_stage, app.pause_launch, app.list_launch_checks, app.save_launch_check, app.add_issue, app.save_issue, app.list_pilot_learners, app.set_pilot_learner,
  app.list_releases, app.show_record, app.review_release to dse_request;
grant execute on function app.is_launch_paused to dse_auth;
grant execute on function app.sells_to_everyone to dse_jobs;
