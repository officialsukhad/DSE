-- Who may read, write, approve and publish. docs/contracts/s03-publishing.md has the rules.
-- The views run as the owner of the tables, so each says for itself which rows the current person may see.
-- The functions raise DS401 (confirm it is you), DS403, DS404, DS409, DS422 (with the fields) and DS503.

create function app.holds(p_workspace text) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select exists (
      select from app.workspace_access where person_id = app.current_person() and workspace = p_workspace
    );
  end;

-- ---- What a visitor sees. The same for everyone, whoever asks. ----

-- The newest version of each course that is due and not withdrawn.
create view app.live_courses as
  select courses.id, courses.slug, courses.first_public_at, live.*
  from app.courses courses
  cross join lateral (
    select number, public_from, content, type, subject_key, forms, exam_year, teaching_language, exam_language,
      tutor_ids, bundled_ids, price_cents, currency, card, search_text
    from app.course_versions versions
    where versions.course_id = courses.id and state = 'published' and public_from <= now()
    order by number desc
    limit 1
  ) live
  where not courses.archived and live.number > coalesce(courses.withdrawn_number, 0);

-- The courses of a bundle that visitors cannot see. A bundle inside a bundle counts as missing too.
create function app.missing_courses(p_bundled uuid[]) returns uuid[]
  language sql stable security definer set search_path = ''
  begin atomic
    select coalesce(array_agg(bundled.id order by bundled.position), '{}')
    from unnest(p_bundled) with ordinality as bundled (id, position)
    where not exists (select from app.live_courses live where live.id = bundled.id and live.type <> 'bundle');
  end;

create view app.public_courses with (security_barrier) as
  select * from app.live_courses where type <> 'bundle' or cardinality(app.missing_courses(bundled_ids)) = 0;
grant select on app.public_courses to dse_request;

create view app.live_content as
  select items.id, items.kind, items.slug, items.sort_order, items.version, items.updated_at, items.first_public_at,
    live.number, live.public_from, live.content, live.course_id, live.starts_at, live.closes_at
  from app.content_items items
  cross join lateral (
    select * from app.content_versions versions
    where versions.item_id = items.id and state = 'published' and public_from <= now()
    order by number desc
    limit 1
  ) live
  where not items.archived and live.number > coalesce(items.withdrawn_number, 0);

-- How a person gave permission for their review is for staff only.
create view app.public_content with (security_barrier) as
  select id, kind, slug, sort_order, version, updated_at, first_public_at, number, public_from,
    content - 'permission' as content, course_id, starts_at, closes_at
  from app.live_content
  where kind <> 'batches' or (
    starts_at > now() and exists (select from app.public_courses courses where courses.id = course_id)
  );
grant select on app.public_content to dse_request;

create view app.public_subjects with (security_barrier) as
  select key, name_en, name_zh, hidden, sort_order, case when levels_reviewed then result_levels end as result_levels
  from app.subjects;
grant select on app.public_subjects to dse_request;

-- `open` and `full` come with selling, in S04.
create function app.course_enrolment(p_course uuid) returns text
  language sql stable security definer set search_path = ''
  begin atomic
    select case when count(*) > 0 and max(closes_at) <= now() then 'closed' else 'notOpenYet' end
    from app.live_content where kind = 'batches' and course_id = p_course;
  end;
create function app.batch_enrolment(p_closes_at timestamptz) returns text
  language sql stable
  return case when p_closes_at <= now() then 'closed' else 'notOpenYet' end;
grant execute on function app.missing_courses, app.course_enrolment, app.batch_enrolment, app.course_card, app.folded
  to dse_request;

-- ---- What staff see ----

