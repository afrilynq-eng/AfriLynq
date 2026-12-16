\set ON_ERROR_STOP on
set client_min_messages = notice;

insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-000000000001','buyer@thames.co.uk'),
  ('a0000000-0000-4000-8000-000000000002','supplier@jos.ng'),
  ('a0000000-0000-4000-8000-000000000003','admin@afrilynq.co.uk');
insert into public.profiles (id, email, platform_role) values
  ('a0000000-0000-4000-8000-000000000001','buyer@thames.co.uk','user'),
  ('a0000000-0000-4000-8000-000000000002','supplier@jos.ng','user'),
  ('a0000000-0000-4000-8000-000000000003','admin@afrilynq.co.uk','admin');
insert into public.companies (id, legal_name, country_code) values
  ('c0000000-0000-4000-8000-000000000001','Thames Produce Ltd','GB'),
  ('c0000000-0000-4000-8000-000000000002','Jos Produce Ltd','NG');
insert into public.company_members values
  ('c0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000001'),
  ('c0000000-0000-4000-8000-000000000002','a0000000-0000-4000-8000-000000000002');
insert into public.carriers (id, slug, name, verification, active,
  insurance_expires_on, origin_countries, destination_countries, transit_days_min)
values ('b0000000-0000-4000-8000-000000000001','swift','Swift Freight','verified',
  true, current_date + 200, '{NG}', '{GB}', 12);

-- Four identical orders at 250000, so only the arrangement differs.
insert into public.orders (id, reference, buyer_company_id, supplier_company_id,
  status, delivery_country_code, total_minor)
select ('0d000000-0000-4000-8000-00000000000' || n)::uuid, 'AFL-' || n,
  'c0000000-0000-4000-8000-000000000001','c0000000-0000-4000-8000-000000000002',
  'awaiting_payment','GB', 250000
from generate_series(1,4) n;

insert into public.disputes (id, order_id, raised_by)
select ('d1000000-0000-4000-8000-00000000000' || n)::uuid,
  ('0d000000-0000-4000-8000-00000000000' || n)::uuid,
  'a0000000-0000-4000-8000-000000000001'
from generate_series(1,4) n;

create or replace function sug(p uuid) returns record
language plpgsql as $$
declare r record; begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000003',true);
  select * into r from public.dispute_suggestion(p);
  reset role;
  return r;
end $$;

\echo ''
\echo '1. No category, no suggestion, and it says why'
do $$
declare r record;
begin
  r := sug('d1000000-0000-4000-8000-000000000001');
  perform chk('no answerable party guessed at', r.answerable is null);
  perform chk('marked as needing a person', r.needs_judgment);
  perform chk('and it explains what is missing',
    r.basis[1] like '%No category has been set%');
end $$;

\echo ''
\echo '2. Supplier fault: the buyer is made whole'
do $$
declare r record;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000003',true);
  perform public.set_dispute_category('d1000000-0000-4000-8000-000000000001','packaging');
  reset role;

  r := sug('d1000000-0000-4000-8000-000000000001');
  perform chk('supplier answers', r.answerable = 'supplier');
  perform chk('full refund', r.refund_minor = 250000);
  perform chk('nothing released', r.release_minor = 0);
  perform chk('and the reason is quotable',
    r.basis[1] like '%Packaging failures trace back%');
end $$;

\echo ''
\echo '3. Carrier fault with an AfriLynq agent: platform stands behind it'
do $$
declare r record;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000001',true);
  perform public.choose_afrilynq_agent('0d000000-0000-4000-8000-000000000002',
    'b0000000-0000-4000-8000-000000000001');
  reset role;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000003',true);
  perform public.set_dispute_category('d1000000-0000-4000-8000-000000000002','not_delivered');
  reset role;

  r := sug('d1000000-0000-4000-8000-000000000002');
  perform chk('the carrier answers', r.answerable = 'carrier');
  perform chk('buyer made whole', r.refund_minor = 250000);
  perform chk('and we go after the agent', r.headline like '%claim against the agent%');
  perform chk('because AfriLynq put them forward',
    array_to_string(r.basis,' ') like '%AfriLynq put this agent forward%');
end $$;

\echo ''
\echo '4. Same fault, outside carrier the SUPPLIER named'
do $$
declare r record;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000002',true);
  perform public.choose_outside_carrier('0d000000-0000-4000-8000-000000000003',
    'Lagos Atlantic Cargo');
  reset role;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000003',true);
  perform public.set_dispute_category('d1000000-0000-4000-8000-000000000003','not_delivered');
  reset role;

  r := sug('d1000000-0000-4000-8000-000000000003');
  perform chk('the SUPPLIER answers, not the carrier', r.answerable = 'supplier');
  perform chk('buyer made whole', r.refund_minor = 250000);
  perform chk('and it names who nominated them',
    array_to_string(r.basis,' ') like '%supplier put Lagos Atlantic Cargo forward%');
end $$;

