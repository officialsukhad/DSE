-- S08: JUPAS programmes. They belong to a release of reviewed data, and students see only a published one.
-- A student's grades and choices are their own. No function for staff returns them.

create table app.programmes (
  release_id uuid not null references app.data_releases on delete cascade,
  code text not null check (code ~ '^JS[0-9]{4}$'),
  revision integer not null default 1 check (revision > 0),
  -- In the shape of the shared contract, without code and revision.
  content jsonb not null check (jsonb_typeof(content) = 'object'),
  primary key (release_id, code)
);
alter table app.programmes enable row level security;

create table app.jupas_plans (
  person_id uuid primary key references identity.users on delete restrict,
  version integer not null default 1 check (version > 0),
  scenarios jsonb not null check (jsonb_typeof(scenarios) = 'array'),
  -- Codes, in the student's order.
  choices text[] not null check (cardinality(choices) <= 20),
  checklist text[] not null
);
alter table app.jupas_plans enable row level security;

create or replace function app.copy_release(p_from uuid, p_to uuid) returns void
  language sql security definer set search_path = ''
  begin atomic
    update app.data_releases set items = earlier.items from app.data_releases earlier
      where data_releases.id = p_to and earlier.id = p_from and earlier.kind = 'examDates';
    insert into app.programmes (release_id, code, content) select p_to, code, content from app.programmes where release_id = p_from;
  end;
create or replace function app.is_release_empty(p_id uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select case kind when 'jupas' then not exists (select from app.programmes where release_id = p_id) else items = '[]' end
    from app.data_releases where id = p_id;
  end;

create function app.programme_words(p_code text, p_content jsonb) returns text
  language sql immutable security definer set search_path = ''
  return app.search_words(concat_ws(' ', p_code, p_content -> 'title' ->> 'en', p_content -> 'title' ->> 'zh-HK', p_content -> 'institution' ->> 'en',
    p_content -> 'institution' ->> 'zh-HK'));

-- Those of the student's own year, or else of the newest year that is published.
create function app.shown_jupas_release() returns uuid
  language sql stable security definer set search_path = ''
  begin atomic
    select id from app.data_releases where kind = 'jupas' and state = 'published' and app.current_person() is not null
    order by year is not distinct from (select (settings ->> 'examYear')::integer from app.study_plans where person_id = app.current_person()) desc, year desc limit 1;
  end;

create view app.published_programmes with (security_barrier) as
  select code, content, substr(code, 3)::integer as place, app.programme_words(code, content) as words,
    exists (select from app.jupas_plans plans where plans.person_id = (select app.current_person()) and programmes.code = any (plans.choices)) as is_saved
  from app.programmes where release_id = (select app.shown_jupas_release());

create view app.managed_programmes with (security_barrier) as
  select release_id, code, revision, content, substr(code, 3)::integer as place, app.programme_words(code, content) as words
  from app.programmes where (select app.holds('content') or app.holds('admin'));

-- Revision 0 adds one.
create function app.save_programme(p_release uuid, p_code text, p_revision integer, p_content jsonb) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_old app.programmes;
begin
  perform app.lock_release_draft('jupas', p_release, null);
  select * into v_old from app.programmes where release_id = p_release and code = p_code;
  if v_old.revision = p_revision + 1 and v_old.content = p_content then return; end if;
  if coalesce(v_old.revision, 0) <> p_revision then raise exception 'changed since' using errcode = 'DS409'; end if;
  perform app.check_source(p_content -> 'source');
  insert into app.programmes (release_id, code, content) values (p_release, p_code, p_content)
    on conflict (release_id, code) do update set revision = programmes.revision + 1, content = excluded.content;
  update app.data_releases set updated_at = clock_timestamp() where id = p_release;
end $$;

-- One that is gone already was removed by the same request before.
create function app.remove_programme(p_release uuid, p_code text, p_revision integer) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_revision integer;
begin
  perform app.lock_release_draft('jupas', p_release, null);
  select revision into v_revision from app.programmes where release_id = p_release and code = p_code;
  if not found then return; end if;
  if v_revision <> p_revision then raise exception 'changed since' using errcode = 'DS409'; end if;
  delete from app.programmes where release_id = p_release and code = p_code;
  update app.data_releases set updated_at = clock_timestamp() where id = p_release;
end $$;

create view app.my_jupas_plan with (security_barrier) as
  select version, scenarios, choices, checklist from app.jupas_plans where person_id = (select app.current_person());

-- A programme that left the data since stays in the list until the student removes it.
create function app.save_jupas_plan(p_version integer, p_scenarios jsonb, p_choices text[], p_checklist text[]) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.current_person();
  v_old app.jupas_plans;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('jupas:' || v_person, 0));
  select * into v_old from app.jupas_plans where person_id = v_person;
  if v_old.version = p_version + 1 and (v_old.scenarios, v_old.choices, v_old.checklist) = (p_scenarios, p_choices, p_checklist) then return; end if;
  if coalesce(v_old.version, 0) <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  perform app.refuse_fields(coalesce((
    select jsonb_agg(app.field('choices.' || place - 1, 'INVALID_FORMAT')) from unnest(p_choices) with ordinality as chosen (code, place)
    where chosen.code not in (select code from app.programmes where release_id = app.shown_jupas_release()) and not chosen.code = any (coalesce(v_old.choices, '{}'))
  ), '[]'));
  insert into app.jupas_plans (person_id, scenarios, choices, checklist) values (v_person, p_scenarios, p_choices, p_checklist)
    on conflict (person_id) do update set version = jupas_plans.version + 1, scenarios = excluded.scenarios, choices = excluded.choices, checklist = excluded.checklist;
end $$;

grant select on app.published_programmes, app.managed_programmes, app.my_jupas_plan to dse_request;
grant execute on function app.shown_jupas_release, app.programme_words, app.save_programme, app.remove_programme, app.save_jupas_plan to dse_request;
