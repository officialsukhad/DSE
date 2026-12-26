-- Subjects, courses and site content.
-- No login of the server can read or write these tables directly. Visitors and staff read through the views in the next
-- migration, and staff write only through its functions. What a person writes is one JSON document, checked by the
-- shared schemas before it gets here. The columns that the database searches and compares are worked out from it.

create function app.folded(p_text text) returns text
  language sql immutable
  return lower(normalize(p_text, NFKC));

create function app.text_list(p_list jsonb) returns text[]
  language sql immutable
  return array(select jsonb_array_elements_text(p_list));

create function app.uuid_list(p_list jsonb) returns uuid[]
  language sql immutable
  return array(select jsonb_array_elements_text(p_list)::uuid);

-- Only for the times in a document. The shared schemas accept only UTC, so no setting changes the answer.
create function app.utc_time(p_time text) returns timestamptz
  language sql immutable
  return make_timestamptz(
    substr(p_time, 1, 4)::integer, substr(p_time, 6, 2)::integer, substr(p_time, 9, 2)::integer,
    substr(p_time, 12, 2)::integer, substr(p_time, 15, 2)::integer,
    coalesce(substring(p_time from '^.{16}:([0-9.]+)Z$'), '0')::double precision, 'UTC'
  );

-- What a list of courses needs, without the long texts, so that a page of courses never reads them.
create function app.course_card(p_content jsonb) returns jsonb
  language sql immutable
  return (p_content - array['description', 'modules', 'faqs', 'objectives']) || jsonb_build_object(
    'lessonCount',
    (select coalesce(sum(jsonb_array_length(part -> 'lessons')), 0) from jsonb_array_elements(p_content -> 'modules') part)
  );

create table app.subjects (
  key text primary key check (key ~ '^[a-z][a-z0-9]*(-[a-z0-9]+)*$'),
  version integer not null default 1 check (version > 0),
  name_en text not null check (name_en <> ''),
  name_zh text not null check (name_zh <> ''),
  -- A starting point for the academic reviewer. Visitors see them only once `levels_reviewed` is true.
  result_levels text[] not null check (cardinality(result_levels) > 0),
  levels_reviewed boolean not null default false,
  hidden boolean not null default false,
  sort_order integer not null check (sort_order >= 0)
);
alter table app.subjects enable row level security;
insert into app.subjects (key, name_en, name_zh, sort_order, result_levels)
  select key, name_en, name_zh, sort_order,
    case when key = 'citizenship-and-social-development' then array['Attained', 'Not attained']
      else array['5**', '5*', '5', '4', '3', '2', '1', 'U'] end
  from (values
    ('english-language', 'English Language', '英國語文', 0),
    ('chinese-language', 'Chinese Language', '中國語文', 1),
    ('mathematics', 'Mathematics', '數學', 2),
    ('mathematics-m1', 'Mathematics M1', '數學 M1', 3),
    ('mathematics-m2', 'Mathematics M2', '數學 M2', 4),
    ('biology', 'Biology', '生物', 5),
    ('physics', 'Physics', '物理', 6),
    ('chemistry', 'Chemistry', '化學', 7),
    ('economics', 'Economics', '經濟', 8),
    ('geography', 'Geography', '地理', 9),
    ('history', 'History', '歷史', 10),
    ('citizenship-and-social-development', 'Citizenship and Social Development', '公民與社會發展', 11)
  ) as subject (key, name_en, name_zh, sort_order);

create table app.courses (
  id uuid primary key default gen_random_uuid(),
  -- Null once the owner's account is gone. Then nobody can edit it until S13 gives it to someone else.
  owner_id uuid references identity.users on delete set null,
  -- Goes up with every change, so that nobody saves over a change they have not seen.
  version integer not null default 1 check (version > 0),
  -- The part of the address. It stays with the course when a new version is written, and after it is archived.
  slug text unique,
  archived boolean not null default false,
  -- Every version up to this one is hidden from visitors.
  withdrawn_number integer,
  withdrawn_at timestamptz(3),
  -- When it was or will be public for the first time.
  first_public_at timestamptz(3),
  created_at timestamptz(3) not null default now(),
  updated_at timestamptz(3) not null default now(),
  check ((withdrawn_number is null) = (withdrawn_at is null)),
  check (first_public_at is null or slug is not null)
);
create index on app.courses (owner_id, updated_at desc, id desc);
create index on app.courses (updated_at desc, id desc);
create index on app.courses (first_public_at desc, id desc);
alter table app.courses enable row level security;