\echo ''
\echo '5. Same fault again, outside carrier the BUYER named'
-- The one that inverts. Identical order, identical failure, opposite money.
do $$
declare r record;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000001',true);
  perform public.choose_outside_carrier('0d000000-0000-4000-8000-000000000004',
    'Buyer''s Own Freight');
  reset role;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000003',true);
  perform public.set_dispute_category('d1000000-0000-4000-8000-000000000004','not_delivered');
  reset role;

  r := sug('d1000000-0000-4000-8000-000000000004');
  perform chk('the BUYER answers', r.answerable = 'buyer');
  perform chk('no refund', r.refund_minor = 0);
  perform chk('the supplier is paid', r.release_minor = 250000);
  perform chk('and the buyer is told to pursue their own carrier',
    r.headline like '%pursues the carrier they chose%');
end $$;

\echo ''
\echo '6. Nobody is at fault'
do $$
declare r record;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000003',true);
  perform public.set_dispute_category('d1000000-0000-4000-8000-000000000001','customs_hold');
  reset role;

  r := sug('d1000000-0000-4000-8000-000000000001');
  perform chk('nobody answers', r.answerable = 'nobody');
  perform chk('no money moves', r.refund_minor = 0);
  perform chk('but the buyer is still told',
    array_to_string(r.basis,' ') like '%should still be told%');
end $$;

\echo ''
\echo '7. Carrier fault with no delivery choice on file'
-- Nothing recorded means nothing to be confident about.
do $$
declare r record;
begin
  delete from public.order_delivery_choice
   where order_id = '0d000000-0000-4000-8000-000000000002';
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000003',true);
  perform public.set_dispute_category('d1000000-0000-4000-8000-000000000002','lost_damaged');
  reset role;

  r := sug('d1000000-0000-4000-8000-000000000002');
  perform chk('it says so rather than guessing', r.needs_judgment);
  perform chk('and names the gap',
    array_to_string(r.basis,' ') like '%no record of who put the carrier forward%');
end $$;

\echo ''
\echo '8. An unsettled category does not look decided'
do $$
declare r record;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000003',true);
  perform public.set_dispute_category('d1000000-0000-4000-8000-000000000001','late');
  reset role;

  r := sug('d1000000-0000-4000-8000-000000000001');
  perform chk('flagged for judgment', r.needs_judgment);
  perform chk('and says to check the quotation',
    array_to_string(r.basis,' ') like '%delivery date was contracted%');
  perform chk('with the figure called a starting point',
    array_to_string(r.basis,' ') like '%starting point%');
end $$;

\echo ''
\echo '9. Flagged messages are surfaced, without changing the rule'
do $$
declare r record; before_refund bigint;
begin
  r := sug('d1000000-0000-4000-8000-000000000004');
  before_refund := r.refund_minor;

  insert into public.message_threads (id, buyer_company_id, supplier_company_id, order_id)
  values ('f0000000-0000-4000-8000-000000000001',
    'c0000000-0000-4000-8000-000000000001','c0000000-0000-4000-8000-000000000002',
    '0d000000-0000-4000-8000-000000000004');
  insert into public.message_flags (thread_id, reason)
  values ('f0000000-0000-4000-8000-000000000001','off_platform');

  r := sug('d1000000-0000-4000-8000-000000000004');
  perform chk('the reader is told to look', array_to_string(r.basis,' ') like '%flagged messages%');
  perform chk('and the suggestion did not move', r.refund_minor = before_refund);
end $$;

\echo ''
\echo '10. Only an administrator sees a suggestion'
do $$
begin
  perform chk('a buyer cannot',
    refused('a0000000-0000-4000-8000-000000000001',
      'select * from public.dispute_suggestion(''d1000000-0000-4000-8000-000000000004'')'));
  perform chk('nor a supplier',
    refused('a0000000-0000-4000-8000-000000000002',
      'select * from public.dispute_suggestion(''d1000000-0000-4000-8000-000000000004'')'));
  perform chk('nor can a trader set a category',
    refused('a0000000-0000-4000-8000-000000000001',
      'select public.set_dispute_category(''d1000000-0000-4000-8000-000000000004'',''packaging'')'));
end $$;

\echo ''
\echo '11. What was suggested is kept beside what was decided'
do $$
declare d public.disputes%rowtype;
begin
  -- Settled against the suggestion: 0 was suggested, a full refund given.
  update public.disputes
     set status = 'resolved', refund_minor = 250000, release_minor = 0,
         commission_minor = 0, currency = 'GBP',
         resolved_by = 'a0000000-0000-4000-8000-000000000003', resolved_at = now()
   where id = 'd1000000-0000-4000-8000-000000000004';

  select * into d from public.disputes where id = 'd1000000-0000-4000-8000-000000000004';
  perform chk('the suggestion was stored', d.suggested_refund_minor = 0);
  perform chk('along with who it said answers', d.suggested_answerable = 'buyer');
  perform chk('and that it was overruled', d.followed_suggestion = false);
end $$;
