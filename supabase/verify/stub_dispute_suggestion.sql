-- Disputes, threads with an order, and flags: the pieces the suggestion
-- reads that the delivery-choice stub does not already have.
create table if not exists public.disputes (
  id uuid primary key default gen_random_uuid(),
  reference text not null default 'DSP-1',
  order_id uuid not null references public.orders(id),
  raised_by uuid references public.profiles(id),
  raised_side text not null default 'buyer',
  reason text not null default 'Nothing arrived',
  status text not null default 'open',
  refund_minor bigint, release_minor bigint, commission_minor bigint,
  currency char(3), resolution_note text,
  resolved_by uuid references public.profiles(id), resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now());

alter table public.message_threads add column if not exists order_id uuid;
create table if not exists public.message_flags (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid references public.message_threads(id),
  message_id uuid, reason text);
grant select, insert, update on public.disputes to authenticated;
