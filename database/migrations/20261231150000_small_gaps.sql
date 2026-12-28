-- The version before still works with this.
-- Small gaps that joining S08 to S13 showed: what stands in the way of a deletion, giving up paid access, who placed an order or wrote a
-- ticket, and requests about personal data that nobody has to keep any more.

-- ---- Deleting an account ----

-- Null for requests from before. Other functions take a whole row of this table, so a column with a default cannot join it.
alter table app.data_requests add column gives_up_access boolean, add check (kind = 'deletion' or gives_up_access is not true);

drop function app.open_data_request(text, text, boolean);
create function app.open_data_request(p_kind text, p_message text, p_proved boolean, p_gives_up boolean default false) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  if app.current_person() is null then raise exception 'nobody' using errcode = 'DS403'; end if;
  if not p_proved then raise exception 'needs proof' using errcode = 'DS401'; end if;
  insert into app.data_requests (person_id, kind, message, gives_up_access) values (app.current_person(), p_kind, p_message, p_gives_up) returning id into v_id;
  return v_id;
exception when unique_violation then
  raise exception 'one is open' using errcode = 'DS409';
end $$;

create function app.deletion_blockers(p_person uuid) returns text[]
  language sql stable security definer set search_path = ''
  begin atomic
    select coalesce(array_agg(why order by place), '{}') from (values
      (1, 'staffAccess', exists (select from app.workspace_access where person_id = p_person and workspace <> 'student')),
      (2, 'ownsCourse', exists (select from app.courses where owner_id = p_person)),
      (3, 'openOrder', exists (select from app.orders where person_id = p_person and state in ('awaitingPayment', 'underReview'))),
      (4, 'openRefund', exists (select from app.refunds join app.orders on orders.id = refunds.order_id where orders.person_id = p_person and refunds.ended_at is null)),
      (5, 'paymentInReview', exists (select from app.payments join app.orders on orders.id = payments.order_id where orders.person_id = p_person and payments.review_reason is not null and payments.review_ended_at is null)),
      (6, 'openDispute', exists (select from app.disputes join app.payments on payments.id = disputes.payment_id join app.orders on orders.id = payments.order_id where orders.person_id = p_person and disputes.outcome is null)),
      -- Whoever gives it up says so, and staff end the access first. That is a change of access with a reason.
      (7, 'paidAccess', exists (select from app.course_access where person_id = p_person and source <> 'staff' and withdrawn_at is null and ends_at > clock_timestamp()))
    ) things (place, why, is_there) where is_there;
  end;
