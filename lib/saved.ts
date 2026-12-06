/**
 * Saved suppliers.
 *
 * A buyer's private shortlist. The supplier is never told they are on one,
 * and there is no policy that would let them find out: being considered is
 * the buyer's business, and turning that into a sales signal would make
 * people stop saving anybody.
 *
 * Everything here runs through the signed in session. saved_suppliers_view
 * filters on auth.uid() itself, so none of these functions has to remember
 * to, and a mistake here cannot widen what comes back.
 */

import { sessionClient, isConfigured, currentUser } from "@/lib/supabase-server";

const LOGO_BASE = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/company-public`;

export interface SavedSupplier {
  id: string;
  companyId: string;
  slug: string | null;
  name: string;
  countryCode: string | null;
  city: string | null;
  region: string | null;
  logoUrl: string | null;
  shortDescription: string | null;
  note: string | null;
  savedAt: string;
  /** False once the supplier has been unlisted or has lost verification. */
  stillListed: boolean;
}

interface Row {
  id: string;
  company_id: string;
  note: string | null;
  created_at: string;
  slug: string | null;
  name: string;
  country_code: string | null;
  city: string | null;
  state_or_region: string | null;
  logo_path: string | null;
  short_description: string | null;
  still_listed: boolean;
}

export async function savedSuppliers(): Promise<SavedSupplier[]> {
  if (!isConfigured()) return [];
  const supabase = await sessionClient();

  const { data } = await supabase
    .from("saved_suppliers_view")
    .select(
      "id, company_id, note, created_at, slug, name, country_code, city, " +
        "state_or_region, logo_path, short_description, still_listed"
    )
    .order("created_at", { ascending: false });

  return ((data as unknown as Row[]) ?? []).map((r) => ({
    id: r.id,
    companyId: r.company_id,
    slug: r.slug,
    name: r.name,
    countryCode: r.country_code,
    city: r.city,
    region: r.state_or_region,
    logoUrl: r.logo_path ? `${LOGO_BASE}/${r.logo_path}` : null,
    shortDescription: r.short_description,
    note: r.note,
    savedAt: r.created_at,
    stillListed: r.still_listed,
  }));
}

/**
 * Which of these companies the signed in person has already saved.
 *
 * One query for a page full of cards rather than one per card. Returns an
 * empty set for a signed out visitor, which is what makes the save button
 * safe to render on a public page: it draws as unsaved and the click sends
 * them to sign in.
 */
export async function savedIds(companyIds: string[]): Promise<Set<string>> {
  const none = new Set<string>();
  if (!isConfigured() || companyIds.length === 0) return none;

  const user = await currentUser();
  if (!user) return none;

  const supabase = await sessionClient();
  const { data } = await supabase
    .from("saved_suppliers")
    .select("company_id")
    .in("company_id", companyIds);

  return new Set(
    ((data as { company_id: string }[]) ?? []).map((r) => r.company_id)
  );
}

export async function isSaved(companyId: string): Promise<boolean> {
  const set = await savedIds([companyId]);
  return set.has(companyId);
}

export async function savedCount(): Promise<number> {
  if (!isConfigured()) return 0;
  const user = await currentUser();
  if (!user) return 0;

  const supabase = await sessionClient();
  const { count } = await supabase
    .from("saved_suppliers")
    .select("id", { count: "exact", head: true });

  return count ?? 0;
}
