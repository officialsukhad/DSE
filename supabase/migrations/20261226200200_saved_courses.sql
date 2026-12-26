-- A student's wishlist, and the courses they wait for. A list holds at most 200 courses, which the server counts.
create table app.saved_courses (
  person_id uuid not null references identity.users on delete cascade,
  list text not null check (list in ('wishlist', 'waitlist')),
  course_id uuid not null references app.courses,
  saved_at timestamptz(3) not null default now(),
  primary key (person_id, list, course_id)
);
create index on app.saved_courses (person_id, list, saved_at desc, course_id desc);
create index on app.saved_courses (course_id);
alter table app.saved_courses enable row level security;
create policy own_rows on app.saved_courses to dse_request
  using (person_id = (select app.current_person()))
  -- Only a course that visitors can see can be added.
  with check (
    person_id = (select app.current_person())
    and exists (select from app.public_courses courses where courses.id = course_id)
  );
grant select, insert (person_id, list, course_id), delete on app.saved_courses to dse_request;
