-- What a person chose about their account and about what they are told, announcements, and how emails go out.

-- ---- What a person chose ----

create table app.preferences (
  person_id uuid primary key references identity.users on delete cascade,
  version integer not null default 1 check (version > 0),
  avatar text not null,
  exam_year integer check (exam_year between 2000 and 2100),
  form text check (form in ('s4', 's5', 's6', 'repeater', 'privateCandidate')),
  subjects text[] not null default '{}' check (cardinality(subjects) <= 8),
  display jsonb not null
);
alter table app.preferences enable row level security;

create function app.save_preferences(p_version integer, p_content jsonb) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.current_person();
  v_old app.preferences;
  v_wrong jsonb;
  v_new app.preferences := jsonb_populate_record(null::app.preferences, jsonb_build_object('person_id', v_person, 'version', p_version + 1, 'avatar', p_content -> 'avatar',
    'exam_year', p_content -> 'academic' -> 'examYear', 'form', p_content -> 'academic' -> 'form', 'subjects', p_content -> 'academic' -> 'subjects', 'display', p_content -> 'display'));
begin
  if v_person is null then raise exception 'nobody' using errcode = 'DS403'; end if;
  perform from identity.users where id = v_person for update;
  select * into v_old from app.preferences where person_id = v_person;
  -- The first reply may have been lost.
  if v_old = v_new then return; end if;
  if coalesce(v_old.version, 0) <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  if not app.holds('student') and (v_new.exam_year is not null or v_new.form is not null or cardinality(v_new.subjects) > 0) then
    perform app.refuse_fields(jsonb_build_array(app.field('academic', 'INVALID_FORMAT')));
  end if;
  select jsonb_agg(app.field('academic.subjects.' || named.place - 1, 'INVALID_FORMAT') order by named.place) into v_wrong
    from unnest(v_new.subjects) with ordinality named (key, place) where not exists (select from app.subjects where subjects.key = named.key);
  if v_wrong is not null then perform app.refuse_fields(v_wrong); end if;
  delete from app.preferences where person_id = v_person;
  insert into app.preferences select v_new.*;
end $$;

create view app.my_preferences with (security_barrier) as
  select version, avatar, exam_year, form, subjects, display from app.preferences where person_id = (select app.current_person());

