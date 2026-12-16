/**
 * Who is carrying an order.
 *
 * Asked before payment, because that is the moment the buyer is deciding
 * what they are paying for, and because the answer changes what protection
 * they have. Asking afterwards would be asking once it no longer matters.
 */

import { sessionClient, isConfigured } from "@/lib/supabase-server";

export interface MatchedAgent {
  id: string;
  slug: string;
  name: string;
  modes: string[] | null;
  chilled: boolean | null;
  transit_days: number | null;
  depot_country: string | null;
}

export interface DeliveryChoice {
  order_id: string;
  kind: "afrilynq" | "outside";
  carrier_id: string | null;
  outside_name: string | null;
  outside_origin_port: string | null;
  outside_destination_port: string | null;
  outside_transit_days: number | null;
  outside_contact: string | null;
  proposed_by_side: "buyer" | "supplier" | null;
  chosen_at: string;
}

export interface Answerable {
  kind: string;
  side: string | null;
  carrier: string | null;
  note: string;
}

/** The agents that can actually do this job, nearest transit time first. */
export async function agentsForOrder(orderId: string): Promise<MatchedAgent[]> {
  if (!isConfigured()) return [];
  const supabase = await sessionClient();

  const { data, error } = await supabase.rpc("agents_for_order", {
    p_order_id: orderId,
  });
  if (error) {
    console.error("[delivery] could not match agents:", error.message);
    return [];
  }
  return (data as unknown as MatchedAgent[]) ?? [];
}

export async function deliveryChoice(
  orderId: string
): Promise<DeliveryChoice | null> {
  if (!isConfigured()) return null;
  const supabase = await sessionClient();

  const { data } = await supabase
    .from("order_delivery_choice")
    .select("*")
    .eq("order_id", orderId)
    .maybeSingle();

  return (data as unknown as DeliveryChoice | null) ?? null;
}

/**
 * Who answers for the carrier, in the database's words rather than the
 * page's. One sentence, one source, so the order page, a dispute and the
 * admin cannot each describe the position slightly differently.
 */
export async function answerableFor(orderId: string): Promise<Answerable | null> {
  if (!isConfigured()) return null;
  const supabase = await sessionClient();

  const { data } = await supabase.rpc("carrier_answerable_side", {
    p_order_id: orderId,
  });
  const rows = (data as unknown as Answerable[]) ?? [];
  return rows[0] ?? null;
}
