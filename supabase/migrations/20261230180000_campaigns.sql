-- Pictures and menus of the public site, campaigns, and the banners that belong to them.

-- ---- Files of staff ----

alter table app.files drop constraint files_purpose_check, add constraint files_purpose_check
  check (purpose in ('document', 'questionPicture', 'taskFile', 'questionImport', 'studentWork', 'doubtPicture', 'sitePicture', 'settlementStatement'));
alter table app.file_uses drop constraint file_uses_kind_check, add constraint file_uses_kind_check
  check (kind in ('document', 'question', 'task', 'import', 'attempt', 'work', 'doubt', 'media', 'statement'));

create or replace function app.start_file(p_purpose text, p_name text, p_type text, p_bytes integer, p_staff_help boolean) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not (case
    when p_purpose in ('studentWork', 'doubtPicture') then app.holds('student')
    when p_purpose = 'sitePicture' then app.holds('content') or app.holds('admin')
    when p_purpose = 'settlementStatement' then app.holds('finance')
    else app.holds('tutor') end)
  then raise exception 'not allowed' using errcode = 'DS403'; end if;
  if p_purpose = 'doubtPicture' and not p_staff_help then raise exception 'off' using errcode = 'DS503'; end if;
  insert into app.files (sender_id, purpose, name, type, bytes) values (app.current_person(), p_purpose, p_name, p_type, p_bytes)
    returning id into v_id;
  return v_id;
end $$;

-- ---- Pictures of the site ----

create table app.site_media (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1 check (version > 0),
  file_id uuid not null unique references app.files,
  width integer not null check (width > 0),
  height integer not null check (height > 0),
  description jsonb not null,
  credit text not null,
  archived boolean not null default false,
  created_at timestamptz(3) not null default clock_timestamp()
);
alter table app.site_media enable row level security;
create index on app.site_media (created_at desc, id desc);
create trigger fixed after update on app.site_media for each row execute function app.keep_unchanged('version', 'description', 'credit', 'archived');

create table app.campaigns (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1 check (version > 0),
  name text not null check (name <> ''),
  -- Whether it runs now follows from the times. See app.campaign_state.
  state text not null default 'draft' check (state in ('draft', 'scheduled', 'paused', 'ended')),
  starts_at timestamptz(3),
  ends_at timestamptz(3),
  audience jsonb not null,
  shows_per_day integer not null check (shows_per_day between 1 and 20),
  coupon_id uuid references app.coupons,
  created_at timestamptz(3) not null default clock_timestamp(),
  check (state not in ('scheduled', 'paused') or starts_at is not null)
);
alter table app.campaigns enable row level security;
create index on app.campaigns (created_at desc, id desc);
create index on app.campaigns (starts_at) where state = 'scheduled';
create index on app.campaigns (coupon_id) where coupon_id is not null;

create table app.banners (
  id uuid primary key default gen_random_uuid(),
  -- Short enough to be part of the identifier of a showing.
  serial integer not null unique generated always as identity,
  version integer not null default 1 check (version > 0),
  campaign_id uuid not null references app.campaigns,
  place text not null check (place in ('homeTop', 'catalogue', 'notes', 'mockTests', 'studentHome', 'strip')),
  priority integer not null check (priority between 0 and 100),
  title jsonb not null,
  words jsonb not null,
  button jsonb not null,
  media_id uuid references app.site_media,
  phone_media_id uuid references app.site_media,
  target jsonb not null,
  archived boolean not null default false,
  shown integer not null default 0 check (shown >= 0),
  pressed integer not null default 0 check (pressed >= 0),
  created_at timestamptz(3) not null default clock_timestamp()
);
alter table app.banners enable row level security;
create index on app.banners (campaign_id);
create index on app.banners (place) where not archived;
create index on app.banners (media_id) where media_id is not null;
create index on app.banners (phone_media_id) where phone_media_id is not null;
create index on app.banners (created_at desc, id desc);

