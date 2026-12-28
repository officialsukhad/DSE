-- Application tables live in `app`, which the Supabase Data API does not serve.
create schema app;

-- The web app may look inside. Each later table grants only what the app needs.
grant usage on schema app to dse_request;

-- Postgres lets everyone run a new function unless told otherwise.
alter default privileges revoke execute on functions from public;