-- Who may do what, and when. One place decides it, for the buttons and for the action itself.
-- `p_owner` is an owner who is still a tutor. `p_approver` is a Super admin with no part in the course.
create function app.course_action_result(
  p_action text, p_owner boolean, p_approver boolean, p_working text, p_live text, p_archived boolean
) returns text
  language sql immutable
  return case
    when case p_action
      when 'takeBack' then case p_working
        when 'inReview' then not p_owner
        when 'scheduled' then not p_approver
        else not (p_owner or p_approver)
      end
      when 'approve' then not p_approver
      when 'return' then not p_approver
      when 'publish' then not p_approver
      when 'withdraw' then not p_approver
      else not p_owner
    end then 'forbidden'
    when coalesce(case p_action
      when 'submit' then not p_archived and p_working in ('draft', 'returned')
      when 'takeBack' then p_working in ('inReview', 'scheduled')
      when 'approve' then p_working = 'inReview'
      when 'return' then p_working = 'inReview'
      when 'publish' then
        not p_archived and (p_working in ('approved', 'scheduled') or (p_working is null and p_live = 'withdrawn'))
      when 'withdraw' then p_live = 'published'
      when 'archive' then
        not p_archived and p_live is distinct from 'published' and coalesce(p_working, '') not in ('inReview', 'scheduled')
      when 'unarchive' then p_archived
    end, false) then 'ok'
    else 'conflict'
  end;
create function app.course_actions() returns text[]
  language sql immutable
  return array['submit', 'takeBack', 'approve', 'return', 'publish', 'withdraw', 'archive', 'unarchive'];

grant execute on function app.holds, app.course_action_result, app.course_actions to dse_request;

create view app.managed_courses with (security_barrier) as
  select known.*,
    (select jsonb_build_object('first', first_name, 'last', last_name, 'order', name_order) from app.profiles where person_id = known.owner_id) as owner_name,
    -- The working version, or the live one when there is none.
    coalesce(working_content, live_content) as content,
    coalesce(first_public_at <= now(), false) as slug_fixed,
    is_owner and not archived and coalesce(working_state, 'draft') not in ('inReview', 'scheduled') as can_edit,
    array(
      select action from unnest(app.course_actions()) with ordinality as listed (action, position)
      where app.course_action_result(action, is_owner, is_approver, working_state, live_state, archived) = 'ok'
      order by position
    ) as actions
  from (
    select courses.id, courses.owner_id, courses.version, courses.archived, courses.first_public_at, courses.updated_at,
      working.number as working_number,
      case working.state when 'published' then 'scheduled' else working.state end as working_state,
      working.public_from as publish_at,
      working.content as working_content,
      live.number as live_number,
      case when live.number <= courses.withdrawn_number then 'withdrawn' when live.number is not null then 'published' end as live_state,
      case when live.number <= courses.withdrawn_number then courses.withdrawn_at else live.public_from end as live_since,
      live.content as live_content,
      coalesce(courses.owner_id = app.current_person(), false) and (select app.holds('tutor')) as is_owner,
      (select app.holds('admin'))
        and courses.owner_id is distinct from app.current_person()
        and app.current_person() <> all (coalesce(working.editors, '{}') || coalesce(live.editors, '{}')) as is_approver
    from app.courses courses
    left join lateral (
      select * from app.course_versions versions
      where versions.course_id = courses.id and (state <> 'published' or public_from > now())
      order by number desc limit 1
    ) working on true
    left join lateral (
      select * from app.course_versions versions
      where versions.course_id = courses.id and state = 'published' and public_from <= now()
      order by number desc limit 1
    ) live on true
    where (courses.owner_id = (select app.current_person()) and (select app.holds('tutor'))) or (select app.holds('admin'))
  ) known;
grant select on app.managed_courses to dse_request;

create view app.managed_course_events with (security_barrier) as
  select events.id, events.record_id as course_id, events.recorded_at, events.action, events.number, events.note,
    (select jsonb_build_object('first', first_name, 'last', last_name, 'order', name_order) from app.profiles where person_id = events.person_id) as by_name
  from app.publishing_events events
  where exists (select from app.managed_courses courses where courses.id = events.record_id);
grant select on app.managed_course_events to dse_request;

create view app.managed_subjects with (security_barrier) as
  select key, version, name_en, name_zh, result_levels, levels_reviewed, hidden, sort_order
  from app.subjects
  where (select app.holds('admin')) or (select app.holds('tutor'));
grant select on app.managed_subjects to dse_request;

