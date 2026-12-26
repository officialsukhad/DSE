-- Publishing `terms` or `privacy` makes that version the one to accept. See "Versions of the terms" in
-- docs/contracts/s03-publishing.md.

create or replace function app.content_action_result(
  p_action text, p_kind text, p_slug text, p_admin boolean, p_working text, p_live text, p_archived boolean, p_ever_public boolean
) returns text
  language sql immutable
  return case
    when p_action in ('publish', 'withdraw') and app.is_legal_page(p_kind, p_slug) and not p_admin then 'forbidden'
    when p_action in ('archive', 'unarchive') and p_kind = 'pages' then 'forbidden'
    -- These two can only be replaced. Without them there would be nothing to accept.
    when p_action = 'withdraw' and p_kind = 'pages' and p_slug in ('terms', 'privacy') then 'forbidden'
    when coalesce(case p_action
      when 'publish' then not p_archived and (p_working is not null or p_live = 'withdrawn')
      when 'withdraw' then p_live = 'published'
      when 'restore' then not p_archived and p_ever_public
      when 'archive' then not p_archived and p_live is distinct from 'published' and p_working is distinct from 'scheduled'
      when 'unarchive' then p_archived
    end, false) then 'ok'
    else 'conflict'
  end;

-- The version of each that people accept now. Null while it is not published. Sign-in asks this too.
create function app.current_terms(out terms integer, out privacy integer)
  language sql stable security definer set search_path = ''
  begin atomic
    select max(number) filter (where slug = 'terms'), max(number) filter (where slug = 'privacy')
    from app.live_content where kind = 'pages';
  end;
grant execute on function app.current_terms to dse_request, dse_auth;