-- Only what differs from the start is in `groups`: an object for each group, with `onSite` and `byEmail`.
create table app.notice_preferences (
  person_id uuid primary key references identity.users on delete cascade,
  version integer not null default 1 check (version > 0),
  groups jsonb not null check (jsonb_typeof(groups) = 'object'),
  quiet_from text check (quiet_from ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  quiet_to text check (quiet_to ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  check (num_nulls(quiet_from, quiet_to) in (0, 2) and quiet_from <> quiet_to)
);
alter table app.notice_preferences enable row level security;

-- The newest answer counts. Someone who never answered did not agree.
create function app.agreed_to_marketing(p_person uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select coalesce((select given from app.consents where person_id = p_person and kind = 'marketing' order by recorded_at desc, id desc limit 1), false);
  end;

-- Whether a group of notices reaches this person on the site, or by email. At the start all of them do on the site, and
-- only announcements by email.
create function app.wants(p_person uuid, p_group text, p_way text) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select case p_group when 'marketing' then app.agreed_to_marketing(p_person) else coalesce(
      (select (groups -> p_group ->> p_way)::boolean from app.notice_preferences where person_id = p_person), p_way = 'onSite' or p_group = 'announcements'
    ) end;
  end;

create function app.my_notice_groups() returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    select jsonb_agg(jsonb_build_object('group', names.name, 'onSite', app.wants(app.current_person(), names.name, 'onSite'),
        'byEmail', names.can_email and app.wants(app.current_person(), names.name, 'byEmail'), 'canEmail', names.can_email) order by names.place)
      from (values (1, 'learning', false), (2, 'community', true), (3, 'announcements', true), (4, 'reminders', true), (5, 'marketing', true)) names (place, name, can_email);
  end;

create view app.my_notice_preferences with (security_barrier) as
  select coalesce(saved.version, 0) as version, saved.quiet_from, saved.quiet_to, app.my_notice_groups() as groups
  from (select app.current_person() as id) me left join app.notice_preferences saved on saved.person_id = me.id where me.id is not null;

create function app.save_notice_preferences(p_version integer, p_groups jsonb, p_from text, p_to text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid := app.current_person();
  v_old app.notice_preferences;
  v_groups jsonb;
begin
  if v_person is null then raise exception 'nobody' using errcode = 'DS403'; end if;
  perform from identity.users where id = v_person for update;
  select * into v_old from app.notice_preferences where person_id = v_person;
  v_groups := coalesce(v_old.groups, '{}') || p_groups;
  if v_old.version = p_version + 1 and (v_old.groups, v_old.quiet_from, v_old.quiet_to) is not distinct from (v_groups, p_from, p_to) then return; end if;
  if coalesce(v_old.version, 0) <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  insert into app.notice_preferences (person_id, version, groups, quiet_from, quiet_to) values (v_person, p_version + 1, v_groups, p_from, p_to)
    on conflict (person_id) do update set version = excluded.version, groups = excluded.groups, quiet_from = excluded.quiet_from, quiet_to = excluded.quiet_to;
end $$;

-- When the quiet hours that this person is in now end. Null outside them.
create function app.quiet_until(p_person uuid) returns timestamptz
  language sql stable security definer set search_path = ''
  begin atomic
    select min(spans.ends) from (
      select (days.day + quiet_from::time) at time zone 'Asia/Hong_Kong' as starts,
        (days.day + quiet_to::time + case when quiet_to < quiet_from then interval '1 day' else interval '0' end) at time zone 'Asia/Hong_Kong' as ends
      from app.notice_preferences cross join (values (app.today_in_hong_kong()), (app.today_in_hong_kong() - 1)) days (day)
      where person_id = p_person and quiet_from is not null
    ) spans where clock_timestamp() >= spans.starts and clock_timestamp() < spans.ends;
  end;

-- ---- Announcements ----

create table app.announcements (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1 check (version > 0),
  title jsonb not null,
  words jsonb not null,
  audience jsonb not null,
  target jsonb not null,
  is_marketing boolean not null,
  also_email boolean not null,
  state text not null default 'draft' check (state in ('draft', 'scheduled', 'sent', 'withdrawn')),
  send_at timestamptz(3),
  sent_at timestamptz(3),
  author_id uuid references identity.users on delete set null,
  created_at timestamptz(3) not null default clock_timestamp(),
  saved_by uuid,
  saved_from integer,
  check ((state = 'scheduled') = (send_at is not null)),
  check ((state in ('sent', 'withdrawn')) = (sent_at is not null))
);
create index on app.announcements (created_at desc, id desc);
create index on app.announcements (send_at) where state = 'scheduled';
alter table app.announcements enable row level security;

alter table app.notifications
  -- Turned off on the site. It is there only because of its email.
  add column is_hidden boolean not null default false;
create index on app.notifications ((detail ->> 'announcementId')) where kind = 'announcement';

-- What a person can turn off. Everything else always comes.
create function app.notice_group(p_kind text, p_detail jsonb) returns text
  language sql stable security definer set search_path = ''
  begin atomic
    select case
      when p_kind in ('documentUpdated', 'resultCorrected', 'certificateReady') then 'learning'
      when p_kind = 'threadReply' then 'community'
      when p_kind in ('planToday', 'planWeek') then 'reminders'
      when p_kind = 'announcement' then (select case when is_marketing then 'marketing' else 'announcements' end from app.announcements where id = (p_detail ->> 'announcementId')::uuid)
    end;
  end;

create function app.goes_by_email(p_kind text, p_detail jsonb, p_person uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select case p_kind
      when 'threadReply' then app.wants(p_person, 'community', 'byEmail')
      when 'planToday' then app.wants(p_person, 'reminders', 'byEmail') when 'planWeek' then app.wants(p_person, 'reminders', 'byEmail')
      when 'announcement' then (select also_email and app.wants(p_person, case when is_marketing then 'marketing' else 'announcements' end, 'byEmail')
        from app.announcements where id = (p_detail ->> 'announcementId')::uuid)
      when 'policyChange' then true when 'dataRequestAnswered' then true else false end;
  end;

create function app.keep_wanted_notice() returns trigger
  language plpgsql security definer set search_path = ''
as $$
declare
  v_group text := app.notice_group(new.kind, new.detail);
begin
  if v_group is null or app.wants(new.person_id, v_group, 'onSite') then return new; end if;
  if not app.goes_by_email(new.kind, new.detail, new.person_id) then return null; end if;
  new.is_hidden := true;
  return new;
end $$;
create trigger wanted before insert on app.notifications for each row execute function app.keep_wanted_notice();

-- ---- Emails ----

alter table app.outbox
  drop constraint outbox_kind_check,
  -- It waits for the end of someone's quiet hours.
  add column held boolean not null default false,
  -- It was never sent, because nobody wanted it any more.
  add column was_unwanted boolean not null default false,
  add constraint outbox_kind_check check (
    case
      when kind in ('orderPaid', 'paymentReview') then payment_id is not null and num_nonnulls(refund_id, notification_id, message_id) = 0
      when kind in ('refundPaid', 'refundRefused') then payment_id is not null and refund_id is not null and num_nonnulls(notification_id, message_id) = 0
      when kind in ('ticketReply', 'enrolmentOpen', 'announcement', 'policyChange', 'dataRequestAnswered', 'communityReply', 'planToday', 'planWeek')
        then notification_id is not null and num_nonnulls(payment_id, refund_id, message_id) = 0
      when kind = 'parentCall' then message_id is not null and num_nonnulls(payment_id, refund_id, notification_id) = 0
      else false
    end
  );
create index on app.outbox (created_at desc, id desc);

create function app.send_notice_email() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  if app.goes_by_email(new.kind, new.detail, new.person_id) then
    insert into app.outbox (kind, notification_id) values (case new.kind when 'threadReply' then 'communityReply' else new.kind end, new.id);
  end if;
  return null;
end $$;
create trigger emailed after insert on app.notifications for each row
  when (new.kind in ('threadReply', 'announcement', 'policyChange', 'dataRequestAnswered', 'planToday', 'planWeek')) execute function app.send_notice_email();

-- Asked again just before it goes out, because hours can lie between.
create function app.is_email_wanted(p_job app.outbox) returns boolean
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
      else true end;
  end;

-- What a person did, money and tickets never wait.
create function app.email_waits_until(p_job app.outbox) returns timestamptz
  language sql stable security definer set search_path = ''
  begin atomic
    select app.quiet_until(notices.person_id) from app.notifications notices
      where notices.id = p_job.notification_id and p_job.kind in ('enrolmentOpen', 'announcement', 'policyChange', 'dataRequestAnswered', 'communityReply', 'planToday', 'planWeek');
  end;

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
      order by kind in ('enrolmentOpen', 'announcement', 'policyChange', 'planToday', 'planWeek'), due_at, id limit 1 for update skip locked;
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
    when v_job.kind = 'enrolmentOpen' then (
      select jsonb_build_object('to', users.email, 'language', users.language, 'content', jsonb_build_object(
        'kind', v_job.kind, 'slug', courses.slug, 'title', courses.content -> 'title' ->> users.language
      ))
      from app.notifications notices join identity.users on users.id = notices.person_id
      join app.public_courses courses on courses.id = notices.course_id
      where notices.id = v_job.notification_id
    )
    when v_job.kind in ('announcement', 'policyChange', 'dataRequestAnswered', 'communityReply', 'planToday', 'planWeek') then (
      select jsonb_build_object('to', users.email, 'language', users.language, 'content', jsonb_build_object('kind', v_job.kind) || case v_job.kind
        when 'announcement' then (select jsonb_build_object('announcementId', id, 'title', title ->> users.language, 'isMarketing', is_marketing) from app.announcements where id = (notices.detail ->> 'announcementId')::uuid)
        when 'communityReply' then jsonb_build_object('threadId', notices.detail ->> 'threadId')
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

create view app.email_deliveries with (security_barrier) as
  select outbox.id, case outbox.kind when 'paymentReview' then 'orderUnderReview' else outbox.kind end as kind,
    case when outbox.was_unwanted then 'notWanted' when outbox.done_at is not null then 'sent' when outbox.set_aside_at is not null then 'failed' when outbox.held then 'held' else 'waiting' end as state,
    outbox.created_at, case when not outbox.was_unwanted then outbox.done_at end as sent_at, outbox.attempts,
    coalesce(notices.person_id, orders.person_id, tickets.person_id) as person_id
  from app.outbox
  left join app.notifications notices on notices.id = outbox.notification_id
  left join app.payments on payments.id = outbox.payment_id left join app.orders on orders.id = payments.order_id
  left join app.ticket_messages messages on messages.id = outbox.message_id left join app.tickets on tickets.id = messages.ticket_id
  where (select app.holds('admin'));

-- ---- Writing and sending announcements ----

-- A page that a visitor can open now, or no page.
create function app.is_public_target(p_target jsonb) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select case p_target ->> 'kind'
      when 'course' then exists (select from app.public_courses where slug = p_target ->> 'slug')
      when 'article' then exists (select from app.public_content where kind = 'articles' and slug = p_target ->> 'slug')
      when 'catalogue' then p_target ->> 'subject' is null or exists (select from app.subjects where key = p_target ->> 'subject' and not hidden)
      when 'dailyGame' then (select game_open from app.site_settings) else true end;
  end;

-- Super admins see all, Marketing all but those for staff and for one course, and a tutor their own.
create function app.handles_announcement(p_author uuid, p_audience jsonb) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select app.holds('admin') or p_author = app.current_person() and (app.holds('tutor') or app.holds('marketing')) or app.holds('marketing') and p_audience ->> 'kind' = 'students';
  end;

-- Everyone whom it would reach now.
create function app.announcement_people(p_audience jsonb, p_marketing boolean) returns table (person_id uuid)
  language sql stable security definer set search_path = ''
  begin atomic
    select people.person_id from (
      select access.person_id from app.course_access access where p_audience ->> 'kind' = 'course' and access.course_id = (p_audience ->> 'courseId')::uuid
        and app.access_state(access.starts_at, access.ends_at, access.withdrawn_at) in ('active', 'upcoming')
      union
      select held.person_id from app.workspace_access held where p_audience ->> 'kind' = 'students' and held.workspace = 'student'
        or p_audience ->> 'kind' = 'staff' and held.workspace in (select jsonb_array_elements_text(p_audience -> 'workspaces'))
    ) people
    where not exists (select from app.learner_states states where states.person_id = people.person_id and states.blocked_at is not null)
      and (not p_marketing or app.agreed_to_marketing(people.person_id));
  end;

create function app.check_announcement(p_content jsonb) returns void
  language plpgsql stable security definer set search_path = ''
as $$
declare
  v_audience jsonb := p_content -> 'audience';
begin
  if v_audience ->> 'kind' = 'course' and not (app.teaches((v_audience ->> 'courseId')::uuid) or app.holds('admin') and exists (select from app.courses where id = (v_audience ->> 'courseId')::uuid)) then
    perform app.refuse_fields(jsonb_build_array(app.field('audience.courseId', 'INVALID_FORMAT')));
  end if;
  if v_audience ->> 'kind' = 'students' and not (app.holds('admin') or app.holds('marketing')) or v_audience ->> 'kind' = 'staff' and not app.holds('admin') then
    perform app.refuse_fields(jsonb_build_array(app.field('audience', 'INVALID_FORMAT')));
  end if;
end $$;

create function app.create_announcement(p_content jsonb, p_request text) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not (app.holds('admin') or app.holds('marketing') or app.holds('tutor')) then raise exception 'not allowed' using errcode = 'DS403'; end if;
  perform app.check_announcement(p_content);
  insert into app.announcements (title, words, audience, target, is_marketing, also_email, author_id)
    values (p_content -> 'title', p_content -> 'words', p_content -> 'audience', p_content -> 'target', (p_content ->> 'isMarketing')::boolean, (p_content ->> 'alsoEmail')::boolean, app.current_person())
    returning id into v_id;
  insert into app.audit_events (action, actor_id, record_id, request_id) values ('campaign.announcementCreated', app.current_person(), v_id, p_request);
  return v_id;
end $$;

create function app.lock_announcement(p_id uuid) returns app.announcements
  language plpgsql security definer set search_path = ''
as $$
declare
  v_known app.announcements;
begin
  select * into v_known from app.announcements where id = p_id for update;
  if not found or not app.handles_announcement(v_known.author_id, v_known.audience) then raise exception 'no such announcement' using errcode = 'DS404'; end if;
  return v_known;
end $$;

create function app.save_announcement(p_id uuid, p_version integer, p_content jsonb, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_known app.announcements := app.lock_announcement(p_id);
begin
  if v_known.saved_by = app.current_person() and v_known.saved_from = p_version and v_known.version = p_version + 1
    and (v_known.title, v_known.words, v_known.audience, v_known.target, v_known.is_marketing, v_known.also_email)
      = (p_content -> 'title', p_content -> 'words', p_content -> 'audience', p_content -> 'target', (p_content ->> 'isMarketing')::boolean, (p_content ->> 'alsoEmail')::boolean) then return; end if;
  if v_known.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  if v_known.state <> 'draft' then raise exception 'only a draft changes' using errcode = 'DS403'; end if;
  perform app.check_announcement(p_content);
  update app.announcements set version = version + 1, title = p_content -> 'title', words = p_content -> 'words', audience = p_content -> 'audience', target = p_content -> 'target',
      is_marketing = (p_content ->> 'isMarketing')::boolean, also_email = (p_content ->> 'alsoEmail')::boolean, saved_by = app.current_person(), saved_from = p_version where id = p_id;
  insert into app.audit_events (action, actor_id, record_id, request_id) values ('campaign.announcementChanged', app.current_person(), p_id, p_request);
end $$;

-- Tells everyone once. The state goes first, because what a person wants is asked through it.
create function app.deliver_announcement(p_id uuid) returns void
  language sql security definer set search_path = ''
  begin atomic
    update app.announcements set state = 'sent', send_at = null, sent_at = clock_timestamp(), version = version + 1 where id = p_id;
    insert into app.notifications (person_id, kind, detail, cause_id)
      select people.person_id, 'announcement', jsonb_build_object('announcementId', p_id), p_id
      from app.announcements cross join lateral app.announcement_people(announcements.audience, announcements.is_marketing) people where announcements.id = p_id
      on conflict do nothing;
  end;

create function app.announcement_actions(p_state text) returns text[]
  language sql immutable
  return case p_state when 'draft' then array['send', 'schedule'] when 'scheduled' then array['send', 'withdraw'] when 'sent' then array['withdraw'] else '{}'::text[] end;

-- `p_room` is how many emails of this kind the site can send in a day.
create function app.act_on_announcement(p_id uuid, p_action text, p_version integer, p_at timestamptz, p_room integer, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_known app.announcements := app.lock_announcement(p_id);
begin
  if v_known.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  if not p_action = any (app.announcement_actions(v_known.state)) then raise exception 'not now' using errcode = 'DS403'; end if;
  if p_action = 'withdraw' then
    -- One that nobody saw goes back to its author. The emails of the other that still wait are not sent.
    if v_known.state = 'scheduled' then update app.announcements set state = 'draft', send_at = null, version = version + 1 where id = p_id;
    else update app.announcements set state = 'withdrawn', version = version + 1 where id = p_id; end if;
  else
    perform app.check_announcement(jsonb_build_object('audience', v_known.audience));
    if not app.is_public_target(v_known.target) then perform app.refuse_fields(jsonb_build_array(app.field('target', 'INVALID_FORMAT'))); end if;
    if v_known.also_email and (select count(*) from app.announcement_people(v_known.audience, v_known.is_marketing) people
        where app.wants(people.person_id, case when v_known.is_marketing then 'marketing' else 'announcements' end, 'byEmail')) > p_room then
      perform app.refuse_fields(jsonb_build_array(app.field('alsoEmail', 'INVALID_FORMAT')));
    end if;
    if p_action = 'send' then perform app.deliver_announcement(p_id);
    else
      if p_at <= clock_timestamp() then perform app.refuse_fields(jsonb_build_array(app.field('sendAt', 'INVALID_FORMAT'))); end if;
      update app.announcements set state = 'scheduled', send_at = p_at, version = version + 1 where id = p_id;
    end if;
  end if;
  insert into app.audit_events (action, actor_id, record_id, request_id)
    values (case p_action when 'send' then 'campaign.announcementSent' when 'schedule' then 'campaign.announcementScheduled' else 'campaign.announcementWithdrawn' end, app.current_person(), p_id, p_request);
end $$;

-- For the jobs. One whose author no longer has the course goes back to being a draft.
create function app.send_announcements() returns integer
  language plpgsql security definer set search_path = ''
as $$
declare
  v_due app.announcements;
  v_count integer := 0;
begin
  for v_due in select * from app.announcements where state = 'scheduled' and send_at <= clock_timestamp() order by send_at for update skip locked loop
    if exists (select from app.workspace_access where person_id = v_due.author_id and workspace in ('admin', 'marketing'))
      or v_due.audience ->> 'kind' = 'course' and exists (select from app.courses where id = (v_due.audience ->> 'courseId')::uuid and owner_id = v_due.author_id) then
      perform app.deliver_announcement(v_due.id);
      v_count := v_count + 1;
    else
      update app.announcements set state = 'draft', send_at = null, version = version + 1 where id = v_due.id;
    end if;
  end loop;
  return v_count;
end $$;

-- As before, and each scheduled announcement.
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
    select send_at from app.announcements where state = 'scheduled';
  end;

create function app.announcement_counts(p_id uuid) returns table (reaches integer, read integer)
  language sql stable security definer set search_path = ''
  begin atomic
    select case when known.state in ('draft', 'scheduled') then (select count(*)::integer from app.announcement_people(known.audience, known.is_marketing))
        else (select count(*)::integer from app.notifications where kind = 'announcement' and detail ->> 'announcementId' = p_id::text) end,
      (select count(*)::integer from app.notifications where kind = 'announcement' and detail ->> 'announcementId' = p_id::text and read_at is not null)
    from app.announcements known where known.id = p_id and app.handles_announcement(known.author_id, known.audience);
  end;

create view app.managed_announcements with (security_barrier) as
  select known.id, known.version, known.title, known.words, known.audience, known.target, known.is_marketing, known.also_email, known.state, known.send_at, known.sent_at, known.created_at,
    counts.reaches, counts.read, coalesce(app.staff_name(known.author_id), '–') as by_name, app.announcement_actions(known.state) as actions
  from app.announcements known cross join lateral app.announcement_counts(known.id) counts
  where app.handles_announcement(known.author_id, known.audience);

-- For those whom it was sent to. Opening it counts as reading the notice.
create function app.open_announcement(p_id uuid) returns jsonb
  language plpgsql security definer set search_path = ''
as $$
declare
  v_known app.announcements;
begin
  update app.notifications set read_at = coalesce(read_at, clock_timestamp())
    where kind = 'announcement' and detail ->> 'announcementId' = p_id::text and person_id = app.current_person();
  if not found then return null; end if;
  select * into v_known from app.announcements where id = p_id and state = 'sent';
  if not found then return null; end if;
  return jsonb_build_object('title', v_known.title, 'words', v_known.words, 'byName', coalesce(app.shown_name(v_known.author_id), '–'), 'at', app.iso(v_known.sent_at),
    'courseTitle', case v_known.audience ->> 'kind' when 'course' then app.course_title((v_known.audience ->> 'courseId')::uuid) end,
    'target', case when app.is_public_target(v_known.target) then v_known.target else '{"kind": "none"}' end);
end $$;

create or replace view app.my_notifications with (security_barrier) as
  select notices.id, notices.created_at, notices.read_at, notices.kind, notices.order_id, orders.number as order_number,
    notices.ticket_id, tickets.number as ticket_number, courses.slug,
    case
      when notices.document_id is not null then (
        select content -> 'title' from app.item_versions where item_id = notices.document_id and number = notices.document_number
      )
      when notices.attempt_id is not null then attempts.title
      when notices.kind = 'threadReply' then jsonb_build_object('en', followed.title, 'zh-HK', followed.title)
      when notices.kind = 'announcement' then (select title from app.announcements where id = (notices.detail ->> 'announcementId')::uuid)
      when notices.detail is not null then notices.detail -> 'title'
      -- The name that visitors saw last, also when the course is hidden now.
      else (
        select versions.content -> 'title' from app.course_versions versions
        where versions.course_id = notices.course_id and versions.state = 'published' and versions.public_from <= now()
        order by versions.number desc limit 1
      )
    end as title,
    notices.document_id, notices.attempt_id, notices.detail
  from app.notifications notices
  left join app.orders on orders.id = notices.order_id
  left join app.tickets on tickets.id = notices.ticket_id
  left join app.courses on courses.id = notices.course_id
  left join app.attempts on attempts.id = notices.attempt_id
  left join lateral (select title from app.my_threads where notices.kind = 'threadReply' and id = (notices.detail ->> 'threadId')::uuid) followed on true
  where notices.person_id = (select app.current_person()) and not notices.is_hidden and (notices.kind <> 'threadReply' or followed.title is not null)
    and (notices.kind <> 'announcement' or exists (select from app.announcements where id = (notices.detail ->> 'announcementId')::uuid and state = 'sent'));


grant select on app.my_preferences, app.my_notice_preferences, app.email_deliveries, app.managed_announcements to dse_request;
grant execute on function app.save_preferences, app.save_notice_preferences, app.my_notice_groups, app.handles_announcement, app.announcement_counts, app.announcement_actions, app.create_announcement, app.save_announcement,
  app.act_on_announcement, app.open_announcement to dse_request;
grant execute on function app.send_announcements to dse_jobs;