create function app.edits_content() returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select app.holds('content') or app.holds('admin');
  end;

create function app.is_legal_page(p_kind text, p_slug text) returns boolean
  language sql immutable
  return p_kind = 'pages' and p_slug in ('terms', 'privacy', 'refunds', 'community');

create function app.content_action_result(
  p_action text, p_kind text, p_slug text, p_admin boolean, p_working text, p_live text, p_archived boolean, p_ever_public boolean
) returns text
  language sql immutable
  return case
    when p_action in ('publish', 'withdraw') and app.is_legal_page(p_kind, p_slug) and not p_admin then 'forbidden'
    when p_action in ('archive', 'unarchive') and p_kind = 'pages' then 'forbidden'
    -- People accept a fixed version of these two when they register, so a published one could say something else.
    when p_action = 'publish' and p_kind = 'pages' and p_slug in ('terms', 'privacy') then 'unavailable'
    when coalesce(case p_action
      when 'publish' then not p_archived and (p_working is not null or p_live = 'withdrawn')
      when 'withdraw' then p_live = 'published'
      when 'restore' then not p_archived and p_ever_public
      when 'archive' then not p_archived and p_live is distinct from 'published' and p_working is distinct from 'scheduled'
      when 'unarchive' then p_archived
    end, false) then 'ok'
    else 'conflict'
  end;

grant execute on function app.edits_content, app.is_legal_page, app.content_action_result to dse_request;

create view app.managed_content with (security_barrier) as
  select known.*,
    coalesce(working_content, live_content) as content,
    kind in ('articles', 'tutors') and coalesce(first_public_at <= now(), false) as slug_fixed,
    not archived as can_edit,
    array(
      select action from unnest(array['publish', 'withdraw', 'restore', 'archive', 'unarchive']) with ordinality as listed (action, position)
      where app.content_action_result(action, kind, slug, is_admin, working_state, live_state, archived, live_number is not null) = 'ok'
      order by position
    ) as actions
  from (
    select items.id, items.kind, items.slug, items.version, items.archived, items.sort_order, items.first_public_at,
      items.created_at, items.updated_at,
      working.number as working_number,
      case working.state when 'published' then 'scheduled' else working.state end as working_state,
      working.public_from as publish_at,
      working.content as working_content,
      live.number as live_number,
      case when live.number <= items.withdrawn_number then 'withdrawn' when live.number is not null then 'published' end as live_state,
      case when live.number <= items.withdrawn_number then items.withdrawn_at else live.public_from end as live_since,
      live.content as live_content,
      coalesce(working.starts_at, live.starts_at) as starts_at,
      (select app.holds('admin')) as is_admin
    from app.content_items items
    left join lateral (
      select * from app.content_versions versions
      where versions.item_id = items.id and (state <> 'published' or public_from > now())
      order by number desc limit 1
    ) working on true
    left join lateral (
      select * from app.content_versions versions
      where versions.item_id = items.id and state = 'published' and public_from <= now()
      order by number desc limit 1
    ) live on true
    where (select app.edits_content())
  ) known;
grant select on app.managed_content to dse_request;

create view app.managed_content_history with (security_barrier) as
  select versions.item_id, versions.number, versions.public_from, versions.content,
    (select jsonb_build_object('first', first_name, 'last', last_name, 'order', name_order) from app.profiles where person_id = versions.published_by) as by_name
  from app.content_versions versions
  where versions.state = 'published' and versions.public_from <= now() and (select app.edits_content());
grant select on app.managed_content_history to dse_request;

-- ---- Changes ----

create function app.publication_changed() returns void
  language sql security definer set search_path = ''
  begin atomic
    update app.publication set version = version + 1;
  end;

