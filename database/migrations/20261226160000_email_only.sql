-- No SMS. A phone is saved as it is typed, and only emails are sent.

-- The request login now saves a changed phone itself, so it records the change in the same transaction.
alter policy own_changes on app.audit_events with check (
  actor_id = (select app.current_person())
  and subject_id = actor_id
  and action in (
    'account.nameChanged', 'account.phoneChanged', 'account.parentContactSaved', 'account.parentContactRemoved'
  )
);

-- One row for each email of the last 24 hours, to stay below what the email provider sends in a day.
-- It holds no address and no person.
create table identity.sent_emails (
  id bigint generated always as identity primary key,
  sent_at timestamptz not null
);
create index on identity.sent_emails (sent_at);
grant select, insert, delete on identity.sent_emails to dse_auth;