-- One showing, so that nothing counts twice. For a visitor it has no person, no address and no cookie. See app.forget_showings.
create table app.banner_showings (
  id uuid primary key,
  banner_id uuid not null references app.banners,
  person_id uuid references identity.users on delete set null,
  shown_at timestamptz(3),
  pressed_at timestamptz(3),
  created_at timestamptz(3) not null default clock_timestamp()
);
alter table app.banner_showings enable row level security;
create index on app.banner_showings (person_id, banner_id, shown_at);
create index on app.banner_showings (created_at);
create index on app.banner_showings (banner_id) where pressed_at is not null and person_id is not null;

create table app.hidden_banners (
  person_id uuid not null references identity.users on delete cascade,
  banner_id uuid not null references app.banners,
  primary key (person_id, banner_id)
);
alter table app.hidden_banners enable row level security;

-- Orders after a press, kept when the press itself is forgotten.
create table app.campaign_orders (
  campaign_id uuid not null references app.campaigns,
  order_id uuid not null references app.orders,
  primary key (campaign_id, order_id)
);
alter table app.campaign_orders enable row level security;

create function app.campaign_state(p_state text, p_starts timestamptz, p_ends timestamptz) returns text
  language sql stable
  return case when p_state in ('draft', 'ended') then p_state when p_ends <= clock_timestamp() then 'ended' when p_state = 'paused' then 'paused'
    when p_starts <= clock_timestamp() then 'running' else 'scheduled' end;

create function app.campaign_actions(p_state text) returns text[]
  language sql immutable
  return case p_state when 'draft' then array['schedule'] when 'scheduled' then array['pause', 'end'] when 'running' then array['pause', 'end'] when 'paused' then array['resume', 'end'] else '{}'::text[] end;

-- Banners of campaigns that are over do not count.
create function app.media_uses(p_media uuid) returns integer
  language sql stable security definer set search_path = ''
  begin atomic
    select count(*)::integer from app.banners join app.campaigns on campaigns.id = banners.campaign_id
      where p_media in (banners.media_id, banners.phone_media_id) and not banners.archived and app.campaign_state(campaigns.state, campaigns.starts_at, campaigns.ends_at) <> 'ended';
  end;

create view app.managed_media with (security_barrier) as
  select id, version, file_id, width, height, description, credit, archived, created_at, app.media_uses(id) as used_in
  -- Marketing chooses the pictures of banners, and changes none.
  from app.site_media where app.holds('content') or app.holds('admin') or app.holds('marketing');

create function app.require_media_staff() returns void
  language plpgsql stable security definer set search_path = ''
as $$
begin
  if not (app.holds('content') or app.holds('admin')) then raise exception 'not allowed' using errcode = 'DS403'; end if;
end $$;

create function app.add_media(p_file uuid, p_width integer, p_height integer, p_description jsonb, p_credit text, p_request text) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid := gen_random_uuid();
begin
  perform app.require_media_staff();
  if app.use_files('media', v_id, 0, jsonb_build_array(jsonb_build_object('id', p_file, 'purpose', 'sitePicture'))) <> '{}' or exists (select from app.site_media where file_id = p_file) then
    perform app.refuse_fields(jsonb_build_array(app.field('fileId', 'INVALID_FORMAT')));
  end if;
  insert into app.site_media (id, file_id, width, height, description, credit) values (v_id, p_file, p_width, p_height, p_description, p_credit);
  insert into app.audit_events (action, actor_id, record_id, request_id) values ('content.pictureAdded', app.current_person(), v_id, p_request);
  return v_id;
end $$;