-- What a cached copy must name: the version, and the last time that something changed by itself.
-- The second number is how long until the next such time, in milliseconds. Null when nothing is planned.
create function app.publication_now(out version text, out next_change_ms double precision)
  language sql stable security definer set search_path = ''
  begin atomic
    select publication.version || '.' || coalesce((extract(epoch from past.at) * 1000)::bigint, 0),
      extract(epoch from future.at - now()) * 1000
    from app.publication,
      lateral (select greatest(
        (select max(public_from) from app.course_versions where state = 'published' and public_from <= now()),
        (select max(public_from) from app.content_versions where state = 'published' and public_from <= now()),
        (select max(starts_at) from app.content_versions where state = 'published' and starts_at <= now()),
        (select max(closes_at) from app.content_versions where state = 'published' and closes_at <= now())
      ) as at) past,
      lateral (select least(
        (select min(public_from) from app.course_versions where state = 'published' and public_from > now()),
        (select min(public_from) from app.content_versions where state = 'published' and public_from > now()),
        (select min(starts_at) from app.content_versions where state = 'published' and starts_at > now()),
        (select min(closes_at) from app.content_versions where state = 'published' and closes_at > now())
      ) as at) future;
  end;
grant execute on function app.publication_now to dse_request;

create function app.record_publishing(
  p_area text, p_id uuid, p_key text, p_action text, p_number integer, p_note text, p_request_id text
) returns void
  language plpgsql security definer set search_path = ''
as $$
begin
  insert into app.publishing_events (record_id, action, number, person_id, note)
    values (p_id, p_action, p_number, app.current_person(), p_note);
  insert into app.audit_events (actor_id, action, record_id, record_key, record_number, request_id)
    values (app.current_person(), p_area || '.' || p_action, p_id, p_key, p_number, p_request_id);
end $$;

create function app.refuse_fields(p_fields jsonb) returns void
  language plpgsql
as $$
begin
  if jsonb_array_length(p_fields) > 0 then
    raise exception 'fields to correct' using errcode = 'DS422', detail = p_fields::text;
  end if;
end $$;

create function app.field(p_path text, p_code text) returns jsonb
  language sql immutable
  return jsonb_build_object('path', p_path, 'code', p_code);

-- What the shared schema cannot see: records that are hidden or do not exist.
create function app.course_problems(p_id uuid, p_content jsonb) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    select coalesce(jsonb_agg(app.field(path, 'INVALID_FORMAT')), '[]')
    from (
      select 'subject' as path
        where not exists (select from app.subjects where key = p_content ->> 'subject' and not hidden)
      union all
      select 'tutors.' || position - 1
        from unnest(app.uuid_list(p_content -> 'tutors')) with ordinality as tutor (id, position)
        where not exists (select from app.live_content live where live.id = tutor.id and live.kind = 'tutors')
      union all
      select 'bundledCourses.' || position - 1
        from unnest(app.uuid_list(p_content -> 'bundledCourses')) with ordinality as bundled (id, position)
        where bundled.id = p_id or bundled.id = any (app.missing_courses(array[bundled.id]))
    ) problems;
  end;

create function app.create_course(p_content jsonb) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not app.holds('tutor') then raise exception 'needs a tutor' using errcode = 'DS403'; end if;
  if not exists (select from app.subjects where key = p_content ->> 'subject' and not hidden) then
    perform app.refuse_fields(jsonb_build_array(app.field('subject', 'INVALID_FORMAT')));
  end if;
  insert into app.courses (owner_id) values (app.current_person()) returning id into v_id;
  insert into app.course_versions (course_id, number, content, editors)
    values (v_id, 1, p_content, array[app.current_person()]);
  return v_id;
end $$;

create function app.save_course_draft(p_id uuid, p_version integer, p_content jsonb) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.current_person();
  v_course app.managed_courses;
  v_slug text := p_content ->> 'slug';
  v_parts uuid[];
