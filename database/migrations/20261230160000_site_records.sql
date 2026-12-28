-- The record of changes as a Super admin reads it, the settings of the site, repairs, and what works.

-- ---- The record of changes ----

create view app.audit_log with (security_barrier) as
  select events.id, events.recorded_at, events.actor_id, app.staff_name(events.actor_id) as actor_name, events.action, events.subject_id, events.record_id, events.reason, events.request_id,
    case
      when events.action ~ '^(account|staff)\.' and events.subject_id is not null or events.record_id is null and events.record_key is null and events.subject_id is not null
        then jsonb_build_object('kind', 'account', 'id', events.subject_id, 'label', app.staff_name(events.subject_id))
      when events.record_id is not null then jsonb_build_object('kind', split_part(events.action, '.', 1), 'id', events.record_id,
        'label', case when events.action like 'course.%' then app.course_title(events.record_id) ->> app.own_language() else events.record_key end)
      when events.record_key is not null then jsonb_build_object('kind', split_part(events.action, '.', 1), 'id', events.record_key, 'label', null)
      when events.invitation_id is not null then jsonb_build_object('kind', 'invitation', 'id', events.invitation_id, 'label', null)
    end as about,
    case when events.workspaces_before is null and events.workspaces_after is null then '[]'
      else jsonb_build_array(jsonb_build_object('field', 'workspaces', 'before', array_to_string(events.workspaces_before, ', '), 'after', array_to_string(events.workspaces_after, ', '))) end
      || coalesce(events.changes, '[]') as changes
  from app.audit_events events where (select app.holds('admin'));
create index on app.audit_events (recorded_at);
create index on app.audit_events (action, id);

-- ---- Settings of the site ----

create view app.managed_settings with (security_barrier) as
  select version, support_from, support_to, holidays, community_open, game_open, maintenance from app.site_settings where (select app.holds('admin'));

create function app.save_settings(p_version integer, p_settings jsonb, p_proved boolean, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_old app.site_settings;
  v_new app.site_settings;
begin
  perform app.require_super_admin();
  select * into v_old from app.site_settings for update;
  -- The first reply may have been lost.
  if v_old.version = p_version + 1 and (v_old.support_from, v_old.support_to, v_old.holidays, v_old.community_open, v_old.game_open, v_old.maintenance) = (
    p_settings ->> 'supportFrom', p_settings ->> 'supportTo', array(select value::date from jsonb_array_elements_text(p_settings -> 'holidays') order by 1),
    (p_settings ->> 'communityOpen')::boolean, (p_settings ->> 'gameOpen')::boolean, p_settings -> 'maintenance'
  ) then return; end if;
  if v_old.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  if not p_proved then raise exception 'needs proof' using errcode = 'DS401'; end if;
  update app.site_settings set version = version + 1, support_from = p_settings ->> 'supportFrom', support_to = p_settings ->> 'supportTo',
      holidays = array(select value::date from jsonb_array_elements_text(p_settings -> 'holidays') order by 1),
      community_open = (p_settings ->> 'communityOpen')::boolean, game_open = (p_settings ->> 'gameOpen')::boolean, maintenance = p_settings -> 'maintenance'
    returning * into v_new;
  perform app.publication_changed();
  insert into app.audit_events (action, actor_id, request_id, changes)
    select 'site.settingsChanged', app.current_person(), p_request, jsonb_agg(jsonb_build_object('field', field, 'before', before, 'after', after) order by place) from (values
      (1, 'supportFrom', v_old.support_from, v_new.support_from), (2, 'supportTo', v_old.support_to, v_new.support_to),
      (3, 'holidays', array_to_string(v_old.holidays, ', '), array_to_string(v_new.holidays, ', ')),
      (4, 'communityOpen', v_old.community_open::text, v_new.community_open::text), (5, 'gameOpen', v_old.game_open::text, v_new.game_open::text),
      (6, 'maintenance', v_old.maintenance ->> 'state', v_new.maintenance ->> 'state')
    ) fields (place, field, before, after) where before is distinct from after;
end $$;

-- While it is true, the server refuses writes. Every write asks, so it is one row by its key.
create function app.is_read_only() returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select maintenance ->> 'state' = 'readOnly' from app.site_settings;
  end;

-- ---- What works ----

create table app.integration_checks (
  key text primary key check (key in ('database', 'files', 'fileChecker', 'video', 'email', 'queue', 'cache', 'payments', 'ai')),
  checked_at timestamptz(3) not null,
  worked boolean not null,
  last_worked_at timestamptz(3)
);
alter table app.integration_checks enable row level security;

create function app.keep_check(p_key text, p_worked boolean) returns void
  language sql security definer set search_path = ''
  begin atomic
    insert into app.integration_checks as known (key, checked_at, worked, last_worked_at) values (p_key, clock_timestamp(), p_worked, case when p_worked then clock_timestamp() end)
      on conflict (key) do update set checked_at = excluded.checked_at, worked = excluded.worked, last_worked_at = coalesce(excluded.last_worked_at, known.last_worked_at);
  end;

create function app.save_check(p_key text, p_worked boolean) returns void
  language plpgsql security definer set search_path = ''
as $$
begin
  perform app.require_super_admin();
  perform app.keep_check(p_key, p_worked);
end $$;

-- For the jobs: which of these were not tried for so long. Taking them says that they are being tried.
create function app.take_checks(p_keys text[], p_age interval) returns text[]
  language plpgsql security definer set search_path = ''
as $$
declare
  v_due text[];
begin
  perform pg_advisory_xact_lock(hashtextextended('integrationChecks', 0));
  select array_agg(key) into v_due from unnest(p_keys) key
    where not exists (select from app.integration_checks known where known.key = key.key and known.checked_at > clock_timestamp() - p_age);
  update app.integration_checks set checked_at = clock_timestamp() where key = any (v_due);
  return coalesce(v_due, '{}');
end $$;

create view app.managed_integrations with (security_barrier) as
  select keys.key, checks.checked_at, checks.worked, checks.last_worked_at,
    case keys.key
      when 'email' then (select count(*)::integer from app.outbox where done_at is null and set_aside_at is null)
      when 'video' then (select count(*)::integer from app.videos where state = 'processing' and not archived)
      when 'files' then (select count(*)::integer from app.files where state = 'checking')
      else 0 end as waiting,
    case keys.key
      when 'email' then (select count(*)::integer from app.outbox where set_aside_at is not null)
      when 'video' then (select count(*)::integer from app.videos where state = 'failed' and not archived)
      else 0 end as failed
  from unnest(array['database', 'files', 'fileChecker', 'video', 'email', 'queue', 'cache', 'payments', 'ai']) keys (key)
  left join app.integration_checks checks on checks.key = keys.key where (select app.holds('admin'));

-- For anyone. It says only whether each thing worked at its last check.
create function app.site_status() returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    select jsonb_build_object('maintenance', maintenance,
      'checkedAt', (select app.iso(min(checked_at)) from app.integration_checks),
      'checks', (select coalesce(jsonb_object_agg(key, worked), '{}') from app.integration_checks)) from app.site_settings;
  end;

grant select on app.audit_log, app.managed_settings, app.managed_integrations to dse_request;
grant execute on function app.save_settings, app.is_read_only, app.save_check, app.site_status to dse_request;
grant execute on function app.take_checks, app.keep_check to dse_jobs;