create function app.save_media(p_id uuid, p_version integer, p_description jsonb, p_credit text, p_archived boolean, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_known app.site_media;
begin
  perform app.require_media_staff();
  select * into v_known from app.site_media where id = p_id for update;
  if not found then raise exception 'no such picture' using errcode = 'DS404'; end if;
  -- The first reply may have been lost.
  if v_known.version = p_version + 1 and (v_known.description, v_known.credit, v_known.archived) = (p_description, p_credit, p_archived) then return; end if;
  if v_known.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  if p_archived and not v_known.archived and app.media_uses(p_id) > 0 then raise exception 'it is used' using errcode = 'DS403'; end if;
  update app.site_media set version = version + 1, description = p_description, credit = p_credit, archived = p_archived where id = p_id;
  insert into app.audit_events (action, actor_id, record_id, request_id)
    values (case when p_archived and not v_known.archived then 'content.pictureArchived' else 'content.pictureSaved' end, app.current_person(), p_id, p_request);
end $$;

-- Anyone gets a picture while a banner that runs now shows it. Staff who choose pictures always get it.
create function app.site_picture(p_media uuid) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    select jsonb_build_object('place', files.place, 'type', files.type, 'bytes', files.bytes, 'isPublic', uses.is_public)
    from app.site_media media join app.files on files.id = media.file_id
    cross join lateral (
      select exists (select from app.banners join app.campaigns on campaigns.id = banners.campaign_id
        where media.id in (banners.media_id, banners.phone_media_id) and not banners.archived and app.campaign_state(campaigns.state, campaigns.starts_at, campaigns.ends_at) = 'running') as is_public
    ) uses
    where media.id = p_media and (uses.is_public or app.holds('content') or app.holds('admin') or app.holds('marketing'));
  end;

-- ---- Menus ----

create table app.site_menus (
  is_only boolean primary key default true check (is_only),
  version integer not null default 0 check (version >= 0),
  header jsonb not null,
  footer jsonb not null
);
alter table app.site_menus enable row level security;
insert into app.site_menus (header, footer) values (
  '[{"kind": "page", "key": "courses"}, {"kind": "page", "key": "digitalNotes"}, {"kind": "page", "key": "mockTests"}, {"kind": "page", "key": "ourTutors"}, {"kind": "page", "key": "insights"}]',
  '[{"kind": "page", "key": "about"}, {"kind": "page", "key": "contact"}, {"kind": "page", "key": "help"}]'
);

create function app.public_entries(p_entries jsonb) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    select coalesce(jsonb_agg(entry order by place), '[]') from jsonb_array_elements(p_entries) with ordinality entries (entry, place)
      where case
        when entry ->> 'kind' = 'article' then exists (select from app.public_content where kind = 'articles' and slug = entry ->> 'slug')
        when entry ->> 'key' in ('about', 'contact') then exists (select from app.public_content where kind = 'pages' and slug = entry ->> 'key')
        else true end;
  end;

create view app.public_menus as select app.public_entries(header) as header, app.public_entries(footer) as footer from app.site_menus;
create view app.managed_menus with (security_barrier) as select version, header, footer from app.site_menus where app.holds('content') or app.holds('admin');

create function app.save_menus(p_version integer, p_header jsonb, p_footer jsonb, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_known app.site_menus;
  v_wrong jsonb;
begin
  perform app.require_media_staff();
  select * into v_known from app.site_menus for update;
  if v_known.version = p_version + 1 and (v_known.header, v_known.footer) = (p_header, p_footer) then return; end if;
  if v_known.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  -- An article that is not public yet may be chosen, and shows from the day it is.
  select jsonb_agg(app.field(menu || '.' || place - 1 || case when entry ->> 'kind' = 'article' then '.slug' else '.key' end, 'INVALID_FORMAT') order by menu desc, place) into v_wrong
    from (
      select menu, entry, place, row_number() over (partition by menu, entry ->> 'kind', coalesce(entry ->> 'slug', entry ->> 'key') order by place) as nth
      from (values ('header', p_header), ('footer', p_footer)) menus (menu, entries) cross join lateral jsonb_array_elements(entries) with ordinality listed (entry, place)
    ) entries
    where nth > 1 or entry ->> 'kind' = 'article' and not exists (select from app.content_items where kind = 'articles' and slug = entry ->> 'slug');
  if v_wrong is not null then perform app.refuse_fields(v_wrong); end if;
  update app.site_menus set version = version + 1, header = p_header, footer = p_footer;
  perform app.publication_changed();
  insert into app.audit_events (action, actor_id, request_id) values ('site.menusChanged', app.current_person(), p_request);
end $$;

-- ---- Who sees a banner ----

create function app.is_chosen_audience(p_audience jsonb) returns boolean
  language sql immutable
  return p_audience -> 'forms' <> '[]' or p_audience -> 'subjects' <> '[]' or p_audience -> 'hasCourseIds' <> '[]' or p_audience -> 'lacksCourseIds' <> '[]';

-- `p_person` is null for a visitor. Choosing by what we know about someone is marketing, so it takes their consent.
create function app.fits_audience(p_audience jsonb, p_person uuid) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select case p_audience ->> 'who' when 'visitors' then p_person is null when 'students' then exists (select from app.workspace_access where person_id = p_person and workspace = 'student') else true end
      and (not app.is_chosen_audience(p_audience) or (p_person is not null and app.agreed_to_marketing(p_person)
        and exists (select from app.workspace_access where person_id = p_person and workspace = 'student')
        and (p_audience -> 'forms' = '[]' or exists (select from app.preferences where person_id = p_person and p_audience -> 'forms' ? form))
        and (p_audience -> 'subjects' = '[]' or exists (select from app.preferences where person_id = p_person and subjects && array(select jsonb_array_elements_text(p_audience -> 'subjects'))))
        and (p_audience -> 'hasCourseIds' = '[]' or exists (select from app.course_access where person_id = p_person and p_audience -> 'hasCourseIds' ? course_id::text and app.access_state(starts_at, ends_at, withdrawn_at) = 'active'))
        and not exists (select from app.course_access where person_id = p_person and p_audience -> 'lacksCourseIds' ? course_id::text and app.access_state(starts_at, ends_at, withdrawn_at) = 'active')));
  end;

-- Fewer people than this, and the counts would say what one of them did.
create function app.is_large_audience(p_audience jsonb) returns boolean
  language sql stable security definer set search_path = ''
  begin atomic
    select not app.is_chosen_audience(p_audience)
      or (select count(*) from (select from app.workspace_access where workspace = 'student' and app.fits_audience(p_audience, person_id) limit 20) people) = 20;
  end;

create function app.banner_picture(p_media uuid) returns jsonb
  language sql stable security definer set search_path = ''
  begin atomic
    select jsonb_build_object('id', id, 'width', width, 'height', height, 'description', description) from app.site_media where id = p_media;
  end;

create function app.show_banners(p_place text) returns table (serial integer, id uuid, title jsonb, words jsonb, button jsonb, picture jsonb, phone_picture jsonb, target jsonb)
  language sql stable security definer set search_path = ''
  begin atomic
    select banners.serial, banners.id, banners.title, banners.words, banners.button, app.banner_picture(banners.media_id), app.banner_picture(banners.phone_media_id), banners.target
    from app.campaigns join app.banners on banners.campaign_id = campaigns.id
    where campaigns.state = 'scheduled' and campaigns.starts_at <= clock_timestamp() and coalesce(campaigns.ends_at > clock_timestamp(), true)
      and banners.place = p_place and not banners.archived
      and not exists (select from app.hidden_banners where person_id = app.current_person() and banner_id = banners.id)
      and (app.current_person() is null or (select count(*) from app.banner_showings showings
        where showings.person_id = app.current_person() and showings.banner_id = banners.id and showings.shown_at >= app.start_of_day(app.today_in_hong_kong())) < campaigns.shows_per_day)
      and app.is_public_target(banners.target) and app.fits_audience(campaigns.audience, app.current_person())
    order by banners.priority desc, banners.created_at, banners.id limit 3;
  end;

-- The server has checked that it made this identifier for this banner, not long ago.
create function app.count_banner(p_showing uuid, p_serial integer, p_event text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_banner uuid;
begin
  select id into v_banner from app.banners where serial = p_serial;
  if not found then raise exception 'no such banner' using errcode = 'DS404'; end if;
  if p_event = 'hidden' then
    -- For a visitor the page remembers it.
    if app.current_person() is not null then insert into app.hidden_banners values (app.current_person(), v_banner) on conflict do nothing; end if;
    return;
  end if;
  insert into app.banner_showings (id, banner_id, person_id) values (p_showing, v_banner, app.current_person()) on conflict do nothing;
  if p_event = 'shown' then
    update app.banner_showings set shown_at = clock_timestamp() where id = p_showing and shown_at is null;
    if found then update app.banners set shown = shown + 1 where id = v_banner; end if;
  else
    update app.banner_showings set pressed_at = clock_timestamp() where id = p_showing and pressed_at is null;
    if found then update app.banners set pressed = pressed + 1 where id = v_banner; end if;
  end if;
end $$;

-- ---- Campaigns ----

-- Paid within 7 days after a press by the same person, or with the coupon of the campaign.
create function app.orders_of_campaign(p_campaign uuid) returns table (order_id uuid)
  language sql stable security definer set search_path = ''
  begin atomic
    select orders.id from app.banners join app.banner_showings showings on showings.banner_id = banners.id and showings.pressed_at is not null and showings.person_id is not null
      join app.orders on orders.person_id = showings.person_id and orders.paid_at >= showings.pressed_at and orders.paid_at < showings.pressed_at + interval '7 days'
      where banners.campaign_id = p_campaign
    union select campaign_orders.order_id from app.campaign_orders where campaign_id = p_campaign
    union select orders.id from app.campaigns join app.orders on orders.coupon_id = campaigns.coupon_id and orders.paid_at >= campaigns.starts_at
      and orders.paid_at < coalesce(campaigns.ends_at, 'infinity') where campaigns.id = p_campaign and campaigns.state <> 'draft';
  end;

-- For the jobs. After 8 days nobody can see who pressed what. What was not pressed is only needed for one day.
create function app.forget_showings() returns void
  language plpgsql security definer set search_path = ''
as $$
begin
  insert into app.campaign_orders (campaign_id, order_id)
    select banners.campaign_id, orders.id from app.banner_showings showings join app.banners on banners.id = showings.banner_id
      join app.orders on orders.person_id = showings.person_id and orders.paid_at >= showings.pressed_at and orders.paid_at < showings.pressed_at + interval '7 days'
      where showings.pressed_at < clock_timestamp() - interval '8 days'
    on conflict do nothing;
  delete from app.banner_showings where coalesce(pressed_at, created_at) < clock_timestamp() - interval '8 days'
    or pressed_at is null and created_at < clock_timestamp() - interval '2 days';
end $$;

create function app.runs_campaigns() returns boolean
  language sql stable security definer set search_path = ''
  begin atomic select app.holds('marketing') or app.holds('admin'); end;

-- What a campaign led to, for its staff. Which orders these were is for nobody.
create function app.campaign_result(p_campaign uuid) returns table (orders integer, revenue_cents integer)
  language sql stable security definer set search_path = ''
  begin atomic
    select count(distinct found.order_id)::integer, coalesce(sum(entries.amount_cents), 0)::integer
      from app.orders_of_campaign(p_campaign) found left join app.ledger_entries entries on entries.order_id = found.order_id where app.runs_campaigns();
  end;

create view app.managed_campaigns with (security_barrier) as
  select known.id, known.version, known.name, states.state, known.starts_at, known.ends_at, known.audience, known.shows_per_day, known.coupon_id, known.created_at,
    counts.banners, counts.shown, counts.pressed,
    -- Null while nothing was pressed or bought.
    case when counts.pressed > 0 or results.orders > 0 then results.orders end as orders, case when counts.pressed > 0 or results.orders > 0 then results.revenue_cents end as revenue_cents, app.campaign_actions(states.state) as actions
  from app.campaigns known
  cross join lateral (select app.campaign_state(known.state, known.starts_at, known.ends_at) as state) states
  cross join lateral (select count(*) filter (where not archived)::integer as banners, coalesce(sum(shown), 0)::integer as shown, coalesce(sum(pressed), 0)::integer as pressed from app.banners where campaign_id = known.id) counts
  cross join lateral app.campaign_result(known.id) results
  where (select app.runs_campaigns());

create function app.check_campaign_content(p_content jsonb) returns void
  language plpgsql stable security definer set search_path = ''
as $$
declare
  v_wrong jsonb;
begin
  select jsonb_agg(app.field(path, 'INVALID_FORMAT')) into v_wrong from (
    select 'endsAt' where (p_content ->> 'endsAt')::timestamptz <= (p_content ->> 'startsAt')::timestamptz
    union all select 'couponId' where p_content ->> 'couponId' is not null and not exists (select from app.coupons where id = (p_content ->> 'couponId')::uuid)
    -- Nothing is known about a visitor to choose by.
    union all select 'audience.who' where p_content -> 'audience' ->> 'who' = 'visitors' and app.is_chosen_audience(p_content -> 'audience')
    union all select 'audience.subjects.' || place - 1 from jsonb_array_elements_text(p_content -> 'audience' -> 'subjects') with ordinality chosen (key, place)
      where not exists (select from app.subjects where subjects.key = chosen.key)
    union all select 'audience.' || lists.name || '.' || place - 1 from (values ('hasCourseIds'), ('lacksCourseIds')) lists (name)
      cross join lateral jsonb_array_elements_text(p_content -> 'audience' -> lists.name) with ordinality chosen (id, place) where not exists (select from app.courses where courses.id = chosen.id::uuid)
  ) wrong (path);
  if v_wrong is not null then perform app.refuse_fields(v_wrong); end if;
end $$;

-- What a campaign needs before anyone can see it.
create function app.check_campaign_ready(p_campaign app.campaigns) returns void
  language plpgsql stable security definer set search_path = ''
as $$
declare
  v_wrong jsonb;
begin
  select jsonb_agg(app.field(path, code)) into v_wrong from (
    select 'startsAt', 'REQUIRED' where p_campaign.starts_at is null
    union all select 'endsAt', 'INVALID_FORMAT' where p_campaign.ends_at <= clock_timestamp()
    union all select 'banners', 'REQUIRED' where not exists (select from app.banners where campaign_id = p_campaign.id and not archived)
    union all select 'target', 'INVALID_FORMAT' where exists (select from app.banners where campaign_id = p_campaign.id and not archived and not app.is_public_target(target))
    union all select 'audience', 'INVALID_FORMAT' where not app.is_large_audience(p_campaign.audience)
  ) wrong (path, code);
  if v_wrong is not null then perform app.refuse_fields(v_wrong); end if;
end $$;

create function app.require_campaign_staff() returns void
  language plpgsql stable security definer set search_path = ''
as $$
begin
  if not app.runs_campaigns() then raise exception 'not allowed' using errcode = 'DS403'; end if;
end $$;

create function app.create_campaign(p_content jsonb, p_request text) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform app.require_campaign_staff();
  perform app.check_campaign_content(p_content);
  insert into app.campaigns (name, starts_at, ends_at, audience, shows_per_day, coupon_id)
    values (p_content ->> 'name', (p_content ->> 'startsAt')::timestamptz, (p_content ->> 'endsAt')::timestamptz, p_content -> 'audience', (p_content ->> 'showsPerDay')::integer, (p_content ->> 'couponId')::uuid)
    returning id into v_id;
  insert into app.audit_events (action, actor_id, record_id, request_id) values ('campaign.created', app.current_person(), v_id, p_request);
  return v_id;
end $$;

create function app.save_campaign(p_id uuid, p_version integer, p_content jsonb, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_known app.campaigns;
begin
  perform app.require_campaign_staff();
  select * into v_known from app.campaigns where id = p_id for update;
  if not found then raise exception 'no such campaign' using errcode = 'DS404'; end if;
  if v_known.version = p_version + 1 and (v_known.name, v_known.audience, v_known.shows_per_day) = (p_content ->> 'name', p_content -> 'audience', (p_content ->> 'showsPerDay')::integer)
    and (v_known.starts_at, v_known.ends_at, v_known.coupon_id) is not distinct from ((p_content ->> 'startsAt')::timestamptz, (p_content ->> 'endsAt')::timestamptz, (p_content ->> 'couponId')::uuid) then return; end if;
  if v_known.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  if app.campaign_state(v_known.state, v_known.starts_at, v_known.ends_at) in ('running', 'ended') then raise exception 'not now' using errcode = 'DS403'; end if;
  perform app.check_campaign_content(p_content);
  update app.campaigns set version = version + 1, name = p_content ->> 'name', starts_at = (p_content ->> 'startsAt')::timestamptz, ends_at = (p_content ->> 'endsAt')::timestamptz,
      audience = p_content -> 'audience', shows_per_day = (p_content ->> 'showsPerDay')::integer, coupon_id = (p_content ->> 'couponId')::uuid,
      -- Without a start it cannot stay as it was.
      state = case when p_content ->> 'startsAt' is null then 'draft' else state end
    where id = p_id returning * into v_known;
  if v_known.state <> 'draft' then perform app.check_campaign_ready(v_known); end if;
  insert into app.audit_events (action, actor_id, record_id, request_id) values ('campaign.saved', app.current_person(), p_id, p_request);
end $$;

create function app.act_on_campaign(p_id uuid, p_action text, p_version integer, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_known app.campaigns;
begin
  perform app.require_campaign_staff();
  select * into v_known from app.campaigns where id = p_id for update;
  if not found then raise exception 'no such campaign' using errcode = 'DS404'; end if;
  if v_known.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  if not p_action = any (app.campaign_actions(app.campaign_state(v_known.state, v_known.starts_at, v_known.ends_at))) then raise exception 'not now' using errcode = 'DS403'; end if;
  if p_action in ('schedule', 'resume') then perform app.check_campaign_ready(v_known); end if;
  update app.campaigns set version = version + 1, state = case p_action when 'pause' then 'paused' when 'end' then 'ended' else 'scheduled' end,
      -- The coupon of a campaign that was ended by hand stops counting for it now.
      ends_at = case when p_action = 'end' and starts_at < clock_timestamp() then least(ends_at, clock_timestamp()) else ends_at end
    where id = p_id;
  insert into app.audit_events (action, actor_id, record_id, request_id)
    values (case p_action when 'schedule' then 'campaign.scheduled' when 'pause' then 'campaign.paused' when 'resume' then 'campaign.resumed' else 'campaign.ended' end, app.current_person(), p_id, p_request);
end $$;

-- ---- Banners ----

create function app.makes_banners() returns boolean
  language sql stable security definer set search_path = ''
  begin atomic select app.runs_campaigns() or app.holds('content'); end;

create view app.managed_banners with (security_barrier) as
  select id, version, campaign_id, place, priority, title, words, button, media_id, phone_media_id, target, archived, shown, pressed, created_at
  from app.banners where (select app.makes_banners());

-- The names of the campaigns are for whoever chooses one. Nothing else of a campaign is for Content.
create function app.check_banner(p_id uuid, p_content jsonb) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_campaign app.campaigns;
  v_wrong jsonb;
begin
  -- It cannot be scheduled while a banner is added to it.
  select * into v_campaign from app.campaigns where id = (p_content ->> 'campaignId')::uuid for share;
  if not found then perform app.refuse_fields(jsonb_build_array(app.field('campaignId', 'INVALID_FORMAT'))); end if;
  if app.campaign_state(v_campaign.state, v_campaign.starts_at, v_campaign.ends_at) = 'ended' then raise exception 'it is over' using errcode = 'DS403'; end if;
  select jsonb_agg(app.field(path, 'INVALID_FORMAT')) into v_wrong from (
    select lists.name from (values ('mediaId'), ('phoneMediaId')) lists (name)
      where p_content ->> lists.name is not null and not exists (select from app.site_media media where media.id = (p_content ->> lists.name)::uuid
        and (not media.archived or exists (select from app.banners where id = p_id and media.id in (media_id, phone_media_id))))
    union all select 'target' where v_campaign.state <> 'draft' and not coalesce((p_content ->> 'archived')::boolean, false) and not app.is_public_target(p_content -> 'target')
  ) wrong (path);
  if v_wrong is not null then perform app.refuse_fields(v_wrong); end if;
end $$;

create function app.create_banner(p_content jsonb, p_request text) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not app.makes_banners() then raise exception 'not allowed' using errcode = 'DS403'; end if;
  perform app.check_banner(null, p_content);
  insert into app.banners (campaign_id, place, priority, title, words, button, media_id, phone_media_id, target)
    values ((p_content ->> 'campaignId')::uuid, p_content ->> 'place', (p_content ->> 'priority')::integer, p_content -> 'title', p_content -> 'words', p_content -> 'button',
      (p_content ->> 'mediaId')::uuid, (p_content ->> 'phoneMediaId')::uuid, p_content -> 'target') returning id into v_id;
  insert into app.audit_events (action, actor_id, record_id, request_id) values ('campaign.bannerCreated', app.current_person(), v_id, p_request);
  return v_id;
end $$;

create function app.save_banner(p_id uuid, p_version integer, p_content jsonb, p_request text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_known app.banners;
begin
  if not app.makes_banners() then raise exception 'not allowed' using errcode = 'DS403'; end if;
  select * into v_known from app.banners where id = p_id for update;
  if not found then raise exception 'no such banner' using errcode = 'DS404'; end if;
  -- Its counts belong to the campaign that it was made for.
  if v_known.campaign_id <> (p_content ->> 'campaignId')::uuid then perform app.refuse_fields(jsonb_build_array(app.field('campaignId', 'INVALID_FORMAT'))); end if;
  if v_known.version = p_version + 1 and (v_known.place, v_known.priority, v_known.title, v_known.words, v_known.button, v_known.target, v_known.archived)
      = (p_content ->> 'place', (p_content ->> 'priority')::integer, p_content -> 'title', p_content -> 'words', p_content -> 'button', p_content -> 'target', (p_content ->> 'archived')::boolean)
    and (v_known.media_id, v_known.phone_media_id) is not distinct from ((p_content ->> 'mediaId')::uuid, (p_content ->> 'phoneMediaId')::uuid) then return; end if;
  if v_known.version <> p_version then raise exception 'changed since' using errcode = 'DS409'; end if;
  perform app.check_banner(p_id, p_content);
  update app.banners set version = version + 1, place = p_content ->> 'place', priority = (p_content ->> 'priority')::integer, title = p_content -> 'title', words = p_content -> 'words', button = p_content -> 'button',
      media_id = (p_content ->> 'mediaId')::uuid, phone_media_id = (p_content ->> 'phoneMediaId')::uuid, target = p_content -> 'target', archived = (p_content ->> 'archived')::boolean where id = p_id;
  insert into app.audit_events (action, actor_id, record_id, request_id) values ('campaign.bannerSaved', app.current_person(), p_id, p_request);
end $$;

grant select on app.managed_media, app.public_menus, app.managed_menus, app.managed_campaigns, app.managed_banners to dse_request;
grant execute on function app.add_media, app.save_media, app.media_uses, app.site_picture, app.public_entries, app.save_menus, app.show_banners, app.count_banner, app.campaign_state, app.campaign_actions, app.campaign_result, app.runs_campaigns, app.makes_banners,
  app.create_campaign, app.save_campaign, app.act_on_campaign, app.create_banner, app.save_banner to dse_request;
grant execute on function app.forget_showings to dse_jobs;