begin
  perform from app.courses where id = p_id for update;
  select * into v_course from app.managed_courses where id = p_id;
  if not found then raise exception 'no such course' using errcode = 'DS404'; end if;
  if not v_course.is_owner then raise exception 'only the owner edits' using errcode = 'DS403'; end if;
  -- The first reply may have been lost.
  if exists (
    select from app.course_versions
    where course_id = p_id and number = coalesce(v_course.working_number, v_course.live_number)
      and saved_by = v_person and saved_from = p_version and content = p_content
  ) then return; end if;
  if v_course.version <> p_version or not v_course.can_edit then
    raise exception 'changed since, or not editable' using errcode = 'DS409';
  end if;

  if not exists (select from app.subjects where key = p_content ->> 'subject') then
    perform app.refuse_fields(jsonb_build_array(app.field('subject', 'INVALID_FORMAT')));
  end if;
  if v_course.slug_fixed and v_slug is distinct from (select slug from app.courses where id = p_id) then
    perform app.refuse_fields(jsonb_build_array(app.field('slug', 'INVALID_FORMAT')));
  end if;
  v_parts := array(
    select (part ->> 'id')::uuid from jsonb_array_elements(p_content -> 'modules') part
    union all
    select (lesson ->> 'id')::uuid
      from jsonb_array_elements(p_content -> 'modules') part, jsonb_array_elements(part -> 'lessons') lesson
  );
  -- Always in the same order, so that two saves never wait for each other.
  insert into app.course_parts (id, course_id) select id, p_id from unnest(v_parts) id order by id on conflict do nothing;
  if exists (select from app.course_parts where id = any (v_parts) and course_id <> p_id) then
    perform app.refuse_fields(jsonb_build_array(app.field('modules', 'ALREADY_USED')));
  end if;

  if v_course.working_number is null then
    insert into app.course_versions (course_id, number, content, editors, saved_by, saved_from)
      values (p_id, v_course.live_number + 1, p_content, array[v_person], v_person, p_version);
  else
    update app.course_versions set state = 'draft', content = p_content, saved_by = v_person, saved_from = p_version,
        editors = case when v_person = any (editors) then editors else editors || v_person end
      where course_id = p_id and number = v_course.working_number;
  end if;
  begin
    update app.courses set slug = v_slug, version = version + 1, updated_at = now() where id = p_id;
  exception when unique_violation then
    perform app.refuse_fields(jsonb_build_array(app.field('slug', 'ALREADY_USED')));
  end;
end $$;

-- Does one action. The server has already compared the content with the shared schema.
-- `p_proved` says that the person typed their password and second step a moment ago.
create function app.act_on_course(
  p_id uuid, p_action text, p_version integer, p_publish_at timestamptz, p_note text, p_proved boolean, p_request_id text
) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.current_person();
  v_now timestamptz(3) := date_trunc('milliseconds', now());
  v_from timestamptz(3) := greatest(date_trunc('milliseconds', p_publish_at), v_now);
  v_course app.managed_courses;
  v_number integer;
  v_result text;
begin
  perform from app.courses where id = p_id for update;
  select * into v_course from app.managed_courses where id = p_id;
  if not found then raise exception 'no such course' using errcode = 'DS404'; end if;
  v_result := app.course_action_result(
    p_action, v_course.is_owner, v_course.is_approver, v_course.working_state, v_course.live_state, v_course.archived
  );
  if v_result = 'forbidden' then raise exception 'not theirs to do' using errcode = 'DS403'; end if;
  if v_result <> 'ok' or v_course.version <> p_version then
    raise exception 'changed since, or not possible now' using errcode = 'DS409';
  end if;
  if p_action in ('approve', 'publish') and not p_proved then raise exception 'needs proof' using errcode = 'DS401'; end if;

  v_number := case when p_action = 'withdraw' then v_course.live_number
    else coalesce(v_course.working_number, v_course.live_number) end;
  -- A subject, profile or course may have been hidden since the last check.
  if p_action in ('submit', 'approve', 'publish') then perform app.refuse_fields(app.course_problems(p_id, v_course.content)); end if;
  if p_action = 'submit' then
    update app.course_versions set state = 'inReview',
        editors = case when v_person = any (editors) then editors else editors || v_person end
      where course_id = p_id and number = v_number;
  elsif p_action in ('approve', 'return') then
    update app.course_versions set state = case p_action when 'approve' then 'approved' else 'returned' end
      where course_id = p_id and number = v_number;
  elsif p_action = 'takeBack' then
    update app.course_versions set state = case v_course.working_state when 'inReview' then 'draft' else 'approved' end, public_from = null
      where course_id = p_id and number = v_number;
  elsif p_action = 'withdraw' then
    -- Nothing may come back by itself.
    update app.course_versions set state = 'approved', public_from = null
      where course_id = p_id and state = 'published' and public_from > now();
    update app.courses set withdrawn_number = v_number, withdrawn_at = v_now where id = p_id;
  elsif p_action = 'publish' and v_course.working_number is null and v_from > v_now then
    -- The withdrawn version stays hidden until then, so its return is a version of its own.
    v_number := v_course.live_number + 1;
    insert into app.course_versions (course_id, number, state, public_from, content, editors)
      select p_id, v_number, 'published', v_from, content, editors
        from app.course_versions where course_id = p_id and number = v_course.live_number;
  elsif p_action = 'publish' then
    update app.course_versions set state = 'published', public_from = v_from where course_id = p_id and number = v_number;
    if v_course.working_number is null then
      update app.courses set withdrawn_number = null, withdrawn_at = null where id = p_id;
    end if;
  end if;

  update app.courses set version = version + 1, updated_at = now(),
      archived = case p_action when 'archive' then true when 'unarchive' then false else archived end,
      first_public_at = case
        when first_public_at <= now() then first_public_at
        when p_action = 'publish' then v_from
      end
    where id = p_id;
  perform app.record_publishing('course', p_id, null, p_action, v_number, p_note, p_request_id);
  if p_action in ('publish', 'withdraw') or v_course.working_state = 'scheduled' then perform app.publication_changed(); end if;