create table app.course_versions (
  course_id uuid not null references app.courses,
  number integer not null check (number > 0),
  state text not null default 'draft' check (state in ('draft', 'inReview', 'returned', 'approved', 'published')),
  -- Visitors see a published version from this time, by the clock of the database. Before it, the version is scheduled.
  public_from timestamptz(3),
  content jsonb not null,
  -- Everyone who wrote or submitted it. None of them may approve or publish it.
  editors uuid[] not null,
  -- The last save, and which version of the course it replaced. A repeated save is recognised by them.
  saved_by uuid,
  saved_from integer,
  type text not null generated always as (content ->> 'type') stored check (type in (
    'fullSyllabus', 'chapterStudy', 'intensiveRevision', 'crashCourse', 'examTechniques', 'questionBank',
    'digitalNotes', 'mockExamSeries', 'writingWorkshop', 'liveWorkshop', 'essayMarking', 'bundle'
  )),
  subject_key text not null generated always as (content ->> 'subject') stored references app.subjects,
  forms text[] not null generated always as (app.text_list(content -> 'forms')) stored
    check (forms <@ array['s4', 's5', 's6', 'repeater', 'privateCandidate']),
  exam_year integer generated always as ((content ->> 'examYear')::integer) stored,
  teaching_language text not null generated always as (content ->> 'teachingLanguage') stored,
  exam_language text not null generated always as (content ->> 'examLanguage') stored,
  tutor_ids uuid[] not null generated always as (app.uuid_list(content -> 'tutors')) stored,
  bundled_ids uuid[] not null generated always as (app.uuid_list(content -> 'bundledCourses')) stored,
  -- Whole cents. The price is part of the version, so approving the course approves its price.
  price_cents integer generated always as ((content -> 'price' ->> 'amountCents')::integer) stored check (price_cents >= 100),
  currency text generated always as (content -> 'price' ->> 'currency') stored check (currency = 'HKD'),
  card jsonb not null generated always as (app.course_card(content)) stored,
  search_text text not null generated always as (app.folded(
    (content -> 'title' ->> 'en') || ' ' || (content -> 'title' ->> 'zh-HK') || ' '
    || (content -> 'summary' ->> 'en') || ' ' || (content -> 'summary' ->> 'zh-HK')
  )) stored,
  primary key (course_id, number),
  check ((state = 'published') = (public_from is not null)),
  -- Nothing is free, and nothing is public without a price.
  check (state not in ('inReview', 'approved', 'published') or (price_cents is not null and currency is not null))
);
-- One version at a time is worked on.
create unique index on app.course_versions (course_id) where state <> 'published';
create index on app.course_versions (public_from) where state = 'published';
alter table app.course_versions enable row level security;

-- Which course each module and lesson belongs to, for ever. Progress and access will use these identifiers.
create table app.course_parts (
  id uuid primary key,
  course_id uuid not null references app.courses
);
create index on app.course_parts (course_id);
alter table app.course_parts enable row level security;

-- Pages, articles, FAQs, tutor profiles, batches and reviews.
create table app.content_items (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('pages', 'articles', 'faqs', 'tutors', 'batches', 'reviews')),
  version integer not null default 1 check (version > 0),
  -- The address of an article or tutor, or the key of a page.
  slug text,
  archived boolean not null default false,
  withdrawn_number integer,
  withdrawn_at timestamptz(3),
  first_public_at timestamptz(3),
  -- For FAQs, tutors and reviews.
  sort_order integer not null default 0,
  created_at timestamptz(3) not null default now(),
  updated_at timestamptz(3) not null default now(),
  unique (kind, slug),
  check ((withdrawn_number is null) = (withdrawn_at is null)),
  check (kind <> 'pages' or (slug is not null and not archived)),
  check (first_public_at is null or slug is not null or kind not in ('articles', 'tutors'))
);
create index on app.content_items (kind, sort_order, id);
create index on app.content_items (kind, created_at desc, id desc);
alter table app.content_items enable row level security;

