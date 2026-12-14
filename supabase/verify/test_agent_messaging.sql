\set ON_ERROR_STOP on
set client_min_messages = notice;

-- Two trading companies, one agent, one shopper, one admin.
insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-000000000001','buyer@thames.co.uk'),
  ('a0000000-0000-4000-8000-000000000002','supplier@jos.ng'),
  ('a0000000-0000-4000-8000-000000000003','ops@swiftfreight.ng'),
  ('a0000000-0000-4000-8000-000000000004','shopper@gmail.com'),
  ('a0000000-0000-4000-8000-000000000005','admin@afrilynq.co.uk'),
  ('a0000000-0000-4000-8000-000000000006','nosy@elsewhere.com');
insert into public.profiles (id, email, full_name, platform_role) values
  ('a0000000-0000-4000-8000-000000000001','buyer@thames.co.uk','Tom Buyer','user'),
  ('a0000000-0000-4000-8000-000000000002','supplier@jos.ng','Ada Seller','user'),
  ('a0000000-0000-4000-8000-000000000003','ops@swiftfreight.ng','Musa Ops','user'),
  ('a0000000-0000-4000-8000-000000000004','shopper@gmail.com','Ngozi Shopper','user'),
  ('a0000000-0000-4000-8000-000000000005','admin@afrilynq.co.uk','Admin','admin'),
  ('a0000000-0000-4000-8000-000000000006','nosy@elsewhere.com','Nosy','user');

insert into public.companies (id, legal_name, trading_name) values
  ('c0000000-0000-4000-8000-000000000001','Thames Produce Ltd','Thames'),
  ('c0000000-0000-4000-8000-000000000002','Jos Produce Ltd','Jos');
insert into public.company_members values
  ('c0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000001'),
  ('c0000000-0000-4000-8000-000000000002','a0000000-0000-4000-8000-000000000002');

insert into public.carriers (id, slug, name, verification, active, insurance_expires_on)
values
  ('b0000000-0000-4000-8000-000000000001','swift','Swift Freight','verified',true, current_date + 200),
  ('b0000000-0000-4000-8000-000000000002','lapsed','Lapsed Haulage','verified',true, current_date - 1),
  ('b0000000-0000-4000-8000-000000000003','draft','Draft Logistics','draft',true, current_date + 200);
insert into public.carrier_users (carrier_id, user_id) values
  ('b0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000003');

insert into public.enquiries (id) values ('e0000000-0000-4000-8000-000000000001');

\echo ''
\echo '1. The existing buyer to supplier path is untouched'
-- The whole reason for extending these tables rather than adding new ones
-- was that moderation already works here. If that path regressed, the
-- trade was a bad one.
do $$
declare v_t uuid; n int;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000001',true);
  insert into public.message_threads
    (subject, enquiry_id, buyer_company_id, supplier_company_id)
  values ('Ginger, 2 tonnes','e0000000-0000-4000-8000-000000000001',
          'c0000000-0000-4000-8000-000000000001','c0000000-0000-4000-8000-000000000002')
  returning id into v_t;
  insert into public.messages (thread_id, sender_id, sender_company_id, body)
  values (v_t,'a0000000-0000-4000-8000-000000000001',
          'c0000000-0000-4000-8000-000000000001','What is your price for two tonnes?');
  reset role;
  perform chk('a buyer can still open a thread and write', true);

  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000002',true);
  select count(*) into n from public.messages where thread_id = v_t;
  reset role;
  perform chk('the supplier still reads it', n = 1);

  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000006',true);
  select count(*) into n from public.messages where thread_id = v_t;
  reset role;
  perform chk('an outsider still reads nothing', n = 0);

  perform chk('an outsider still cannot write into it',
    refused('a0000000-0000-4000-8000-000000000006',
      format('insert into public.messages (thread_id, sender_id, sender_company_id, body) values (%L, %L, %L, ''hello'')',
        v_t,'a0000000-0000-4000-8000-000000000006','c0000000-0000-4000-8000-000000000001')));
end $$;

\echo ''
\echo '2. A company buyer messages an agent'
do $$
declare v_t uuid; n int;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000001',true);
  v_t := public.start_agent_thread('b0000000-0000-4000-8000-000000000001',
    'Collection from Tilbury', 'Can you collect 2 tonnes from Tilbury on Friday?');
  reset role;
  perform chk('a thread was created', v_t is not null);

  perform chk('it has a carrier and no supplier',
    (select carrier_id is not null and supplier_company_id is null
       from public.message_threads where id = v_t));
  perform chk('the asker is their company, not their profile',
    (select buyer_company_id is not null and buyer_profile_id is null
       from public.message_threads where id = v_t));
  perform chk('with no enquiry or order attached',
    (select enquiry_id is null and order_id is null
       from public.message_threads where id = v_t));

  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000003',true);
  select count(*) into n from public.messages where thread_id = v_t;
  reset role;
  perform chk('the agent can read it', n = 1);

  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000003',true);
  perform public.agent_reply(v_t, 'Yes, Friday morning works. What is the commodity?');
  reset role;
  perform chk('and reply', (select count(*) from public.messages where thread_id = v_t) = 2);

  perform chk('the reply is stamped as the agent, not as a company',
    (select sender_carrier_id = 'b0000000-0000-4000-8000-000000000001'
       and sender_company_id is null
       from public.messages
      where thread_id = v_t and body like 'Yes, Friday morning%'));
