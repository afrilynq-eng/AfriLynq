create extension if not exists pgcrypto;
create schema if not exists auth;
create schema if not exists app;
create table auth.users (id uuid primary key, email text);
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid; $$;
create or replace function app.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at := now(); return new; end; $$;
create table public.profiles (id uuid primary key references auth.users(id),
  email text, full_name text, platform_role text not null default 'user');
create or replace function app.is_platform_admin(uid uuid default auth.uid())
returns boolean language sql security definer set search_path = public, app stable as $$
  select exists (select 1 from public.profiles p where p.id=uid and p.platform_role='admin'); $$;
create table public.companies (id uuid primary key default gen_random_uuid(), legal_name text, trading_name text);
create table public.company_members (company_id uuid references public.companies(id),
  user_id uuid references auth.users(id), primary key (company_id, user_id));
create or replace function app.company_ids_for(uid uuid default auth.uid())
returns setof uuid language sql security definer set search_path = public, app stable as $$
  select company_id from public.company_members where user_id = uid; $$;
create table public.enquiries (id uuid primary key default gen_random_uuid());
create table public.orders (id uuid primary key default gen_random_uuid());
create table public.message_threads (
  id uuid primary key default gen_random_uuid(), subject text,
  enquiry_id uuid references public.enquiries(id) on delete cascade,
  order_id uuid references public.orders(id) on delete cascade,
  buyer_company_id uuid not null references public.companies(id) on delete cascade,
  supplier_company_id uuid not null references public.companies(id) on delete cascade,
  last_message_at timestamptz, is_closed boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.message_threads(id) on delete cascade,
  sender_id uuid not null references public.profiles(id),
  sender_company_id uuid not null references public.companies(id),
  body text not null, attachment_paths text[] not null default '{}',
  read_by_buyer_at timestamptz, read_by_supplier_at timestamptz,
  created_at timestamptz not null default now(),
  constraint messages_body_not_empty check (length(trim(body)) > 0));
-- Verbatim in spirit: messages cannot be edited or deleted.
create or replace function app.block_message_mutation() returns trigger
language plpgsql as $$ begin
  raise exception 'Messages cannot be edited or deleted.' using errcode='check_violation';
end; $$;
create trigger messages_no_update before update or delete on public.messages
  for each row execute function app.block_message_mutation();
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
end $$;
grant usage on schema public, app, auth to anon, authenticated;
grant select on all tables in schema public to anon, authenticated;
grant execute on function auth.uid(), app.is_platform_admin(uuid), app.company_ids_for(uuid) to anon, authenticated;

-- The delivery agent side.
create table public.carriers (
  id uuid primary key default gen_random_uuid(), slug text unique,
  name text, legal_name text, verification text not null default 'draft',
  active boolean not null default true, insurance_expires_on date);
create table public.carrier_users (
  id uuid primary key default gen_random_uuid(),
  carrier_id uuid not null references public.carriers(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  active boolean not null default true);
create or replace function app.agent_id_for(uid uuid default auth.uid())
returns uuid language sql security definer set search_path = public, app stable as $$
  select cu.carrier_id from public.carrier_users cu
   where cu.user_id = uid and cu.active limit 1; $$;
create or replace function app.agent_is_listable(
  p_verification text, p_active boolean, p_expires date)
returns boolean language sql immutable as $$
  select p_verification = 'verified' and p_active
     and (p_expires is null or p_expires >= current_date); $$;
create or replace function app.is_member_of(cid uuid, uid uuid default auth.uid())
returns boolean language sql security definer set search_path = public, app stable as $$
  select exists (select 1 from public.company_members m
    where m.company_id = cid and m.user_id = uid); $$;

-- message_flags, so the auto-flag trigger has somewhere to write.
create table public.message_flags (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.messages(id) on delete cascade,
  thread_id uuid not null references public.message_threads(id) on delete cascade,
  raised_by uuid references public.profiles(id),
  raised_by_system boolean not null default false,
  reason text not null, note text, status text not null default 'open',
  withheld boolean not null default false,
  decision_note text, decided_by uuid references public.profiles(id),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now());
create unique index message_flags_one_per_person on public.message_flags
  (message_id, coalesce(raised_by, '00000000-0000-0000-0000-000000000000'::uuid));
create or replace function app.looks_like_contact_swap(p text)
returns boolean language sql immutable as $$
  select p ~* '(whats ?app|telegram|\\+?[0-9][0-9 ()-]{8,})'; $$;
create or replace function app.flag_message_on_insert() returns trigger
language plpgsql security definer set search_path = public, app as $$
begin
  if app.looks_like_contact_swap(new.body) then
    insert into public.message_flags (message_id, thread_id, raised_by_system, reason, note)
    values (new.id, new.thread_id, true, 'off_platform', 'Raised automatically.')
    on conflict do nothing;
  end if; return new;
end; $$;
create trigger messages_autoflag after insert on public.messages
  for each row execute function app.flag_message_on_insert();

-- The EXISTING policies, copied verbatim from 20260904090400, so the test
-- can prove the buyer-to-supplier path is unchanged.
alter table public.message_threads enable row level security;
alter table public.messages enable row level security;
create policy message_threads_party_all on public.message_threads
  for all to authenticated
  using (buyer_company_id in (select app.company_ids_for(auth.uid()))
    or supplier_company_id in (select app.company_ids_for(auth.uid()))
    or app.is_platform_admin())
  with check (app.is_member_of(buyer_company_id)
    or app.is_member_of(supplier_company_id) or app.is_platform_admin());
create policy messages_party_read on public.messages
  for select to authenticated
  using (exists (select 1 from public.message_threads t
    where t.id = messages.thread_id
      and (t.buyer_company_id in (select app.company_ids_for(auth.uid()))
        or t.supplier_company_id in (select app.company_ids_for(auth.uid()))
        or app.is_platform_admin())));
create policy messages_party_insert on public.messages
  for insert to authenticated
  with check (sender_id = auth.uid() and app.is_member_of(sender_company_id)
    and exists (select 1 from public.message_threads t
      where t.id = messages.thread_id and t.is_closed = false
        and sender_company_id in (t.buyer_company_id, t.supplier_company_id)));
grant select, insert, update on public.message_threads, public.messages,
  public.message_flags to authenticated;
grant execute on function app.agent_id_for(uuid), app.is_member_of(uuid, uuid)
  to anon, authenticated;

create or replace function refused_anon(sql text) returns boolean
language plpgsql as $$ begin
  begin set local role anon; execute sql; reset role; return false;
  exception when others then reset role; return true; end; end $$;

create or replace function chk(label text, ok boolean) returns void
language plpgsql as $$ begin
  if ok then raise notice 'ok    %', label; else raise warning 'FAIL  %', label; end if; end; $$;
create or replace function refused(uid uuid, stmt text) returns boolean
language plpgsql as $$ begin
  execute 'set local role authenticated';
  perform set_config('request.jwt.claim.sub', coalesce(uid::text,''), true);
  begin execute stmt; exception when others then reset role; return true; end;
  reset role; return false; end; $$;
