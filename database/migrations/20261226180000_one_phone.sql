-- The last of the phone codes. A person has one phone, and nothing says that it is verified.

alter table app.phones add column number text check (number ~ '^\+[1-9][0-9]{6,14}$');
-- The number they typed last is the one that counts.
update app.phones set number = coalesce(pending_number, verified_number);
-- This also drops the checks and the rights that name these columns.
alter table app.phones
  alter column number set not null,
  drop column verified_number,
  drop column verified_at,
  drop column pending_number;
grant insert (number), update (number) on app.phones to dse_request;

-- The sign-in login only adds a new account's phone, as it does the name.
drop policy verify_by_code on app.phones;
create policy new_account on app.phones for insert to dse_auth with check (true);
revoke select, update on app.phones from dse_auth;

delete from identity.codes where purpose = 'phone';
alter table identity.codes
  drop constraint codes_purpose_check,
  add constraint codes_purpose_check check (purpose in ('registration', 'email', 'secondStep', 'newEmail', 'recovery'));

-- Only the request login changes a phone now, so only it records one.
alter policy own_changes_at_sign_in on app.audit_events with check (
  subject_id = actor_id
  and action in ('account.emailChanged', 'account.passwordChanged', 'account.recovered', 'account.secondStepSet')
);