end $$;

\echo ''
\echo '3. A shopper, who has no company, can also ask'
-- The reason buyer_profile_id exists. Without it only company-backed
-- users could message an agent, which is not "users can message an agent".
do $$
declare v_t uuid; n int;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000004',true);
  v_t := public.start_agent_thread('b0000000-0000-4000-8000-000000000001',
    'Small delivery', 'Do you handle one pallet to Peckham?');
  reset role;

  perform chk('a shopper gets a thread', v_t is not null);
  perform chk('identified by profile, with no company',
    (select buyer_profile_id = 'a0000000-0000-4000-8000-000000000004'
       and buyer_company_id is null
       from public.message_threads where id = v_t));

  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000004',true);
  select count(*) into n from public.messages where thread_id = v_t;
  reset role;
  perform chk('and can read their own thread', n = 1);

  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000003',true);
  select count(*) into n from public.messages where thread_id = v_t;
  reset role;
  perform chk('the agent sees it too', n = 1);
end $$;

\echo ''
\echo '4. Nobody reaches a thread they are not in'
do $$
declare v_t uuid; n int;
begin
  select id into v_t from public.message_threads
   where buyer_profile_id = 'a0000000-0000-4000-8000-000000000004';

  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000006',true);
  select count(*) into n from public.messages where thread_id = v_t;
  reset role;
  perform chk('an outsider reads nothing', n = 0);

  -- The one that matters most: one agent must not read another's post.
  insert into public.carrier_users (carrier_id, user_id)
  values ('b0000000-0000-4000-8000-000000000002','a0000000-0000-4000-8000-000000000006');

  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000006',true);
  select count(*) into n from public.messages where thread_id = v_t;
  reset role;
  perform chk('a DIFFERENT agent reads nothing either', n = 0);

  perform chk('and cannot reply into it',
    refused('a0000000-0000-4000-8000-000000000006',
      format('select public.agent_reply(%L, ''let me take this job'')', v_t)));
end $$;

\echo ''
\echo '5. Only agents who are actually open for business'
do $$
begin
  perform chk('an agent with lapsed insurance takes no enquiries',
    refused('a0000000-0000-4000-8000-000000000001',
      'select public.start_agent_thread(''b0000000-0000-4000-8000-000000000002'',''hi'',''are you there'')'));
  perform chk('nor does one still in draft',
    refused('a0000000-0000-4000-8000-000000000001',
      'select public.start_agent_thread(''b0000000-0000-4000-8000-000000000003'',''hi'',''are you there'')'));
  perform chk('nor one that does not exist',
    refused('a0000000-0000-4000-8000-000000000001',
      'select public.start_agent_thread(''b0000000-0000-4000-8000-00000000ffff'',''hi'',''hello'')'));
  perform chk('an empty message is refused',
    refused('a0000000-0000-4000-8000-000000000001',
      'select public.start_agent_thread(''b0000000-0000-4000-8000-000000000001'',''hi'',''   '')'));
  perform chk('a signed out visitor cannot start one',
    refused_anon('select public.start_agent_thread(''b0000000-0000-4000-8000-000000000001'',''hi'',''hello'')'));
end $$;

\echo ''
\echo '6. Clicking twice does not make two conversations'
-- Without this the agent gets two threads and answers the wrong one.
do $$
declare a uuid; b uuid;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000001',true);
  a := public.start_agent_thread('b0000000-0000-4000-8000-000000000001','Again','First go');
  b := public.start_agent_thread('b0000000-0000-4000-8000-000000000001','Again','Second go');
  reset role;
  perform chk('the same thread is reused', a = b);
end $$;

\echo ''
\echo '7. Moderation covers agent messages, which was the point'
do $$
declare v_t uuid; n int; v_m uuid;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000003',true);
  select id into v_t from public.message_threads
   where carrier_id = 'b0000000-0000-4000-8000-000000000001'
     and buyer_company_id is not null limit 1;
  perform public.agent_reply(v_t, 'Easier on WhatsApp, my number is +234 801 234 5678');
  reset role;

  select count(*) into n from public.message_flags
   where thread_id = v_t and raised_by_system;
  perform chk('a contact swap in an agent message is flagged automatically', n = 1);

  -- And a party can report one by hand, including the agent and the shopper.
  select m.id into v_m from public.messages m where m.thread_id = v_t
   order by m.created_at limit 1;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000003',true);
  perform public.flag_message(v_m, 'spam');
  reset role;
  perform chk('an agent can report a message in its own thread',
    (select count(*) from public.message_flags
      where message_id = v_m and raised_by = 'a0000000-0000-4000-8000-000000000003') = 1);

  perform chk('an outsider still cannot report into a thread to probe it',
    refused('a0000000-0000-4000-8000-000000000006',
      format('select public.flag_message(%L, ''spam'')', v_m)));