create or replace function app.blocks_deletion(p_person uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select cardinality(app.deletion_blockers(p_person)) > 0;
  end;

-- As before, with both.
drop function app.show_data_requests(uuid);
create function app.show_data_requests(p_id uuid) returns table (
  id uuid, number text, version integer, person_id uuid, person_name text, person_email text, kind text, state text, message text, created_at timestamptz, answer_by text, assignee text, answer text,
  copy_ready_at timestamptz, copy_ends_at timestamptz, groups jsonb, actions text[], gives_up_access boolean, blocked_by text[]
)
  language sql stable security definer set search_path = ''
  begin atomic
    select known.id, known.number, known.version, known.person_id, app.shown_name(known.person_id), case when users.email not like 'deleted-%@account.invalid' then users.email end, known.kind, known.state, known.message, known.created_at,
      (app.day_in_hong_kong(known.created_at) + 40)::text, app.shown_name(known.assignee_id), known.answer,
      case when known.copy_ends_at > clock_timestamp() then known.copy_ready_at end, case when known.copy_ends_at > clock_timestamp() then known.copy_ends_at end,
      case when known.kind = 'deletion' and p_id is not null then app.data_groups(known.person_id) else '[]' end, app.data_request_actions(known), coalesce(known.gives_up_access, false),
      case when known.kind = 'deletion' and p_id is not null and known.state in ('open', 'inWork') then app.deletion_blockers(known.person_id) else '{}' end
    from app.data_requests known join identity.users on users.id = known.person_id where (p_id is null or known.id = p_id) and app.holds('admin');
  end;

-- ---- The student of a ticket ----

create or replace view app.managed_ticket_context with (security_barrier) as
  select tickets.id as ticket_id, profiles.first_name, profiles.last_name, profiles.name_order, users.email,
    (select jsonb_build_object('number', orders.number, 'state', app.order_state(orders.state, orders.held_until), 'createdAt', orders.created_at,
        'titles', (select jsonb_agg(jsonb_build_object('en', lines.title_en, 'zh-HK', lines.title_zh) order by lines.position) from app.order_lines lines where lines.order_id = orders.id),
        'currency', orders.currency, 'totalCents', orders.total_cents,
        'refundedCents', (select coalesce(sum(parts.amount_cents), 0) from app.refund_lines parts join app.refunds on refunds.id = parts.refund_id where refunds.order_id = orders.id and refunds.state = 'refunded'))
      from app.orders where orders.id = tickets.order_id) as "order",
    coalesce((select jsonb_agg(jsonb_build_object(
        'title', case when courses.line_id is null then app.course_title(access.course_id) else jsonb_build_object('en', courses.title_en, 'zh-HK', courses.title_zh) end,
        'state', app.access_state(access.starts_at, access.ends_at, access.withdrawn_at), 'startsAt', access.starts_at, 'endsAt', access.ends_at) order by access.starts_at desc, access.id)
      from app.course_access access left join app.order_courses courses on courses.line_id = access.line_id and courses.course_id = access.course_id where access.person_id = tickets.person_id), '[]') as access,
    tickets.person_id
  from app.tickets join identity.users on users.id = tickets.person_id join app.profiles on profiles.person_id = tickets.person_id where app.has_taken(tickets.id);

-- ---- The yearly list ----

-- As before, and requests about personal data that ended 4 years ago, which is how long a refused one has to stay.
create or replace function app.retention_items(p_kind text, p_id uuid) returns table (id uuid, kind text, label text, last_used_at timestamptz, records integer)
  language sql stable security definer set search_path = '' set jit = off
  begin atomic
    with old as (select clock_timestamp() - interval '1 year' as moment), found as (
      select users.id, 'account' as kind, users.email as label, uses.at, 1 as records from identity.users cross join old cross join lateral (select app.last_use(users.id) as at) uses
        where users.created_at < old.moment and uses.at < old.moment and exists (select from app.profiles where person_id = users.id) and not exists (select from app.workspace_access where person_id = users.id and workspace <> 'student')
      union all select invitations.id, 'endedInvitation', invitations.email, least(invitations.ended_at, invitations.expires_at), 1 from app.staff_invitations invitations, old where least(invitations.ended_at, invitations.expires_at) < old.moment
      union all select tickets.id, 'closedTicket', tickets.number, tickets.updated_at, (select count(*)::integer from app.ticket_messages where ticket_id = tickets.id) from app.tickets, old where tickets.state = 'closed' and tickets.updated_at < old.moment
      union all select works.id, 'writtenWork', (select content -> 'title' ->> 'en' from app.course_items where id = works.task_id), works.changed_at, 1 + (select count(*)::integer from app.work_versions where work_id = works.id)
        from app.works join app.course_items items on items.id = works.task_id, old where works.changed_at < old.moment
          and not exists (select from app.course_access access where access.person_id = works.person_id and access.course_id = items.course_id and access.withdrawn_at is null and access.ends_at > clock_timestamp())
      union all select conversations.id, 'oldChat', coalesce(conversations.title ->> 'en', '–'), conversations.updated_at, greatest(1, (select count(*)::integer from app.ai_messages where conversation_id = conversations.id))
        from app.ai_conversations conversations, old where conversations.updated_at < old.moment
      union all select requests.id, 'oldDataRequest', requests.number, requests.ended_at, 1 from app.data_requests requests where requests.ended_at < clock_timestamp() - interval '4 years' and app.copy_removal_at(requests) is null
    )
    select found.id, found.kind, found.label, found.at, greatest(found.records, 1) from found
    where app.holds('admin') and (p_kind is null or found.kind = p_kind) and (p_id is null or found.id = p_id)
      and not exists (select from app.kept_records kept where kept.kind = found.kind and kept.record_id = found.id and kept.kept_until > clock_timestamp());
  end;

create or replace function app.decide_retention(p_id uuid, p_decision text, p_reason text, p_proved boolean, p_request text) returns jsonb
  language plpgsql security definer set search_path = ''
as $$
declare
  v_kind text;
  v_told jsonb;
begin
  perform app.requires_data_role();
  if not p_proved then raise exception 'needs proof' using errcode = 'DS401'; end if;
  -- Of two at once, the second finds nothing. Then it is looked at again as it is now.
  perform pg_advisory_xact_lock(hashtextextended('retention:' || p_id, 0));
  perform from identity.users where id = p_id for update;
  select kind into v_kind from app.retention_items(null, p_id);
  if not found then raise exception 'not on the list' using errcode = 'DS404'; end if;
  if p_decision = 'keep' then
    insert into app.kept_records (kind, record_id, kept_until, reason, kept_by) values (v_kind, p_id, clock_timestamp() + interval '1 year', p_reason, app.current_person())
      on conflict (kind, record_id) do update set kept_until = excluded.kept_until, reason = excluded.reason, kept_by = excluded.kept_by;
  else
    case v_kind
      when 'account' then
        if app.blocks_deletion(p_id) then raise exception 'something is open' using errcode = 'DS403'; end if;
        select jsonb_build_object('to', email, 'language', language) into v_told from identity.users where id = p_id;
        update app.data_requests set state = 'withdrawn', ended_at = clock_timestamp(), version = version + 1 where person_id = p_id and state in ('open', 'inWork');
        perform app.erase_person(p_id);
      when 'endedInvitation' then delete from app.staff_invitations where id = p_id;
      when 'closedTicket' then delete from app.tickets where id = p_id;
      when 'writtenWork' then perform app.erase_works(array[p_id]);
      when 'oldDataRequest' then delete from app.data_requests where id = p_id;
      else delete from app.ai_conversations where id = p_id;
    end case;
  end if;
  insert into app.audit_events (action, actor_id, subject_id, record_id, record_key, reason, request_id)
    values (case p_decision when 'keep' then 'personalData.kept' else 'personalData.deleted' end, app.current_person(), case when v_kind = 'account' then p_id end, p_id, v_kind, p_reason, p_request);
  return v_told;
end $$;

grant execute on function app.open_data_request, app.show_data_requests to dse_request;