end $$;

create function app.save_subject(
  p_key text, p_version integer, p_name_en text, p_name_zh text, p_levels text[], p_reviewed boolean, p_hidden boolean,
  p_order integer, p_request_id text
) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_subject app.subjects;
begin
  if not app.holds('admin') then raise exception 'needs a Super admin' using errcode = 'DS403'; end if;
  select * into v_subject from app.subjects where key = p_key for update;
  if not found then raise exception 'no such subject' using errcode = 'DS404'; end if;
  -- The first reply may have been lost.
  if (v_subject.name_en, v_subject.name_zh, v_subject.result_levels, v_subject.levels_reviewed, v_subject.hidden, v_subject.sort_order)
    = (p_name_en, p_name_zh, p_levels, p_reviewed, p_hidden, p_order) then return; end if;
  if v_subject.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  update app.subjects set version = version + 1, name_en = p_name_en, name_zh = p_name_zh, result_levels = p_levels,
      levels_reviewed = p_reviewed, hidden = p_hidden, sort_order = p_order
    where key = p_key;
  insert into app.audit_events (actor_id, action, record_key, record_number, request_id)
    values (app.current_person(), 'subject.changed', p_key, p_version + 1, p_request_id);
  perform app.publication_changed();
end $$;

-- Staff who edit content, or nobody.
create function app.require_content_editor() returns void
  language plpgsql stable security definer set search_path = ''
as $$
begin
  if not app.edits_content() then raise exception 'needs a content editor' using errcode = 'DS403'; end if;
end $$;

-- Changes to the order of one kind take turns.
create function app.lock_order(p_kind text) returns void
  language sql security definer set search_path = ''
  begin atomic
    select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('contentOrder:' || p_kind, 0));
  end;

create function app.last_place(p_kind text) returns integer
  language sql stable security definer set search_path = ''
  begin atomic
    select coalesce(max(sort_order), 0) + 1 from app.content_items where kind = p_kind and not archived;
  end;

create function app.content_problems(p_kind text, p_content jsonb) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    select coalesce(jsonb_agg(app.field(path, code)), '[]')
    from (
      select 'body.' || locale as path, 'REQUIRED' as code
        from unnest(array['en', 'zh-HK']) locale
        where p_kind = 'pages' and p_content ->> 'key' not in ('home', 'announcement')
          and jsonb_array_length(p_content -> 'body' -> locale) = 0
      union all
      select 'enrolmentClosesAt', 'INVALID_FORMAT'
        where p_kind = 'batches'
          and app.utc_time(p_content ->> 'enrolmentClosesAt') > app.utc_time(p_content ->> 'startsAt')
      union all
      select 'courseId', 'INVALID_FORMAT'
        where p_content ->> 'courseId' is not null
          and not exists (select from app.courses where id = (p_content ->> 'courseId')::uuid)
      union all
      select 'subjects.' || position - 1, 'INVALID_FORMAT'
        from unnest(case when p_kind = 'tutors' then app.text_list(p_content -> 'subjects') end) with ordinality as subject (key, position)
        where not exists (select from app.subjects where subjects.key = subject.key)
    ) problems;
  end;

