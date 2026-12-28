-- How the site is doing, S15: figures against limits, alerts, who is told, and rehearsals. Nothing here is about a student.
-- The servers count requests in memory and add them up here about once a minute, together with a request that used the
-- database anyway. So nothing here ever wakes a database that sleeps.

-- ---- What is counted ----

-- The upper ends of the groups of times, in milliseconds. The last group has none. `src/server/monitoring/figures.ts` has the same.
create function app.time_bounds() returns integer[]
  language sql immutable set search_path = ''
  return array[25, 50, 75, 100, 150, 200, 250, 300, 350, 400, 450, 500, 600, 700, 800, 900, 1000, 1250, 1500, 2000, 3000, 5000, 10000, 30000];

create table app.site_minutes (
  minute timestamptz(3) primary key,
  -- How many reads of the catalogue, and how many ordinary saves, took how long.
  reads integer[] not null check (array_length(reads, 1) = 25),
  saves integer[] not null check (array_length(saves, 1) = 25),
  requests integer not null check (requests >= 0),
  errors integer not null check (errors >= 0),
  cache_hits integer not null check (cache_hits >= 0),
  cache_misses integer not null check (cache_misses >= 0),
  -- Answers of a test that could not be saved because of us.
  lost_answers integer not null check (lost_answers >= 0)
);
alter table app.site_minutes enable row level security;

create function app.add_arrays(p_one integer[], p_other integer[]) returns integer[]
  language sql immutable set search_path = ''
  begin atomic
    select array_agg(coalesce(one, 0) + coalesce(other, 0) order by place) from unnest(p_one, p_other) with ordinality pairs (one, other, place);
  end;

-- What one server has counted since it last came here.
create function app.add_figures(p_figures jsonb) returns void
  language sql security definer set search_path = ''
  begin atomic
    insert into app.site_minutes as known (minute, reads, saves, requests, errors, cache_hits, cache_misses, lost_answers)
      select date_trunc('minute', clock_timestamp()), array(select value::integer from jsonb_array_elements_text(p_figures -> 'reads') with ordinality list (value, place) order by place),
        array(select value::integer from jsonb_array_elements_text(p_figures -> 'saves') with ordinality list (value, place) order by place),
        (p_figures ->> 'requests')::integer, (p_figures ->> 'errors')::integer, (p_figures ->> 'cacheHits')::integer, (p_figures ->> 'cacheMisses')::integer, (p_figures ->> 'lostAnswers')::integer
      on conflict (minute) do update set reads = app.add_arrays(known.reads, excluded.reads), saves = app.add_arrays(known.saves, excluded.saves), requests = known.requests + excluded.requests, errors = known.errors + excluded.errors,
        cache_hits = known.cache_hits + excluded.cache_hits, cache_misses = known.cache_misses + excluded.cache_misses, lost_answers = known.lost_answers + excluded.lost_answers;
  end;

-- The time that 95 of 100 stay below. Null from fewer than 20.
create function app.ninety_five(p_counts integer[]) returns bigint
  language sql immutable set search_path = ''
  begin atomic
    select ceil(low + (high - low) * (0.95 * total - before) / count)::bigint from (
      select count, coalesce(lag(bound) over (order by place), 0) as low, coalesce(bound, 60000) as high, sum(count) over (order by place) - count as before, sum(count) over () as total, place
      from unnest(p_counts, app.time_bounds()) with ordinality groups (count, bound, place)
    ) groups where total >= 20 and count > 0 and before < 0.95 * total and before + count >= 0.95 * total;
  end;

-- ---- Figures ----

create table app.site_measures (
  key text primary key check (key ~ '^[a-zA-Z]{1,40}$'),
  place integer not null unique,
  version integer not null default 1 check (version > 0),
  limit_value integer not null check (limit_value between 1 and 100000000),
  -- Some look at every record, so they are worked out every quarter of an hour only.
  is_slow boolean not null default false,
  -- Null: too little to say, or nothing here can measure it.
  value bigint check (value >= 0),
  measured_at timestamptz(3),
  -- Since when it cannot be read, although it could be before.
  missing_since timestamptz(3)
);
alter table app.site_measures enable row level security;
-- The same figures and first limits as in `src/contracts/monitoring.ts`. A test compares them.
insert into app.site_measures (place, key, limit_value, is_slow) values
  (1, 'readTime', 500, false), (2, 'saveTime', 1000, false), (3, 'errorRate', 100, false), (4, 'databaseConnections', 8000, false), (5, 'cacheMisses', 5000, false), (6, 'queueLength', 200, false), (7, 'queueAge', 10, false),
  (8, 'failedDeliveries', 5, false), (9, 'failedAnswerSaves', 1, false), (10, 'repeatedAttempts', 1, true), (11, 'repeatedMoney', 1, true), (12, 'paidWithoutAccess', 1, true), (13, 'settlementDifferences', 1, true),
  (14, 'marksNotReleased', 20, true), (15, 'videoErrors', 200, false), (16, 'backupAge', 60, false), (17, 'providerCosts', 50000, false);

