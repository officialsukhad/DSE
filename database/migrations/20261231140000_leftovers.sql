-- The version before still works with this.
-- What was left open on the server's side by earlier stages: a dispute answer that the company refuses, copies of a person's
-- data that a stopped server left in the storage, and a column that nothing uses.

-- Since S02.10 nobody is asked again for their name and phone, so no session needs to know when that was.
alter table identity.sessions drop column details_confirmed_at;

-- ---- The company refuses our answer to a dispute ----

-- It said for certain that it took nothing, so other words may be sent. Only what was refused is forgotten: a colleague may have
-- prepared something else meanwhile.
create function app.evidence_refused(p_dispute uuid, p_words text, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
begin
  perform app.require_finance();
  update app.disputes set evidence = null, evidence_by = null, version = version + 1 where id = p_dispute and evidence_at is null and evidence ->> 'words' = p_words;
  if found then insert into app.audit_events (action, actor_id, record_id, request_id) values ('finance.evidenceRefused', app.current_person(), p_dispute, p_request); end if;
end $$;

-- ---- Copies that a stopped server left behind ----

-- Whoever makes a copy has 10 minutes. When a copy ends meanwhile, because its request was withdrawn or the account deleted, its bytes are
-- removed at once, and once more after those minutes: the server that was making it may have saved them later, and stopped before it could
-- take them away again. Null when nothing is to be removed any more.
create function app.copy_removal_at(p_request app.data_requests) returns timestamptz
  language sql stable set search_path = ''
  begin atomic
    select case
      when p_request.copy_ends_at is null and (p_request.state <> 'withdrawn' or p_request.copy_tried_at is null) then null
      when p_request.copy_removed_at is null then coalesce(p_request.copy_ends_at, p_request.ended_at)
      when p_request.copy_removed_at < p_request.copy_tried_at + interval '10 minutes' then p_request.copy_tried_at + interval '10 minutes'
    end;
  end;

create or replace function app.ended_copies() returns table (id uuid)
  language sql stable security definer set search_path = ''
  begin atomic
    select requests.id from app.data_requests requests where app.copy_removal_at(requests) <= clock_timestamp() order by app.copy_removal_at(requests) limit 50;
  end;
create or replace function app.copy_was_removed(p_id uuid) returns void
  language sql security definer set search_path = ''
  begin atomic
    update app.data_requests set copy_removed_at = clock_timestamp() where id = p_id and app.copy_removal_at(data_requests) <= clock_timestamp();
  end;

-- As before, and these removals.
create or replace function app.later_moments() returns table (at timestamptz)
  language sql stable security definer set search_path = ''
  begin atomic
    select at from app.former_moments()
    union all
    select started_at + interval '30 minutes' from app.site_alerts where state = 'open' and reminded_at is null
    union all
    select app.start_of_day(accept_by + 1) from app.course_invitations where order_id is not null and state = 'waiting' and late_at is null and accept_by is not null and not app.is_gift_held(order_id)
    union all
    select app.copy_removal_at(requests) from app.data_requests requests where app.copy_removal_at(requests) is not null;
  end;

grant execute on function app.evidence_refused to dse_request;