create function app.create_content(p_kind text, p_content jsonb) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform app.require_content_editor();
  if p_kind = 'pages' then raise exception 'the pages are fixed' using errcode = 'DS403'; end if;
  perform app.lock_order(p_kind);
  insert into app.content_items (kind, slug, sort_order) values (p_kind, p_content ->> 'slug', app.last_place(p_kind))
    returning id into v_id;
  insert into app.content_versions (item_id, number, content, saved_by) values (v_id, 1, p_content, app.current_person());
  return v_id;
exception when unique_violation then
  perform app.refuse_fields(jsonb_build_array(app.field('slug', 'ALREADY_USED')));
end $$;

-- Puts this content in the draft of an item, starting one if there is none. The caller holds the lock on the item.
create function app.write_content_draft(p_item app.managed_content, p_content jsonb, p_saved_from integer) returns integer
  language plpgsql security definer set search_path = ''
as $$
declare
  v_number integer := coalesce(p_item.working_number, p_item.live_number + 1);
begin
  insert into app.content_versions (item_id, number, content, saved_by, saved_from)
    values (p_item.id, v_number, p_content, app.current_person(), p_saved_from)
    on conflict (item_id, number) do update set state = 'draft', public_from = null, published_by = null,
      content = excluded.content, saved_by = excluded.saved_by, saved_from = excluded.saved_from;
  update app.content_items set version = version + 1, updated_at = now(),
      slug = case when kind in ('articles', 'tutors') then p_content ->> 'slug' else slug end,
      first_public_at = case when first_public_at <= now() then first_public_at end
    where id = p_item.id;
  if p_item.working_state = 'scheduled' then perform app.publication_changed(); end if;
  return v_number;
exception when unique_violation then
  perform app.refuse_fields(jsonb_build_array(app.field('slug', 'ALREADY_USED')));
end $$;

create function app.save_content_draft(p_kind text, p_id uuid, p_version integer, p_content jsonb) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_item app.managed_content;
begin
  perform app.require_content_editor();
  perform from app.content_items where id = p_id and kind = p_kind for update;
  if not found then raise exception 'no such item' using errcode = 'DS404'; end if;
  select * into v_item from app.managed_content where id = p_id;
  -- The first reply may have been lost.
  if exists (
    select from app.content_versions
    where item_id = p_id and number = coalesce(v_item.working_number, v_item.live_number)
      and saved_by = app.current_person() and saved_from = p_version and content = p_content
  ) then return; end if;
  if v_item.version <> p_version or not v_item.can_edit then
    raise exception 'changed since, or archived' using errcode = 'DS409';
  end if;
  if p_kind = 'pages' and p_content ->> 'key' <> v_item.slug then
    perform app.refuse_fields(jsonb_build_array(app.field('key', 'INVALID_FORMAT')));
  end if;
  if v_item.slug_fixed and p_content ->> 'slug' is distinct from v_item.slug then
    perform app.refuse_fields(jsonb_build_array(app.field('slug', 'INVALID_FORMAT')));
  end if;
  perform app.write_content_draft(v_item, p_content, p_version);
end $$;

-- As `act_on_course`. `p_number` is the version that `restore` copies.
create function app.act_on_content(
  p_kind text, p_id uuid, p_action text, p_version integer, p_publish_at timestamptz, p_note text, p_number integer,
  p_proved boolean, p_request_id text
) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_now timestamptz(3) := date_trunc('milliseconds', now());
  v_from timestamptz(3) := greatest(date_trunc('milliseconds', p_publish_at), v_now);
  v_item app.managed_content;
  v_content jsonb;
  v_number integer;
  v_result text;
