-- Saved suppliers.
--
-- A buyer finds a supplier they like weeks before they are ready to order,
-- and today the only way back is to remember the name. This is the list that
-- fixes that, and it is the first of the three "Soon" items in the account
-- sidebar to become real.
--
-- Keyed on the person, not on their company. A retailer can browse, enquire
-- and be quoted without a company on file, so making a shortlist wait for one
-- would gate the lightest action on the heaviest requirement. If shared
-- company shortlists are wanted later, that is a second table rather than a
-- change to this one: a private list and a team list are different things and
-- quietly turning one into the other would publish somebody's shortlist to
-- their colleagues.

create table if not exists public.saved_suppliers (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  company_id  uuid not null references public.companies(id) on delete cascade,
  -- Why they saved it. "Good on hibiscus, slow to reply" is worth more to
  -- them in three weeks than the name on its own.
  note        text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),

  constraint saved_suppliers_once unique (user_id, company_id),
  constraint saved_suppliers_note_length check (note is null or length(note) <= 500)
);

comment on table public.saved_suppliers is
  'A buyer''s private shortlist. One row per person per supplier. Never '
  'visible to the supplier: being on somebody''s list is the buyer''s '
  'business and telling the supplier would turn a private note into a lead.';

create index if not exists saved_suppliers_user_idx
  on public.saved_suppliers (user_id, created_at desc);

create index if not exists saved_suppliers_company_idx
  on public.saved_suppliers (company_id);

drop trigger if exists saved_suppliers_touch on public.saved_suppliers;
create trigger saved_suppliers_touch
  before update on public.saved_suppliers
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Reading rules
-- ---------------------------------------------------------------------------
-- Yours and nobody else's, in both directions. In particular a supplier
-- cannot read the rows that name them: there is no policy granting that, and
-- there should not be. A shortlist is a buyer's working note, not a sales
-- signal we hand over.
--
-- There is no admin policy either. An administrator has no business reading
-- who somebody is considering buying from, and leaving the policy out is a
-- stronger statement of that than a rule nobody reads.

alter table public.saved_suppliers enable row level security;

drop policy if exists saved_suppliers_own on public.saved_suppliers;
create policy saved_suppliers_own on public.saved_suppliers
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

revoke all on public.saved_suppliers from anon, authenticated;
grant select, insert, update, delete on public.saved_suppliers to authenticated;

-- ---------------------------------------------------------------------------
-- Saving and unsaving
-- ---------------------------------------------------------------------------
-- A function rather than a plain insert for one reason: pressing the button
-- twice, or on two tabs, must not be an error the person has to understand.
-- The unique constraint makes the second insert fail, so the retry is handled
-- here once instead of in every caller.
--
-- It also refuses to save a supplier that is not publicly listed. Otherwise
-- an id taken from somewhere else could be used to test whether a given
-- company exists on the platform.

create or replace function public.save_supplier(
  p_company_id uuid,
  p_note       text default null
)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to save a supplier';
  end if;

  if not exists (
    select 1 from public.companies c
    where c.id = p_company_id
      and c.verification_status = 'verified'
      and c.is_listed
      and c.company_type in ('supplier', 'both')
  ) then
    raise exception 'That supplier is not available';
  end if;

  insert into public.saved_suppliers (user_id, company_id, note)
  values (auth.uid(), p_company_id, nullif(btrim(p_note), ''))
  on conflict (user_id, company_id) do update
    set note = coalesce(excluded.note, public.saved_suppliers.note),
        updated_at = now();
end;
$$;

revoke all on function public.save_supplier(uuid, text) from anon;
grant execute on function public.save_supplier(uuid, text) to authenticated;

create or replace function public.unsave_supplier(p_company_id uuid)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to change your saved suppliers';
  end if;

  -- user_id in the where clause, not just the policy. This function is
  -- security definer, so row level security does not apply inside it and the
  -- policy would not save us here.
  delete from public.saved_suppliers
   where user_id = auth.uid() and company_id = p_company_id;
end;
$$;

revoke all on function public.unsave_supplier(uuid) from anon;
grant execute on function public.unsave_supplier(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- The list itself
-- ---------------------------------------------------------------------------
-- A view so the page is one query rather than a read followed by a lookup
-- per supplier.
--
-- It runs as owner, with the user filter written out below, and that is a
-- deliberate choice rather than an oversight. companies_public_read only
-- admits a company that is verified and listed. Under security_invoker the
-- join would therefore drop any supplier who has since been unlisted, and
-- still_listed could never be false: the entry would vanish from the
-- shortlist with no explanation, which is the one behaviour this view exists
-- to avoid. A buyer who remembers saving somebody should be told what
-- happened to them.
--
-- What that widens is small and bounded. The filter below admits only rows
-- the reader saved themselves, and the columns are name, place, logo and
-- summary: all of which were public at the moment they saved them.

create or replace view public.saved_suppliers_view as
  select
    s.id,
    s.company_id,
    s.note,
    s.created_at,
    c.slug,
    coalesce(nullif(c.trading_name, ''), c.legal_name) as name,
    c.country_code,
    c.city,
    c.state_or_region,
    c.logo_path,
    c.short_description,
    (c.verification_status = 'verified'
     and c.is_listed
     and c.company_type in ('supplier', 'both'))   as still_listed
  from public.saved_suppliers s
  join public.companies c on c.id = s.company_id
  where s.user_id = auth.uid();

comment on view public.saved_suppliers_view is
  'A person''s shortlist with enough of each company to draw a card. Runs as '
  'owner with its own auth.uid() filter, so that a supplier who has since '
  'been unlisted is flagged rather than silently dropped by '
  'companies_public_read. still_listed is false for those.';

revoke all on public.saved_suppliers_view from anon, authenticated;
grant select on public.saved_suppliers_view to authenticated;
