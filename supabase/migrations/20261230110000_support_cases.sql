-- What Support needs around a ticket: its queue, when the first answer is due, handing it over, asking a colleague
-- elsewhere, and how the student rated it. The ticket and its rules stay as they are, and share one version with this.

-- ---- Opening hours ----

-- When Support is there, on each weekday that is not a holiday.
create function app.opening_times(p_from timestamptz, p_until timestamptz) returns table (opens timestamptz, closes timestamptz)
  language sql stable security definer set search_path = ''
  begin atomic
    select (days.day::date + settings.support_from::time) at time zone 'Asia/Hong_Kong', (days.day::date + settings.support_to::time) at time zone 'Asia/Hong_Kong'
    from app.site_settings settings,
      generate_series(app.day_in_hong_kong(p_from)::timestamp, app.day_in_hong_kong(p_until)::timestamp, interval '1 day') days (day)
    where extract(isodow from days.day) < 6 and not days.day::date = any (settings.holidays);
  end;

create function app.open_minutes(p_from timestamptz, p_until timestamptz) returns integer
  language sql stable security definer set search_path = ''
  begin atomic
    select coalesce(floor(sum(extract(epoch from least(closes, p_until) - greatest(opens, p_from))) / 60), 0)::integer
    from app.opening_times(p_from, p_until) where closes > p_from and opens < p_until;
  end;

create function app.after_open_minutes(p_from timestamptz, p_minutes integer) returns timestamptz
  language sql stable security definer set search_path = ''
  begin atomic
    select closes - (total - p_minutes * interval '1 minute') from (
      select closes, sum(closes - greatest(opens, p_from)) over (order by opens) as total
      from app.opening_times(p_from, p_from + interval '150 days') where closes > p_from
    ) times where total >= p_minutes * interval '1 minute' order by closes limit 1;
  end;

-- For anyone: the hours, and the next two times that Support is there. A copy of this is kept for some minutes.
create function app.support_hours() returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    select jsonb_build_object('from', support_from, 'to', support_to, 'next', (
      select coalesce(jsonb_agg(jsonb_build_array(app.iso(opens), app.iso(closes)) order by opens), '[]') from (
        select * from app.opening_times(now(), now() + interval '150 days') where closes > now() order by opens limit 2
      ) times
    )) from app.site_settings;
  end;

-- ---- Cases ----

create table app.ticket_cases (
  ticket_id uuid primary key references app.tickets on delete cascade,
  queue text not null check (queue in ('general', 'payments', 'access', 'technical', 'community')),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  answer_by timestamptz(3) not null,
  first_answered_at timestamptz(3),
  stars integer check (stars between 1 and 5),
  comment text check (char_length(comment) between 1 and 1000),
  rated_at timestamptz(3),
  check ((stars is null) = (rated_at is null)),
  check (stars is not null or comment is null)
);
create index on app.ticket_cases (rated_at) where rated_at is not null;
alter table app.ticket_cases enable row level security;

-- When a ticket was closed and opened again, for the report.
create table app.ticket_events (
  id bigint primary key generated always as identity,
  ticket_id uuid not null references app.tickets on delete cascade,
  kind text not null check (kind in ('closed', 'reopened')),
  at timestamptz(3) not null default clock_timestamp()
);
create index on app.ticket_events (ticket_id, at);
create index on app.ticket_events (kind, at);
alter table app.ticket_events enable row level security;

create function app.minutes_to_answer(p_priority text) returns integer
  language sql immutable
  return case p_priority when 'urgent' then 120 else 480 end;
create function app.queue_of_topic(p_topic text) returns text
  language sql immutable
  return case p_topic when 'payment' then 'payments' when 'refund' then 'payments' when 'access' then 'access' else 'general' end;

insert into app.ticket_cases (ticket_id, queue, answer_by, first_answered_at)
  select id, app.queue_of_topic(topic), app.after_open_minutes(created_at, 480),
    (select min(sent_at) from app.ticket_messages where ticket_id = tickets.id and sender = 'support')
  from app.tickets;
insert into app.ticket_events (ticket_id, kind, at) select id, 'closed', updated_at from app.tickets where state = 'closed';

create function app.add_ticket_case() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  insert into app.ticket_cases (ticket_id, queue, answer_by) values (new.id, app.queue_of_topic(new.topic), app.after_open_minutes(new.created_at, 480));
  return null;