-- The highest of each hour, for the last day.
create table app.site_measure_hours (
  key text not null references app.site_measures,
  hour timestamptz(3) not null,
  highest bigint not null,
  primary key (key, hour)
);
alter table app.site_measure_hours enable row level security;

create table app.site_watch (
  is_only boolean primary key default true check (is_only),
  -- Of who is told.
  version integer not null default 1 check (version > 0),
  measured_at timestamptz(3),
  slow_at timestamptz(3)
);
alter table app.site_watch enable row level security;
insert into app.site_watch default values;

-- One figure now, from what is written down here. Nothing is estimated.
create function app.read_measure(p_key text) returns bigint
  language plpgsql stable security definer set search_path = ''
as $$
declare
  v_few constant integer := 20;
begin
  case p_key
    when 'readTime' then return app.ninety_five((select array_agg(total order by place) from (select place, sum(count)::integer as total from app.site_minutes cross join lateral unnest(reads) with ordinality list (count, place) where minute > clock_timestamp() - interval '5 minutes' group by place) sums));
    when 'saveTime' then return app.ninety_five((select array_agg(total order by place) from (select place, sum(count)::integer as total from app.site_minutes cross join lateral unnest(saves) with ordinality list (count, place) where minute > clock_timestamp() - interval '5 minutes' group by place) sums));
    when 'errorRate' then return (select case when sum(requests) >= v_few then round(sum(errors) * 10000.0 / sum(requests)) end from app.site_minutes where minute > clock_timestamp() - interval '5 minutes');
    when 'cacheMisses' then return (select case when sum(cache_hits + cache_misses) >= v_few then round(sum(cache_misses) * 10000.0 / sum(cache_hits + cache_misses)) end from app.site_minutes where minute > clock_timestamp() - interval '1 hour');
    when 'failedAnswerSaves' then return (select coalesce(sum(lost_answers), 0) from app.site_minutes where minute > clock_timestamp() - interval '1 hour');
    when 'databaseConnections' then return (select round(sum(numbackends) * 10000.0 / (current_setting('max_connections')::integer - current_setting('superuser_reserved_connections')::integer)) from pg_catalog.pg_stat_database);
    when 'queueLength' then return (select count(*) from app.outbox where done_at is null and set_aside_at is null and due_at <= clock_timestamp());
    when 'queueAge' then return (select coalesce(floor(extract(epoch from clock_timestamp() - min(due_at)) / 60), 0) from app.outbox where done_at is null and set_aside_at is null and due_at <= clock_timestamp());
    when 'failedDeliveries' then return (select count(*) from app.outbox where set_aside_at > clock_timestamp() - interval '24 hours');
    -- One attempt at a time, so two of one person and test never overlap.
    when 'repeatedAttempts' then return (select count(*) from (select started_at < lag(submitted_at) over (partition by person_id, test_id order by started_at, id) as is_again from app.attempts where source = 'test' and submitted_at is not null) list where is_again);
    when 'repeatedMoney' then return (select count(*) from (
        select 1 from app.ledger_entries where kind = 'payment' and payment_id is not null group by payment_id having count(*) > 1
        union all select 1 from app.ledger_entries where refund_id is not null group by refund_id having count(*) > 1
        union all select 1 from app.payments where buys_order group by order_id having count(*) > 1
      ) repeated);
    when 'paidWithoutAccess' then return (select count(*) from app.orders where state = 'paid' and paid_at < clock_timestamp() - interval '5 minutes' and app.lacks_access(orders.id));
    when 'settlementDifferences' then return (select count(*) from app.settlement_problems problems join app.settlements on settlements.id = settlement_id where explanation is null and accepted_at is null);
    -- Nobody marks work here yet, nothing tells us of a player's errors or of a company's bills, and only the hosting knows its newest copy.
    else return null;
  end case;
end $$;

