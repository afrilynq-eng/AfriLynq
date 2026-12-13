/**
 * Cancellations and refunds.
 *
 * The policy itself lives in app.cancellation_rule in the database, and
 * every reader here goes and asks it rather than keeping its own copy. That
 * is the whole design: the published page, the button on an order and the
 * admin screen all say the same thing because they are all reading the same
 * row, and a policy change is one edit rather than four that drift.
 *
 * Nothing in this file can agree a refund. decide_cancellation refuses
 * anybody who is not an administrator, and `authenticated` holds select and
 * nothing else on order_cancellations, so a mistake here cannot send money.
 */

import { sessionClient, isConfigured } from "@/lib/supabase-server";

export type Side = "buyer" | "supplier";

export interface CancellationRule {
  allowed: boolean;
  needs_agreement: boolean;
  /** full, less_costs or none. */
  refund_basis: string;
  headline: string;
  detail: string;
}

export interface PolicyRow extends CancellationRule {
  status: string;
  side: Side;
}

export interface CancellationRequest {
  id: string;
  order_id: string;
  requested_side: Side;
  reason: string;
  status_at_request: string;
  rule_basis: string;
  status: string;
  costs_minor: number | null;
  refund_minor: number | null;
  currency: string | null;
  decision_note: string | null;
  decided_at: string | null;
  created_at: string;
}

/** The whole policy, for the published page. */
export async function cancellationPolicy(): Promise<PolicyRow[]> {
  if (!isConfigured()) return [];
  const supabase = await sessionClient();
  const { data } = await supabase.rpc("cancellation_policy");
  return (data as unknown as PolicyRow[]) ?? [];
}

/**
 * What this side may do with this order right now.
 *
 * Read from the database rather than worked out here. A copy of the rules
 * in TypeScript would be a second policy, and the two would disagree the
 * first time either changed.
 */
export async function ruleFor(
  status: string,
  side: Side
): Promise<CancellationRule | null> {
  const policy = await cancellationPolicy().catch(() => []);
  return policy.find((r) => r.status === status && r.side === side) ?? null;
}

/** Requests on one order. Both parties can read them; nobody else can. */
export async function requestsFor(
  orderId: string
): Promise<CancellationRequest[]> {
  if (!isConfigured()) return [];
  const supabase = await sessionClient();

  const { data } = await supabase
    .from("order_cancellations")
    .select(
      "id, order_id, requested_side, reason, status_at_request, rule_basis, " +
        "status, costs_minor, refund_minor, currency, decision_note, " +
        "decided_at, created_at"
    )
    .eq("order_id", orderId)
    .order("created_at", { ascending: false });

  return (data as unknown as CancellationRequest[]) ?? [];
}

export const REQUEST_STATE: Record<
  string,
  { label: string; tone: "wait" | "ok" | "bad" | "done" }
> = {
  open: { label: "With AfriLynq", tone: "wait" },
  agreed: { label: "Agreed", tone: "ok" },
  refused: { label: "Not agreed", tone: "bad" },
  withdrawn: { label: "Withdrawn", tone: "done" },
};

export const BASIS: Record<string, string> = {
  full: "Everything you paid comes back",
  less_costs: "What you paid, less what the supplier has already spent",
  none: "No refund at this stage",
};

/** Stage names as a trader would say them, not as the enum spells them. */
export const STAGE: Record<string, string> = {
  confirmed: "Order placed",
  in_production: "Being prepared",
  shipped: "Handed to the delivery agent",
  in_transit: "On its way",
  delivered: "Delivered",
  completed: "Closed",
  cancelled: "Cancelled",
  disputed: "In dispute",
};