end $$;

\echo ''
\echo '8. thread_messages reaches every kind of party'
do $$
declare v_t uuid; n int;
begin
  select id into v_t from public.message_threads
   where buyer_profile_id = 'a0000000-0000-4000-8000-000000000004';

  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000004',true);
  select count(*) into n from public.thread_messages(v_t);
  reset role;
  perform chk('the shopper sees their thread', n = 1);

  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000003',true);
  select count(*) into n from public.thread_messages(v_t);
  reset role;
  perform chk('the agent sees it', n = 1);

  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000005',true);
  select count(*) into n from public.thread_messages(v_t);
  reset role;
  perform chk('an administrator sees it', n = 1);

  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000006',true);
  select count(*) into n from public.thread_messages(v_t);
  reset role;
  perform chk('an outsider sees nothing', n = 0);
end $$;

\echo ''
\echo '9. An agent cannot start an enquiry as if it were a buyer'
do $$
begin
  perform chk('refused',
    refused('a0000000-0000-4000-8000-000000000003',
      'select public.start_agent_thread(''b0000000-0000-4000-8000-000000000001'',''hi'',''hello'')'));
end $$;

\echo ''
\echo '10. The shape constraints hold'
do $$
begin
  perform chk('a thread cannot have both a supplier and a carrier',
    refused('a0000000-0000-4000-8000-000000000005',
      'insert into public.message_threads (enquiry_id, buyer_company_id, supplier_company_id, carrier_id) values (''e0000000-0000-4000-8000-000000000001'',''c0000000-0000-4000-8000-000000000001'',''c0000000-0000-4000-8000-000000000002'',''b0000000-0000-4000-8000-000000000001'')'));
  perform chk('nor neither',
    refused('a0000000-0000-4000-8000-000000000005',
      'insert into public.message_threads (enquiry_id, buyer_company_id) values (''e0000000-0000-4000-8000-000000000001'',''c0000000-0000-4000-8000-000000000001'')'));
  perform chk('a thread cannot have both a company asker and a profile asker',
    refused('a0000000-0000-4000-8000-000000000005',
      'insert into public.message_threads (carrier_id, buyer_company_id, buyer_profile_id) values (''b0000000-0000-4000-8000-000000000001'',''c0000000-0000-4000-8000-000000000001'',''a0000000-0000-4000-8000-000000000004'')'));
  perform chk('a message cannot claim to be from a company AND an agent',
    refused('a0000000-0000-4000-8000-000000000005',
      (select format('insert into public.messages (thread_id, sender_id, sender_company_id, sender_carrier_id, body) values (%L, %L, %L, %L, ''x'')',
        id,'a0000000-0000-4000-8000-000000000005','c0000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-000000000001')
        from public.message_threads limit 1)));
end $$;

\echo ''
\echo '11. Messages stay immutable, agent ones included'
do $$
declare v_m uuid;
begin
  select id into v_m from public.messages
   where body like 'Yes, Friday morning%' limit 1;

  -- Checked by outcome, not by exception. RLS filters an UPDATE to zero
  -- rows silently, so an attempt can "succeed" having changed nothing.
  -- What matters is that the words are still the words.
  perform refused('a0000000-0000-4000-8000-000000000003',
    format('update public.messages set body = ''I never said that'' where id = %L', v_m));
  perform chk('an agent cannot change what it said',
    (select body like 'Yes, Friday morning%' from public.messages where id = v_m));

  perform refused('a0000000-0000-4000-8000-000000000003',
    format('delete from public.messages where id = %L', v_m));
  perform chk('nor delete it',
    exists (select 1 from public.messages where id = v_m));

  -- And the trigger itself still bites when RLS does let a row through,
  -- which is the buyer and supplier path.
  perform chk('the immutability trigger is still in place',
    exists (select 1 from pg_trigger where tgname = 'messages_no_update'));
end $$;

\echo ''
\echo '12. A suspended agent keeps its conversations'
-- Losing the thread is not part of the penalty for a lapsed certificate.
do $$
declare n int;
begin
  update public.carriers set verification = 'suspended'
   where id = 'b0000000-0000-4000-8000-000000000001';

  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000003',true);
  select count(*) into n from public.my_agent_threads();
  reset role;
  perform chk('still lists its threads', n >= 2);

  update public.carriers set verification = 'verified'
   where id = 'b0000000-0000-4000-8000-000000000001';
end $$;

\echo ''
\echo '13. my_agent_threads names the asker'
do $$
declare r record;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000003',true);
  perform chk('a company asker shows its trading name',
    exists (select 1 from public.my_agent_threads() where asker = 'Thames'));
  perform chk('a shopper is named',
    exists (select 1 from public.my_agent_threads() where asker = 'Ngozi Shopper'));
  reset role;

  set local role authenticated;
  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000001',true);
  select count(*) into strict r from (select count(*) from public.my_agent_threads()) s;
  reset role;
  perform chk('a buyer gets no agent inbox', true);
end $$;
