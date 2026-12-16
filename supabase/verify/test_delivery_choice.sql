\set ON_ERROR_STOP on
set client_min_messages = notice;

insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-000000000001','buyer@thames.co.uk'),
  ('a0000000-0000-4000-8000-000000000002','supplier@jos.ng'),
  ('a0000000-0000-4000-8000-000000000003','admin@afrilynq.co.uk'),
  ('a0000000-0000-4000-8000-000000000004','nosy@elsewhere.com');
insert into public.profiles (id, email, platform_role) values
  ('a0000000-0000-4000-8000-000000000001','buyer@thames.co.uk','user'),
  ('a0000000-0000-4000-8000-000000000002','supplier@jos.ng','user'),
  ('a0000000-0000-4000-8000-000000000003','admin@afrilynq.co.uk','admin'),
  ('a0000000-0000-4000-8000-000000000004','nosy@elsewhere.com','user');
insert into public.companies (id, legal_name, country_code) values
  ('c0000000-0000-4000-8000-000000000001','Thames Produce Ltd','GB'),
  ('c0000000-0000-4000-8000-000000000002','Jos Produce Ltd','NG');
insert into public.company_members values
  ('c0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000001'),
  ('c0000000-0000-4000-8000-000000000002','a0000000-0000-4000-8000-000000000002');

-- Nigeria to the UK.
insert into public.orders (id, reference, buyer_company_id, supplier_company_id,
  status, delivery_country_code, total_minor)
values ('0d000000-0000-4000-8000-000000000001','AFL-1',
  'c0000000-0000-4000-8000-000000000001','c0000000-0000-4000-8000-000000000002',
  'awaiting_payment','GB', 250000);

-- Three agents: one that fits, one on the wrong route, one lapsed.
insert into public.carriers (id, slug, name, verification, active,
  insurance_expires_on, origin_countries, destination_countries, transit_days_min)
values
  ('b0000000-0000-4000-8000-000000000001','swift','Swift Freight','verified',true,
    current_date + 200, '{NG}', '{GB,FR}', 12),
  ('b0000000-0000-4000-8000-000000000002','wrong','Wrong Route Ltd','verified',true,
    current_date + 200, '{KE}', '{US}', 8),
  ('b0000000-0000-4000-8000-000000000003','lapsed','Lapsed Haulage','verified',true,
    current_date - 1, '{NG}', '{GB}', 5);

\echo ''
\echo '1. Only agents that can actually do the job are offered'
do $$
declare n int; nm text;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000001',true);
  select count(*) into n from public.agents_for_order('0d000000-0000-4000-8000-000000000001');
  select name into nm from public.agents_for_order('0d000000-0000-4000-8000-000000000001');
  reset role;
  perform chk('one agent matches', n = 1);
  perform chk('and it is the one that runs NG to GB', nm = 'Swift Freight');
end $$;

\echo ''
\echo '2. A stranger is offered nothing and can choose nothing'
do $$
declare n int;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000004',true);
  select count(*) into n from public.agents_for_order('0d000000-0000-4000-8000-000000000001');
  reset role;
  perform chk('no agents offered on somebody else''s order', n = 0);

  perform chk('and choosing is refused',
    refused('a0000000-0000-4000-8000-000000000004',
      'select public.choose_afrilynq_agent(''0d000000-0000-4000-8000-000000000001'',''b0000000-0000-4000-8000-000000000001'')'));
  perform chk('including the outside option',
    refused('a0000000-0000-4000-8000-000000000004',
      'select public.choose_outside_carrier(''0d000000-0000-4000-8000-000000000001'',''Dodgy Haulage'')'));
end $$;

\echo ''
\echo '3. Choosing an AfriLynq agent'
do $$
declare r record;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000001',true);
  perform public.choose_afrilynq_agent('0d000000-0000-4000-8000-000000000001',
    'b0000000-0000-4000-8000-000000000001');
  reset role;

  select * into r from public.order_delivery_choice
   where order_id = '0d000000-0000-4000-8000-000000000001';
  perform chk('recorded as an AfriLynq delivery', r.kind = 'afrilynq');
  perform chk('with the agent attached', r.carrier_id = 'b0000000-0000-4000-8000-000000000001');
  perform chk('and nobody carrying outside-carrier blame', r.proposed_by_side is null);
end $$;

\echo ''
\echo '4. An agent that cannot do the job cannot be chosen'
-- Otherwise the matching is decoration and the booking still happens.
do $$
begin
  perform chk('wrong route refused',
    refused('a0000000-0000-4000-8000-000000000001',
      'select public.choose_afrilynq_agent(''0d000000-0000-4000-8000-000000000001'',''b0000000-0000-4000-8000-000000000002'')'));
  perform chk('lapsed insurance refused',
    refused('a0000000-0000-4000-8000-000000000001',
      'select public.choose_afrilynq_agent(''0d000000-0000-4000-8000-000000000001'',''b0000000-0000-4000-8000-000000000003'')'));
