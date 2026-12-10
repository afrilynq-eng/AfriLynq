/**
 * Paid placement.
 *
 * A supplier pays to have a listing shown in a placement for a run of days.
 * Buyers pay nothing and are never asked to.
 *
 * Two things to keep in mind when reading or extending this.
 *
 * Paid placement is not products.is_featured. That column is an editorial
 * choice an administrator makes, and keeping the two apart is what lets the
 * site label the paid one honestly. Anything drawn from promotedListings
 * must say it is a paid placement: that is both the truth and what the UK
 * advertising code requires of a site whose buyers are there.
 *
 * Nothing here can put a placement live. settle_promotion is the only route
 * to a paid status and it refuses anybody who is not an administrator, so a
 * mistake in this file cannot give anybody a free slot.
 */

import { sessionClient, isConfigured } from "@/lib/supabase-server";

export interface PromotionPlan {
  id: string;
  slug: string;
  name: string;
  blurb: string | null;
  placement: string;
  days: number;
  price_minor: number;
  currency: string;
  slots: number;
}

export interface PromotedListing {
  promotion_id: string;
  placement: string;
  product_id: string;
  ends_on: string;
  product_slug: string;
  product_name: string;
  product_summary: string | null;
  category_id: string | null;
  origin_country_code: string | null;
  price_currency: string | null;
  price_min_minor: number | null;
  price_max_minor: number | null;
  price_is_public: boolean;
  company_id: string;
  company_slug: string | null;
  company_name: string;
  company_country: string | null;
}

export interface Promotion {
  id: string;
  product_id: string;
  plan_id: string;
  placement: string;
  price_minor: number;
  currency: string;
  status: string;
  starts_on: string | null;
  ends_on: string | null;
  paid_via: string | null;
  payment_ref: string | null;
  admin_note: string | null;
  created_at: string;
}

export const PLACEMENTS: Record<string, { label: string; where: string }> = {
  fresh: {
    label: "Fresh on AfriLynq",
    where: "The strip at the top of the marketplace, seen by every buyer who opens it.",
  },
  category_top: {
    label: "Top of your category",
    where: "First in the list when a buyer browses the category your listing is in.",
  },
};

/**
 * How far through the process a promotion is, in the supplier's terms.
 *
 * "paid" is not shown as a state because it is not one the supplier
 * experiences: what they want to know is whether it is running, waiting to
 * start, or finished. Those three are worked out from the dates.
 */
export function promotionState(p: Promotion): {
  label: string;
  tone: "wait" | "ok" | "done" | "bad";
  note: string;
} {
  const today = new Date().toISOString().slice(0, 10);

  if (p.status === "requested")
    return {
      label: "With us",
      tone: "wait",
      note: "We are checking the listing. Nothing to pay yet.",
    };
  if (p.status === "awaiting_payment")
    return {
      label: "Waiting for payment",
      tone: "wait",
      note: "Approved. It starts once the payment has cleared and we have confirmed it.",
    };
  if (p.status === "declined")
    return { label: "Not accepted", tone: "bad", note: p.admin_note ?? "" };
  if (p.status === "cancelled")
    return { label: "Cancelled", tone: "done", note: "You cancelled this request." };

  // Paid. Which of the three depends only on the dates.
  if (p.starts_on && p.starts_on > today)
    return {
      label: "Starts " + p.starts_on,
      tone: "ok",
      note: "Paid and booked in. It appears on its own on the start date.",
    };
  if (p.ends_on && p.ends_on < today)
    return { label: "Finished", tone: "done", note: `Ran until ${p.ends_on}.` };

  return {
    label: "Running now",
    tone: "ok",
    note: p.ends_on ? `On screen until ${p.ends_on}.` : "On screen now.",
  };
}

export async function promotionPlans(): Promise<PromotionPlan[]> {
  if (!isConfigured()) return [];
  const supabase = await sessionClient();

  const { data } = await supabase
    .from("promotion_plans")
    .select("id, slug, name, blurb, placement, days, price_minor, currency, slots")
    .eq("active", true)
    .order("sort_order", { ascending: true });

  return (data as unknown as PromotionPlan[]) ?? [];
}

/**
 * The strip.
 *
 * Ordered randomly rather than by date bought or price paid. Every supplier
 * in the strip paid the same for the same slot, so a fixed order would
 * quietly make the first one worth more than the last, and the supplier at
 * the bottom would be right to ask why.
 */
export async function promotedListings(
  placement: string,
  limit = 4
): Promise<PromotedListing[]> {
  if (!isConfigured()) return [];
  const supabase = await sessionClient();

  const { data } = await supabase
    .from("promoted_listings")
    .select("*")
    .eq("placement", placement)
    .limit(limit * 3);

  const rows = (data as unknown as PromotedListing[]) ?? [];

  for (let i = rows.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [rows[i], rows[j]] = [rows[j], rows[i]];
  }
  return rows.slice(0, limit);
}

/** A supplier's own promotions. The policy limits this to their companies. */
export async function myPromotions(): Promise<Promotion[]> {
  if (!isConfigured()) return [];
  const supabase = await sessionClient();

  const { data } = await supabase
    .from("promotions")
    .select(
      "id, product_id, plan_id, placement, price_minor, currency, status, " +
        "starts_on, ends_on, paid_via, payment_ref, admin_note, created_at"
    )
    .order("created_at", { ascending: false });

  return (data as unknown as Promotion[]) ?? [];
}

/** Whether a placement has room across a run, so the page can say so. */
export async function placementHasRoom(
  placement: string,
  startsOn: string,
  endsOn: string
): Promise<boolean> {
  if (!isConfigured()) return false;
  const supabase = await sessionClient();

  const { data, error } = await supabase.rpc("placement_has_room", {
    p_placement: placement,
    p_starts_on: startsOn,
    p_ends_on: endsOn,
  });

  // Erring toward "yes" here only means somebody is told to go ahead and is
  // then refused at settlement, where the real check runs. Erring the other
  // way would hide a slot that was actually free.
  if (error) return true;
  return data === true;
}