end $$;
create trigger has_case after insert on app.tickets for each row execute function app.add_ticket_case();

create function app.keep_first_answer() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  update app.ticket_cases set first_answered_at = new.sent_at where ticket_id = new.ticket_id and first_answered_at is null;
  return null;
end $$;
create trigger first_answer after insert on app.ticket_messages for each row when (new.sender = 'support') execute function app.keep_first_answer();

-- ---- Asking elsewhere ----

create table app.ticket_escalations (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1 check (version > 0),
  ticket_id uuid not null references app.tickets on delete cascade,
  target text not null check (target in ('finance', 'tutor', 'admin')),
  course_id uuid references app.courses,
  question text not null check (char_length(question) between 1 and 2000),
  asked_at timestamptz(3) not null default clock_timestamp(),
  answer text check (char_length(answer) between 1 and 2000),
  answered_at timestamptz(3),
  -- Support took it back, or the ticket was closed.
  ended_at timestamptz(3),
  check ((target = 'tutor') = (course_id is not null)),
  check ((answer is null) = (answered_at is null)),
  check (answered_at is null or ended_at is null)
);
create unique index on app.ticket_escalations (ticket_id) where answered_at is null and ended_at is null;
create index on app.ticket_escalations (ticket_id, asked_at desc);
create index on app.ticket_escalations (asked_at, id) where ended_at is null;
alter table app.ticket_escalations enable row level security;

create function app.keep_ticket_events() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  insert into app.ticket_events (ticket_id, kind) values (new.id, case new.state when 'closed' then 'closed' else 'reopened' end);
  if new.state = 'closed' then
    update app.ticket_escalations set ended_at = clock_timestamp(), version = version + 1 where ticket_id = new.id and answered_at is null and ended_at is null;
  end if;
  return null;
end $$;
create trigger events after update of state on app.tickets for each row
  when ((old.state = 'closed') <> (new.state = 'closed')) execute function app.keep_ticket_events();

-- Whether this person is one of those a question was sent to. Nobody answers about their own ticket.
create function app.is_asked(p_target text, p_course uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select app.holds('admin') or case p_target when 'finance' then app.holds('finance') when 'tutor' then app.teaches(p_course) else false end;
  end;

create function app.asked_course(p_course uuid) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    select jsonb_build_object('id', course_id, 'title', content -> 'title') from app.course_versions
    where course_id = p_course and number = coalesce(app.seen_version(p_course), app.working_version(p_course)) and app.is_asked('tutor', p_course);
  end;

create view app.my_escalations with (security_barrier) as
  select escalations.id, escalations.version, escalations.target as "to", case when answered_at is null then 'waiting' else 'answered' end as state,
    question, answer, asked_at,
    case when target <> 'tutor' and orders.id is not null then jsonb_build_object('id', orders.id, 'number', orders.number) end as "order",
    app.asked_course(course_id) as course
  from app.ticket_escalations escalations join app.tickets on tickets.id = escalations.ticket_id left join app.orders on orders.id = tickets.order_id
  where ended_at is null and tickets.person_id <> (select app.current_person()) and app.is_asked(target, course_id);

-- ---- What staff see ----

-- The name of someone who works here, for a colleague in Support.
create function app.colleague_name(p_person uuid) returns text
  language sql stable security definer set search_path = ''
  begin atomic
    select coalesce(app.shown_name(p_person), '–') where app.handles_tickets() and exists (select from app.staff_members where person_id = p_person);
  end;

create view app.managed_cases with (security_barrier) as
  select tickets.id as ticket_id, tickets.version, tickets.number, tickets.subject, tickets.state, tickets.updated_at, tickets.waiting_since,
    cases.queue, cases.priority, case when first_answered_at is null and tickets.state <> 'closed' then answer_by end as answer_by,
    first_answered_at is null and tickets.state <> 'closed' and answer_by < now() as is_late,
    tickets.assignee_id,
    case when tickets.assignee_id is not null then jsonb_build_object('personId', tickets.assignee_id, 'name', coalesce(app.colleague_name(tickets.assignee_id), '–')) end as assignee,
    exists (select from app.ticket_escalations asked where asked.ticket_id = tickets.id and answered_at is null and ended_at is null) as is_escalated,
    tickets.person_id = (select app.current_person()) as is_own
  from app.tickets join app.ticket_cases cases on cases.ticket_id = tickets.id
  where (select app.handles_tickets());

-- What only a colleague sees, not someone who is also the student.
create function app.ticket_case_details(p_ticket uuid, out escalation jsonb, out feedback jsonb, out can_assign boolean, out can_escalate boolean)
  language sql stable security definer set search_path = ''
  begin atomic
    select (
        select jsonb_build_object('id', id, 'to', target, 'state', case when answered_at is null then 'waiting' else 'answered' end, 'question', question, 'answer', answer,
          'askedAt', app.iso(asked_at), 'answeredAt', app.iso(answered_at))
        from app.ticket_escalations where ticket_id = tickets.id and ended_at is null order by asked_at desc, id limit 1
      ),
      (select jsonb_build_object('stars', stars, 'comment', comment) from app.ticket_cases where ticket_id = tickets.id and stars is not null),
      tickets.state <> 'closed',
      app.has_taken(tickets.id) and not exists (select from app.ticket_escalations where ticket_id = tickets.id and answered_at is null and ended_at is null)
    from app.tickets where id = p_ticket and app.handles_tickets() and person_id <> app.current_person();
  end;

create view app.support_staff with (security_barrier) as
  select people.person_id, coalesce(app.colleague_name(people.person_id), '–') as name,
    (select count(*)::integer from app.tickets where assignee_id = people.person_id) as open_tickets
  from (select distinct person_id from app.workspace_access where workspace in ('support', 'admin')) people
  where (select app.handles_tickets());

-- ---- What staff do ----

-- The history of a ticket is kept as private notes, in both languages.
create function app.case_word(p_word text) returns jsonb
  language sql immutable
  return '{
    "general": ["general", "一般"], "payments": ["payments", "付款"], "access": ["access", "課程權限"], "technical": ["technical", "技術"], "community": ["community", "社群"],
    "low": ["low", "低"], "normal": ["normal", "一般"], "high": ["high", "高"], "urgent": ["urgent", "緊急"],
    "finance": ["Finance", "財務"], "tutor": ["the tutor", "導師"], "admin": ["a Super admin", "超級管理員"]
  }'::jsonb -> p_word;