-- Whether an order that was paid gave nothing. S17 adds orders that are for someone else.
create function app.lacks_access(p_order uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select exists (select from app.order_lines lines where lines.order_id = p_order and not exists (select from app.course_access access where access.line_id = lines.id));
  end;

-- ---- Alerts ----

create table app.alert_recipients (
  person_id uuid primary key references identity.users on delete cascade
);
alter table app.alert_recipients enable row level security;

create table app.site_alerts (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1 check (version > 0),
  measure text not null references app.site_measures,
  is_drill boolean not null default false,
  state text not null default 'open' check (state in ('open', 'seen', 'closed')),
  -- Null: it could not be read.
  value bigint,
  limit_value integer not null,
  started_at timestamptz(3) not null default clock_timestamp(),
  good_since timestamptz(3),
  ended_at timestamptz(3),
  told_count integer not null default 0,
  reminded_at timestamptz(3),
  seen_by uuid references identity.users on delete set null,
  seen_at timestamptz(3),
  note text,
  check ((state = 'closed') = (note is not null)),
  check (state = 'open' or seen_at is not null)
);
create index on app.site_alerts (started_at desc, id desc);
-- However many servers measure at once.
create unique index one_alert_at_a_time on app.site_alerts (measure) where ended_at is null and not is_drill;
alter table app.site_alerts enable row level security;

-- Those chosen who still may. If nobody is left, everyone who may, so that an alert always reaches someone.
create function app.alert_people() returns table (id uuid, name text, email text, is_told boolean)
  language sql stable security definer set search_path = ''
  begin atomic
    with staff as (select users.id, app.staff_name(users.id) as name, users.email, exists (select from app.alert_recipients where person_id = users.id) as is_chosen
      from app.workspace_access access join identity.users on users.id = access.person_id where access.workspace = 'admin')
    select id, coalesce(name, email), email, is_chosen or not exists (select from staff where is_chosen) from staff;
  end;

create function app.tell_about_alert(p_alert app.site_alerts, p_again boolean) returns integer
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person record;
  v_count integer := 0;
begin
  for v_person in select email from app.alert_people() where is_told loop
    perform app.write_letter('siteAlert', 'alert', p_alert.id, v_person.email, jsonb_build_object('alertId', p_alert.id, 'measure', p_alert.measure, 'isRehearsal', p_alert.is_drill, 'isReminder', p_again));
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

-- Every figure once, for one server at a time and at most once a minute. True when it told someone.
create function app.measure_site() returns boolean
  language plpgsql security definer set search_path = '' set jit = off
as $$
declare
  v_watch app.site_watch;
  v_measure app.site_measures;
  v_alert app.site_alerts;
  v_value bigint;
  v_failed boolean;
  v_told boolean := false;
begin
  select * into v_watch from app.site_watch where measured_at is null or measured_at < clock_timestamp() - interval '55 seconds' for update skip locked;
  if not found then return false; end if;
  for v_measure in select * from app.site_measures where not is_slow or v_watch.slow_at is null or v_watch.slow_at < clock_timestamp() - interval '15 minutes' order by place loop
    begin
      v_value := app.read_measure(v_measure.key);
      v_failed := false;
    exception when query_canceled or others then
      v_value := null;
      v_failed := true;
    end;
    update app.site_measures set value = v_value, measured_at = case when v_failed or v_value is null then measured_at else clock_timestamp() end,
        -- Only one that came before can stop. After a night without visitors nothing has stopped.
        missing_since = case when not v_failed then null when measured_at is not null then coalesce(missing_since, clock_timestamp()) end
      where key = v_measure.key returning * into v_measure;
    if v_value is not null then
      insert into app.site_measure_hours as known (key, hour, highest) values (v_measure.key, date_trunc('hour', clock_timestamp()), v_value) on conflict (key, hour) do update set highest = greatest(known.highest, excluded.highest);
    end if;

    select * into v_alert from app.site_alerts where measure = v_measure.key and ended_at is null and not is_drill for update;
    if v_value >= v_measure.limit_value or v_measure.missing_since <= clock_timestamp() - interval '30 minutes' then
      if v_alert.id is null then
        insert into app.site_alerts (measure, value, limit_value) values (v_measure.key, v_value, v_measure.limit_value) returning * into v_alert;
        update app.site_alerts set told_count = app.tell_about_alert(v_alert, false) where id = v_alert.id;
        v_told := true;
      elsif v_alert.good_since is not null then
        update app.site_alerts set good_since = null where id = v_alert.id;
      end if;
    elsif v_alert.id is not null and not v_failed and (v_value is not null or v_alert.value is null) then
      if v_alert.good_since is null then update app.site_alerts set good_since = clock_timestamp() where id = v_alert.id;
      elsif v_alert.good_since <= clock_timestamp() - interval '10 minutes' then update app.site_alerts set ended_at = v_alert.good_since, version = version + 1 where id = v_alert.id; end if;
    end if;
  end loop;
  update app.site_watch set measured_at = clock_timestamp(), slow_at = case when v_watch.slow_at is null or v_watch.slow_at < clock_timestamp() - interval '15 minutes' then clock_timestamp() else v_watch.slow_at end;
  delete from app.site_minutes where minute < clock_timestamp() - interval '2 hours';
  delete from app.site_measure_hours where hour < clock_timestamp() - interval '25 hours';
  return v_told;
end $$;

-- Once more after half an hour in which nobody looked.
create function app.remind_alerts() returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_alert app.site_alerts;
begin
  for v_alert in select * from app.site_alerts where state = 'open' and reminded_at is null and started_at <= clock_timestamp() - interval '30 minutes' for update skip locked loop
    update app.site_alerts set reminded_at = clock_timestamp() where id = v_alert.id;
    -- What is long over needs no second email.
    if v_alert.started_at > clock_timestamp() - interval '1 day' then perform app.tell_about_alert(v_alert, true); end if;
  end loop;
end $$;

create or replace function app.later_moments() returns table (at timestamptz)
  language sql stable security definer set search_path = ''
  begin atomic
    select at from app.former_moments()
    union all
    select started_at + interval '30 minutes' from app.site_alerts where state = 'open' and reminded_at is null;
  end;

-- ---- What a Super admin sees and does ----

create view app.managed_measures with (security_barrier) as
  select place, key, version, value, limit_value, measured_at,
    (select max(highest) from app.site_measure_hours hours where hours.key = measures.key and hour > clock_timestamp() - interval '24 hours') as highest
  from app.site_measures measures where (select app.holds('admin'));

create view app.managed_alerts with (security_barrier) as
  select id, version, measure, is_drill, state, value, limit_value, started_at, ended_at, told_count, app.staff_name(seen_by) as seen_by, seen_at, note from app.site_alerts where (select app.holds('admin'));

create function app.set_measure_limit(p_key text, p_version integer, p_limit integer, p_reason text, p_proved boolean, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_known app.site_measures;
begin
  perform app.require_super_admin();
  select * into v_known from app.site_measures where key = p_key for update;
  if not found then raise exception 'no such figure' using errcode = 'DS404'; end if;
  if not p_proved then raise exception 'needs proof' using errcode = 'DS401'; end if;
  if v_known.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  update app.site_measures set limit_value = p_limit, version = version + 1 where key = p_key;
  insert into app.audit_events (action, actor_id, record_key, reason, request_id, changes) values ('site.alertLimitChanged', app.current_person(), p_key, p_reason, p_request, jsonb_build_array(jsonb_build_object('field', 'limit', 'before', v_known.limit_value, 'after', p_limit)));
end $$;

create function app.act_on_alert(p_id uuid, p_action text, p_version integer, p_note text, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_alert app.site_alerts;
begin
  perform app.require_super_admin();
  select * into v_alert from app.site_alerts where id = p_id for update;
  if not found then raise exception 'no such alert' using errcode = 'DS404'; end if;
  if v_alert.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  if v_alert.state = 'closed' or p_action = 'see' and v_alert.state = 'seen' then raise exception 'done already' using errcode = 'DS403'; end if;
  update app.site_alerts set version = version + 1, state = case p_action when 'see' then 'seen' else 'closed' end, note = p_note, seen_by = coalesce(seen_by, app.current_person()), seen_at = coalesce(seen_at, clock_timestamp()) where id = p_id;
  insert into app.audit_events (action, actor_id, record_id, record_key, reason, request_id) values (case p_action when 'see' then 'site.alertSeen' else 'site.alertClosed' end, app.current_person(), p_id, v_alert.measure, p_note, p_request);
end $$;

create function app.rehearse_alert(p_measure text, p_request text) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_alert app.site_alerts;
begin
  perform app.require_super_admin();
  insert into app.site_alerts (measure, is_drill, value, limit_value, ended_at) select key, true, limit_value, limit_value, clock_timestamp() from app.site_measures where key = p_measure returning * into v_alert;
  update app.site_alerts set told_count = app.tell_about_alert(v_alert, false) where id = v_alert.id;
  insert into app.audit_events (action, actor_id, record_id, record_key, request_id) values ('site.alertRehearsed', app.current_person(), v_alert.id, p_measure, p_request);
  return v_alert.id;
end $$;

create function app.show_alert_people() returns table (version integer, id uuid, name text, is_told boolean)
  language sql stable security definer set search_path = ''
  begin atomic
    select watch.version, people.id, people.name, people.is_told from app.site_watch watch cross join app.alert_people() people where app.holds('admin') order by people.name, people.id limit 100;
  end;

create function app.choose_alert_people(p_version integer, p_ids uuid[], p_reason text, p_proved boolean, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_known integer;
  v_before uuid[];
begin
  perform app.require_super_admin();
  if not p_proved then raise exception 'needs proof' using errcode = 'DS401'; end if;
  select version into v_known from app.site_watch for update;
  if v_known <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  if exists (select from unnest(p_ids) chosen (id) where not exists (select from app.workspace_access where person_id = chosen.id and workspace = 'admin')) then perform app.refuse_fields(jsonb_build_array(app.field('toldIds', 'INVALID_FORMAT'))); end if;
  v_before := array(select person_id from app.alert_recipients order by person_id);
  delete from app.alert_recipients;
  insert into app.alert_recipients (person_id) select unnest(p_ids);
  update app.site_watch set version = version + 1;
  insert into app.audit_events (action, actor_id, reason, request_id, changes) values ('site.alertPeopleChanged', app.current_person(), p_reason, p_request,
    jsonb_build_array(jsonb_build_object('field', 'toldIds', 'before', to_jsonb(v_before), 'after', to_jsonb(array(select person_id from app.alert_recipients order by person_id)))));
end $$;

-- ---- Rehearsals ----

create table app.drills (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('restore', 'rollback', 'load', 'alert', 'providerOutage', 'support')),
  ran_on date not null,
  has_passed boolean not null,
  minutes_to_return integer check (minutes_to_return between 0 and 10000),
  minutes_of_loss integer check (minutes_of_loss between 0 and 10000),
  learners integer check (learners between 1 and 100000),
  note text not null check (note <> ''),
  -- The version of the site that it was done with.
  release text,
  written_by uuid references identity.users on delete set null,
  created_at timestamptz(3) not null default clock_timestamp(),
  check ((kind in ('restore', 'rollback')) = (minutes_to_return is not null)),
  check ((kind = 'restore') = (minutes_of_loss is not null)),
  check ((kind = 'load') = (learners is not null)),
  -- Decision 16, and the load that was agreed.
  check (not has_passed or coalesce(minutes_to_return, 0) <= 240 and coalesce(minutes_of_loss, 0) <= 60 and coalesce(learners, 50) >= 50)
);
create index on app.drills (created_at desc, id desc);
create index on app.drills (kind, created_at desc);
alter table app.drills enable row level security;
create trigger fixed after update on app.drills for each row execute function app.keep_unchanged('written_by');

create view app.managed_drills with (security_barrier) as
  select id, kind, ran_on::text as ran_on, has_passed, minutes_to_return, minutes_of_loss, learners, note, release, app.staff_name(written_by) as by_name, created_at from app.drills where (select app.holds('admin'));

create function app.add_drill(p_drill jsonb, p_release text, p_request text) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform app.require_super_admin();
  if (p_drill ->> 'ranOn')::date > app.today_in_hong_kong() then perform app.refuse_fields(jsonb_build_array(app.field('ranOn', 'INVALID_FORMAT'))); end if;
  insert into app.drills (kind, ran_on, has_passed, minutes_to_return, minutes_of_loss, learners, note, release, written_by)
    values (p_drill ->> 'kind', (p_drill ->> 'ranOn')::date, (p_drill ->> 'hasPassed')::boolean, (p_drill ->> 'minutesToReturn')::integer, (p_drill ->> 'minutesOfLoss')::integer, (p_drill ->> 'learners')::integer, p_drill ->> 'note', p_release, app.current_person())
    returning id into v_id;
  insert into app.audit_events (action, actor_id, record_id, record_key, request_id) values ('site.drillWritten', app.current_person(), v_id, p_drill ->> 'kind', p_request);
  return v_id;
end $$;

grant select on app.managed_measures, app.managed_alerts, app.managed_drills to dse_request;
grant execute on function app.add_figures, app.measure_site, app.set_measure_limit, app.act_on_alert, app.rehearse_alert, app.show_alert_people, app.choose_alert_people, app.add_drill to dse_request;
grant execute on function app.measure_site, app.remind_alerts to dse_jobs;
