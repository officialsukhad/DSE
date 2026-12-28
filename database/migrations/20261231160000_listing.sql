-- The version before still works with this.
-- Whether search engines may list the site, which they may only once it is open to everyone. A pause of sales changes nothing:
-- a site that leaves the results for a day takes weeks to come back.
create function app.is_launch_open() returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select stage = 'open' from app.launch;
  end;

revoke execute on function app.is_launch_open from public;
grant execute on function app.is_launch_open to dse_request;