begin
  perform app.require_content_editor();
  if p_action = 'unarchive' then perform app.lock_order(p_kind); end if;
  perform from app.content_items where id = p_id and kind = p_kind for update;
  if not found then raise exception 'no such item' using errcode = 'DS404'; end if;
  select * into v_item from app.managed_content where id = p_id;
  v_result := app.content_action_result(
    p_action, p_kind, v_item.slug, v_item.is_admin, v_item.working_state, v_item.live_state, v_item.archived,
    v_item.live_number is not null
  );
  if v_result = 'forbidden' then raise exception 'not theirs to do' using errcode = 'DS403'; end if;
  if v_result = 'unavailable' then raise exception 'not in this release' using errcode = 'DS503'; end if;
  if v_result <> 'ok' or v_item.version <> p_version then
    raise exception 'changed since, or not possible now' using errcode = 'DS409';
  end if;
  if p_action = 'publish' and app.is_legal_page(p_kind, v_item.slug) and not p_proved then
    raise exception 'needs proof' using errcode = 'DS401';
  end if;
  if p_action = 'publish' then perform app.refuse_fields(app.content_problems(p_kind, v_item.content)); end if;

  v_number := case when p_action = 'withdraw' then v_item.live_number else coalesce(v_item.working_number, v_item.live_number) end;
  if p_action = 'restore' then
    select content into v_content from app.content_versions
      where item_id = p_id and number = p_number and state = 'published' and public_from <= now();
    if not found then raise exception 'no such version' using errcode = 'DS404'; end if;
    v_number := app.write_content_draft(v_item, v_content, null);
  else
    if p_action = 'withdraw' then
      update app.content_versions set state = 'draft', public_from = null, published_by = null
        where item_id = p_id and state = 'published' and public_from > now();
      update app.content_items set withdrawn_number = v_number, withdrawn_at = v_now where id = p_id;
    elsif p_action = 'publish' and v_item.working_number is null and v_from > v_now then
      v_number := v_item.live_number + 1;
      insert into app.content_versions (item_id, number, state, public_from, content, published_by)
        values (p_id, v_number, 'published', v_from, v_item.live_content, app.current_person());
    elsif p_action = 'publish' then
      update app.content_versions set state = 'published', public_from = v_from, published_by = app.current_person()
        where item_id = p_id and number = v_number;
      if v_item.working_number is null then
        update app.content_items set withdrawn_number = null, withdrawn_at = null where id = p_id;
      end if;
    end if;
    update app.content_items set version = version + 1, updated_at = now(),
        archived = case p_action when 'archive' then true when 'unarchive' then false else archived end,
        sort_order = case p_action when 'unarchive' then app.last_place(p_kind) else sort_order end,
        first_public_at = case
          when first_public_at <= now() then first_public_at
          when p_action = 'publish' then v_from
        end
      where id = p_id;
  end if;
  perform app.record_publishing('content', p_id, p_kind, p_action, v_number, p_note, p_request_id);
  if p_action in ('publish', 'withdraw') then perform app.publication_changed(); end if;
end $$;

create function app.order_content(p_kind text, p_from uuid[], p_to uuid[], p_request_id text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_now uuid[];
begin
  perform app.require_content_editor();
  perform app.lock_order(p_kind);
  v_now := array(select id from app.content_items where kind = p_kind and not archived order by sort_order, id);
  -- The first reply may have been lost.
  if v_now = p_to then return; end if;
  if v_now <> p_from then raise exception 'changed since' using errcode = 'DS409'; end if;
  update app.content_items items set sort_order = place.position
    from unnest(p_to) with ordinality as place (id, position) where items.id = place.id;
  insert into app.audit_events (actor_id, action, record_key, request_id)
    values (app.current_person(), 'content.ordered', p_kind, p_request_id);
  perform app.publication_changed();
end $$;

grant execute on function app.course_problems, app.content_problems, app.create_course, app.save_course_draft, app.act_on_course, app.save_subject,
  app.create_content, app.save_content_draft, app.act_on_content, app.order_content to dse_request;