create table app.content_versions (
  item_id uuid not null references app.content_items,
  number integer not null check (number > 0),
  state text not null default 'draft' check (state in ('draft', 'published')),
  public_from timestamptz(3),
  content jsonb not null,
  saved_by uuid,
  saved_from integer,
  published_by uuid,
  -- For a batch or a review.
  course_id uuid generated always as ((content ->> 'courseId')::uuid) stored,
  -- For a batch.
  starts_at timestamptz(3) generated always as (app.utc_time(content ->> 'startsAt')) stored,
  closes_at timestamptz(3) generated always as (app.utc_time(content ->> 'enrolmentClosesAt')) stored,
  primary key (item_id, number),
  check ((state = 'published') = (public_from is not null)),
  check (closes_at <= starts_at or state <> 'published')
);
create unique index on app.content_versions (item_id) where state = 'draft';
create index on app.content_versions (public_from) where state = 'published';
create index on app.content_versions (course_id) where state = 'published';
create index on app.content_versions (starts_at) where state = 'published';
create index on app.content_versions (closes_at) where state = 'published';
alter table app.content_versions enable row level security;

-- The fixed pages, empty. Nobody can add another.
with page as (
  insert into app.content_items (kind, slug)
    select 'pages', unnest(array['home', 'announcement', 'about', 'contact', 'terms', 'privacy', 'refunds', 'community'])
    returning id, slug
)
insert into app.content_versions (item_id, number, content)
  select id, 1, jsonb_build_object(
    'key', slug,
    'title', '{"en": "", "zh-HK": ""}'::jsonb,
    'summary', '{"en": "", "zh-HK": ""}'::jsonb,
    'body', '{"en": [], "zh-HK": []}'::jsonb
  ) from page;

-- What was done to a course or an item, with the comments. Staff who can open it see these.
create table app.publishing_events (
  id bigint generated always as identity primary key,
  -- A course or a content item.
  record_id uuid not null,
  recorded_at timestamptz(3) not null default now(),
  action text not null,
  number integer not null,
  person_id uuid not null,
  note text check (char_length(note) between 1 and 1000)
);
create index on app.publishing_events (record_id, id desc);
alter table app.publishing_events enable row level security;

-- Goes up in the same transaction as any change that visitors can see, now or later. A cached reply names it.
create table app.publication (
  only_row boolean primary key default true check (only_row),
  version bigint not null default 1
);
insert into app.publication default values;
alter table app.publication enable row level security;

-- What a request with an `Idempotency-Key` made, so that repeating it does nothing twice. Kept for a day.
create table app.publishing_requests (
  key text primary key,
  person_id uuid not null references identity.users on delete cascade,
  fingerprint text not null,
  record_id uuid,
  created_at timestamptz not null default now()
);
create index on app.publishing_requests (person_id, created_at);
alter table app.publishing_requests enable row level security;
create policy own_rows on app.publishing_requests to dse_request
  using (person_id = (select app.current_person()))
  with check (person_id = (select app.current_person()));
grant select, insert (key, person_id, fingerprint), update (record_id), delete on app.publishing_requests to dse_request;

-- The audit log now also says what happened to a course, a content item or a subject.
alter table app.audit_events drop constraint audit_events_action_check;
alter table app.audit_events add constraint audit_events_action_check
  check (action ~ '^(staff|account|course|content|subject)\.[a-zA-Z]+$');
alter table app.audit_events
  add column record_id uuid,
  -- The kind of content, or the key of a subject.
  add column record_key text,
  add column record_number integer;
create index on app.audit_events (record_id, recorded_at) where record_id is not null;
