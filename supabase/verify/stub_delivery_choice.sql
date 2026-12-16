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


-- Orders, companies with a country, depots and the carrier fields this
-- migration actually matches on.
alter table public.companies add column if not exists country_code char(2);
create table if not exists public.countries (code char(2) primary key);
create table if not exists public.currencies (code char(3) primary key);
insert into public.currencies values ('GBP') on conflict do nothing;
create type app.order_status as enum
  ('awaiting_payment','confirmed','shipped','delivered','completed','cancelled');
alter table public.orders
  add column if not exists reference text,
  add column if not exists buyer_company_id uuid references public.companies(id),
  add column if not exists supplier_company_id uuid references public.companies(id),
  add column if not exists status app.order_status not null default 'awaiting_payment',
  add column if not exists currency char(3) default 'GBP',
  add column if not exists total_minor bigint default 0,
  add column if not exists delivery_country_code char(2),
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();
alter table public.carriers
  add column if not exists origin_countries char(2)[] not null default '{}',
  add column if not exists destination_countries char(2)[] not null default '{}',
  add column if not exists modes text[] not null default '{}',
  add column if not exists chilled boolean not null default false,
  add column if not exists transit_days_min smallint;
create table if not exists public.carrier_depots (
  id uuid primary key default gen_random_uuid(),
  carrier_id uuid not null references public.carriers(id) on delete cascade,
  country_code char(2), active boolean not null default true);
create or replace function app.order_side(p_order_id uuid, p_uid uuid default auth.uid())
returns text language sql stable security definer set search_path = public, app as $f$
  select case
    when o.buyer_company_id in (select app.company_ids_for(p_uid)) then 'buyer'
    when o.supplier_company_id in (select app.company_ids_for(p_uid)) then 'supplier'
    else null end
  from public.orders o where o.id = p_order_id; $f$;
grant execute on function app.order_side(uuid, uuid) to authenticated, service_role;
grant select, insert, update on public.orders, public.carrier_depots to authenticated;

create or replace function refused_anon(sql text) returns boolean
language plpgsql as $f$ begin
  begin set local role anon; execute sql; reset role; return false;
  exception when others then reset role; return true; end; end $f$;

create or replace function chk(label text, ok boolean) returns void
language plpgsql as $f$ begin
  if ok then raise notice 'ok    %', label;
  else raise warning 'FAIL  %', label; end if; end $f$;

create or replace function refused(uid uuid, sql text) returns boolean
language plpgsql as $f$ begin
  begin
    set local role authenticated;
    perform set_config('request.jwt.claim.sub', uid::text, true);
    execute sql;
    reset role;
    return false;
  exception when others then reset role; return true; end; end $f$;