create function app.note_case(p_ticket uuid, p_action text, p_note text, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
begin
  insert into app.ticket_messages (ticket_id, sender, person_id, body) values (p_ticket, 'note', app.current_person(), p_note);
  update app.tickets set version = version + 1 where id = p_ticket;
  insert into app.audit_events (action, actor_id, subject_id, record_id, request_id)
    select 'ticket.' || p_action, app.current_person(), person_id, id, p_request from app.tickets where id = p_ticket;
end $$;

create function app.act_on_case(p_ticket uuid, p_version integer, p_action text, p_details jsonb, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_ticket app.tickets;
  v_case app.ticket_cases;
  v_details record;
  v_person uuid := (p_details ->> 'personId')::uuid;
  v_course uuid := (p_details ->> 'courseId')::uuid;
  v_to text := p_details ->> 'to';
begin
  perform app.lock_ticket(p_ticket);
  select * into v_ticket from app.tickets where id = p_ticket;
  select * into v_case from app.ticket_cases where ticket_id = p_ticket;
  if v_ticket.version <> p_version then raise exception 'changed meanwhile' using errcode = 'DS409'; end if;
  select * into v_details from app.ticket_case_details(p_ticket);
  -- Nobody handles their own, and a closed one is opened first.
  if v_details.can_assign is not true then raise exception 'not possible' using errcode = 'DS403'; end if;
  if p_action = 'assign' then
    if v_person = v_ticket.person_id or not exists (select from app.workspace_access where person_id = v_person and workspace in ('support', 'admin')) then
      perform app.refuse_fields(jsonb_build_array(app.field('personId', 'INVALID_FORMAT')));
    end if;
    if v_person = v_ticket.assignee_id then return; end if;
    update app.tickets set assignee_id = v_person where id = p_ticket;
    perform app.note_case(p_ticket, 'assigned', case when v_ticket.assignee_id is null
      then format(E'Given to %1$s.\n已交給 %1$s。', coalesce(app.shown_name(v_person), '–'))
      else format(E'From %1$s to %2$s.\n由 %1$s 轉交 %2$s。', coalesce(app.shown_name(v_ticket.assignee_id), '–'), coalesce(app.shown_name(v_person), '–')) end, p_request);
  elsif p_action = 'sort' then
    if (v_case.queue, v_case.priority) = (p_details ->> 'queue', p_details ->> 'priority') then return; end if;
    update app.ticket_cases set queue = p_details ->> 'queue', priority = p_details ->> 'priority',
        answer_by = app.after_open_minutes(v_ticket.created_at, app.minutes_to_answer(p_details ->> 'priority'))
      where ticket_id = p_ticket;
    perform app.note_case(p_ticket, 'sorted', format(E'Queue: %s. Priority: %s.\n類別：%s。優先次序：%s。', app.case_word(p_details ->> 'queue') ->> 0, app.case_word(p_details ->> 'priority') ->> 0,
      app.case_word(p_details ->> 'queue') ->> 1, app.case_word(p_details ->> 'priority') ->> 1), p_request);
  elsif p_action = 'escalate' then
    if not v_details.can_escalate then raise exception 'not possible' using errcode = 'DS403'; end if;
    if (v_to = 'tutor') <> (v_course is not null) or (v_course is not null and not exists (select from app.courses where id = v_course)) then
      perform app.refuse_fields(jsonb_build_array(app.field('courseId', case when v_course is null then 'REQUIRED' else 'INVALID_FORMAT' end)));
    end if;
    insert into app.ticket_escalations (ticket_id, target, course_id, question) values (p_ticket, v_to, v_course, p_details ->> 'question');
    perform app.note_case(p_ticket, 'escalated', format(E'Asked %s / 已詢問%s\n%s', app.case_word(v_to) ->> 0, app.case_word(v_to) ->> 1, p_details ->> 'question'), p_request);
  else
    update app.ticket_escalations set ended_at = clock_timestamp(), version = version + 1
      where ticket_id = p_ticket and answered_at is null and ended_at is null and app.has_taken(p_ticket);
    if not found then raise exception 'nothing to take back' using errcode = 'DS403'; end if;
    perform app.note_case(p_ticket, 'takenBack', E'The question was taken back.\n已收回問題。', p_request);
  end if;
end $$;

create function app.answer_escalation(p_escalation uuid, p_version integer, p_answer text, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_ticket uuid;
  v_asked app.ticket_escalations;
begin
  select escalations.ticket_id into v_ticket from app.my_escalations mine join app.ticket_escalations escalations on escalations.id = mine.id where mine.id = p_escalation;
  if v_ticket is null then raise exception 'no such question' using errcode = 'DS404'; end if;
  -- The ticket first, as everything else does.
  perform from app.tickets where id = v_ticket for update;
  select * into v_asked from app.ticket_escalations where id = p_escalation for update;
  if v_asked.ended_at is not null then raise exception 'taken back' using errcode = 'DS404'; end if;
  if v_asked.version <> p_version then raise exception 'changed meanwhile' using errcode = 'DS409'; end if;
  if v_asked.answered_at is not null then raise exception 'answered' using errcode = 'DS403'; end if;
  update app.ticket_escalations set answer = p_answer, answered_at = clock_timestamp(), version = version + 1 where id = p_escalation;
  perform app.note_case(v_ticket, 'escalationAnswered', format(E'Answer from %s / %s的回覆\n%s', app.case_word(v_asked.target) ->> 0, app.case_word(v_asked.target) ->> 1, p_answer), p_request);
end $$;

-- By the student, after an answer. The first one stays open to change for 14 days.
create function app.rate_ticket(p_ticket uuid, p_stars integer, p_comment text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_rated timestamptz;
begin
  perform app.lock_own_ticket(p_ticket);
  select rated_at into v_rated from app.ticket_cases where ticket_id = p_ticket for update;
  if v_rated < clock_timestamp() - interval '14 days' or not exists (select from app.tickets where id = p_ticket and state in ('answered', 'closed')) then
    raise exception 'not now' using errcode = 'DS403';
  end if;
  update app.ticket_cases set stars = p_stars, comment = p_comment, rated_at = coalesce(rated_at, clock_timestamp()) where ticket_id = p_ticket;
end $$;

create or replace view app.my_tickets with (security_barrier) as
  select tickets.id, tickets.number, subject, topic, tickets.state, tickets.created_at, tickets.updated_at, order_id,
    orders.number as order_number, case when cases.stars is not null then jsonb_build_object('stars', cases.stars, 'comment', cases.comment) end as feedback
  from app.tickets left join app.orders on orders.id = tickets.order_id left join app.ticket_cases cases on cases.ticket_id = tickets.id
  where tickets.person_id = (select app.current_person());

-- ---- Texts to start a reply from ----

create table app.reply_templates (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1 check (version > 0),
  name text not null check (char_length(name) between 1 and 100),
  queue text check (queue in ('general', 'payments', 'access', 'technical', 'community')),
  words jsonb not null,
  archived boolean not null default false,
  created_at timestamptz(3) not null default clock_timestamp()
);
alter table app.reply_templates enable row level security;

create view app.managed_templates with (security_barrier) as
  select id, version, name, queue, words as text, archived, created_at from app.reply_templates where (select app.handles_tickets());

create function app.save_template(p_template uuid, p_version integer, p_content jsonb) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not app.handles_tickets() then raise exception 'not allowed' using errcode = 'DS403'; end if;
  if p_template is null then
    insert into app.reply_templates (name, queue, words) values (p_content ->> 'name', p_content ->> 'queue', p_content -> 'text') returning id into v_id;
    return v_id;
  end if;
  perform from app.reply_templates where id = p_template for update;
  if not found then raise exception 'no such text' using errcode = 'DS404'; end if;
  update app.reply_templates set version = version + 1, name = p_content ->> 'name', queue = p_content ->> 'queue', words = p_content -> 'text', archived = (p_content ->> 'archived')::boolean
    where id = p_template and version = p_version returning id into v_id;
  if v_id is null then raise exception 'changed meanwhile' using errcode = 'DS409'; end if;
  return v_id;
end $$;

-- ---- The report ----

-- Counts only, and nothing about a person. The times are of the tickets opened, and closed, in these days.
create function app.support_report(p_from date, p_to date) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    with opened as (
      select tickets.id, cases.queue, tickets.created_at, cases.first_answered_at, cases.answer_by, tickets.state
      from app.tickets join app.ticket_cases cases on cases.ticket_id = tickets.id
      where tickets.created_at >= app.start_of_day(p_from) and tickets.created_at < app.start_of_day(p_to + 1)
    ), events as (
      select kind, ticket_id, at from app.ticket_events where at >= app.start_of_day(p_from) and at < app.start_of_day(p_to + 1)
    ), waiting as (
      select cases.queue, cases.first_answered_at is null and cases.answer_by < now() as is_late
      from app.tickets join app.ticket_cases cases on cases.ticket_id = tickets.id where tickets.state = 'open'
    ), due as (
      select count(*) as count, count(*) filter (where first_answered_at <= answer_by) as in_time from opened
      where first_answered_at is not null or (answer_by < now() and state <> 'closed')
    )
    select jsonb_build_object(
      'opened', (select count(*) from opened),
      'closed', (select count(*) from events where kind = 'closed'),
      'reopened', (select count(*) from events where kind = 'reopened'),
      'waiting', (select count(*) from waiting),
      'late', (select count(*) from waiting where is_late),
      'firstAnswerMinutes', (select percentile_disc(0.5) within group (order by app.open_minutes(created_at, first_answered_at)) from opened where first_answered_at is not null),
      'closingMinutes', (
        select percentile_disc(0.5) within group (order by app.open_minutes(tickets.created_at, last.at))
        from (select ticket_id, max(at) as at from events where kind = 'closed' group by ticket_id) last join app.tickets on tickets.id = last.ticket_id
      ),
      'answeredInTime', (select app.share(in_time, count, count, 10) from due),
      'stars', (
        select jsonb_build_object('average', round(avg(stars), 2), 'count', count(*)) from app.ticket_cases
        where rated_at >= app.start_of_day(p_from) and rated_at < app.start_of_day(p_to + 1)
      ),
      'queues', (
        select jsonb_agg(jsonb_build_object('queue', queue, 'opened', (select count(*) from opened where opened.queue = queues.queue),
          'waiting', (select count(*) from waiting where waiting.queue = queues.queue)) order by place)
        from unnest(array['general', 'payments', 'access', 'technical', 'community']) with ordinality queues (queue, place)
      )
    ) where app.handles_tickets();
  end;

grant execute on function app.support_hours, app.is_asked, app.asked_course, app.colleague_name, app.ticket_case_details, app.act_on_case, app.answer_escalation, app.rate_ticket, app.save_template, app.support_report to dse_request;
grant select on app.my_escalations, app.managed_cases, app.support_staff, app.managed_templates to dse_request;
