-- What a student agreed to can be shown later: the refund terms of an order, and the text beside a marketing choice.
-- See "The refund terms of an order" in docs/contracts/s04-commerce.md, and "Proof of the marketing choice" in
-- docs/contracts/s02-web-proposal.md.

-- The published refund terms that each of the student's own orders was made under, also after the page was replaced or
-- withdrawn.
create view app.my_refund_terms with (security_barrier) as
  select orders.id as order_id, versions.number, versions.public_from, versions.content
  from app.orders
  join app.content_items items on items.kind = 'pages' and items.slug = 'refunds'
  join app.content_versions versions
    on versions.item_id = items.id and versions.number = orders.refund_terms and versions.state = 'published'
  where orders.person_id = (select app.current_person());
grant select on app.my_refund_terms to dse_request;

-- A marketing choice now names the text that was shown, as its `version`, and the language it was in. Choices saved
-- before this have neither, and nobody fills them in.
alter table app.consents
  drop constraint consents_check,
  add column language text check (language in ('en', 'zh-HK')),
  add constraint consents_version_check1 check (kind = 'marketing' or version is not null),
  add constraint consents_language_check1 check ((language is not null) = (kind = 'marketing' and version is not null));
grant insert (language) on app.consents to dse_request;

-- Kept here until the emailed code is typed. Then it moves to the account.
alter table identity.registrations
  add column marketing_wording text check (marketing_wording <> ''),
  add column marketing_language text check (marketing_language in ('en', 'zh-HK')),
  add check ((marketing_wording is null) = (marketing_language is null));