end $$;

\echo ''
\echo '5. The buyer names an outside company, and owns it'
do $$
declare r record;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000001',true);
  perform public.choose_outside_carrier('0d000000-0000-4000-8000-000000000001',
    'Buyer''s Own Freight', 'Apapa', 'Felixstowe', 21::smallint, '+44 7700 900111');
  reset role;

  select * into r from public.order_delivery_choice
   where order_id = '0d000000-0000-4000-8000-000000000001';
  perform chk('recorded as outside', r.kind = 'outside');
  perform chk('the buyer is on the hook', r.proposed_by_side = 'buyer');
  perform chk('ports kept', r.outside_origin_port = 'Apapa'
    and r.outside_destination_port = 'Felixstowe');
  perform chk('transit time kept', r.outside_transit_days = 21);
  perform chk('and the agent was cleared', r.carrier_id is null);
end $$;

\echo ''
\echo '6. The supplier renames it, and the blame moves with them'
-- The last side to put a carrier forward is the one standing behind it.
do $$
declare r record;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000002',true);
  perform public.choose_outside_carrier('0d000000-0000-4000-8000-000000000001',
    'Supplier''s Haulier', 'Lagos', 'Tilbury', 30::smallint);
  reset role;

  select * into r from public.order_delivery_choice
   where order_id = '0d000000-0000-4000-8000-000000000001';
  perform chk('the supplier now carries it', r.proposed_by_side = 'supplier');
  perform chk('and the earlier ports did not linger',
    r.outside_origin_port = 'Lagos' and r.outside_destination_port = 'Tilbury');
end $$;

\echo ''
\echo '7. Nobody can hand their own liability to the other side'
-- The only thing proposed_by_side exists to prevent.
do $$
begin
  perform chk('it is not a parameter anyone can pass',
    (select count(*) from information_schema.parameters
      where specific_schema = 'public'
        and parameter_name ilike '%proposed%') = 0);

  -- And the table itself refuses a direct edit from a party.
  perform refused('a0000000-0000-4000-8000-000000000002',
    'update public.order_delivery_choice set proposed_by_side = ''buyer''
      where order_id = ''0d000000-0000-4000-8000-000000000001''');
  perform chk('a direct rewrite changes nothing',
    (select proposed_by_side from public.order_delivery_choice
      where order_id = '0d000000-0000-4000-8000-000000000001') = 'supplier');
end $$;

\echo ''
\echo '8. One answer about who is answerable'
do $$
declare r record;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000001',true);
  select * into r from public.carrier_answerable_side('0d000000-0000-4000-8000-000000000001');
  reset role;
  perform chk('outside, supplier''s nomination', r.kind = 'outside' and r.side = 'supplier');
  perform chk('named', r.carrier = 'Supplier''s Haulier');
  perform chk('and it says so in words a person can read',
    r.note like '%supplier%' and r.note like '%not checked%');

  -- Back to an agent, and the answer flips.
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000001',true);
  perform public.choose_afrilynq_agent('0d000000-0000-4000-8000-000000000001',
    'b0000000-0000-4000-8000-000000000001');
  select * into r from public.carrier_answerable_side('0d000000-0000-4000-8000-000000000001');
  reset role;
  perform chk('AfriLynq''s agent, AfriLynq''s cover',
    r.kind = 'afrilynq' and r.side is null and r.note like '%covered by the platform%');
  perform chk('and the outside details are gone, not left to confuse',
    (select outside_name from public.order_delivery_choice
      where order_id = '0d000000-0000-4000-8000-000000000001') is null);
end $$;

\echo ''
\echo '9. Rubbish is refused'
do $$
begin
  perform chk('an unnamed outside company',
    refused('a0000000-0000-4000-8000-000000000001',
      'select public.choose_outside_carrier(''0d000000-0000-4000-8000-000000000001'','''')'));
  perform chk('a blank one',
    refused('a0000000-0000-4000-8000-000000000001',
      'select public.choose_outside_carrier(''0d000000-0000-4000-8000-000000000001'',''   '')'));
  perform chk('a signed out visitor',
    refused_anon('select public.choose_outside_carrier(''0d000000-0000-4000-8000-000000000001'',''X Freight'')'));
end $$;

\echo ''
\echo '10. Only the parties and an administrator can read it'
do $$
declare n int;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000004',true);
  select count(*) into n from public.order_delivery_choice;
  reset role;
  perform chk('a stranger sees nothing', n = 0);

  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000002',true);
  select count(*) into n from public.order_delivery_choice;
  reset role;
  perform chk('the supplier sees it', n = 1);

  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000003',true);
  select count(*) into n from public.order_delivery_choice;
  reset role;
  perform chk('an administrator sees it', n = 1);
end $$;
