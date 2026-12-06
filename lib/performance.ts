/**
 * How a supplier is actually doing.
 *
 * Every figure here is counted from what happened: enquiries received,
 * quotations sent, orders won, dates hit or missed. Nothing is scored,
 * weighted or rated. A number a supplier cannot trace back to a specific
 * enquiry is a number they will argue with rather than act on.
 *
 * This file fetches. The arithmetic lives in lib/performance-math.ts, where
 * it can be tested without a database, and is re-exported below so callers
 * import from one place.
 */

import { sessionClient, isConfigured } from "@/lib/supabase-server";
import {
  rate,
  median,
  hoursBetween,
  onTime,
  totalsByCurrency,
  repeatBusiness,
  MIN_FOR_RATE,
  EMPTY,
  type Performance,
} from "@/lib/performance-math";

export * from "@/lib/performance-math";

interface EnquiryRow {
  id: string;
  status: string;
  first_response_at: string | null;
  created_at: string;
}

interface QuotationRow {
  id: string;
  enquiry_id: string;
  status: string;
  sent_at: string | null;
}

interface OrderRow {
  id: string;
  status: string;
  currency: string;
  total_minor: number;
  buyer_company_id: string | null;
  expected_ship_date: string | null;
  shipped_at: string | null;
  expected_delivery_date: string | null;
  delivered_at: string | null;
  created_at: string;
}

export async function performanceFor(
  companyIds: string[],
  days = 90
): Promise<Performance> {
  if (!isConfigured() || companyIds.length === 0) return { ...EMPTY, days };

  const supabase = await sessionClient();
  const since = new Date(Date.now() - days * 86_400_000).toISOString();

  const [enquiryRes, quotationRes, orderRes, allOrderRes] = await Promise.all([
    supabase
      .from("enquiries")
      .select("id, status, first_response_at, created_at")
      .in("supplier_company_id", companyIds)
      .gte("created_at", since),

    supabase
      .from("quotations")
      .select("id, enquiry_id, status, sent_at")
      .in("supplier_company_id", companyIds)
      .neq("status", "draft")
      .gte("created_at", since),

    supabase
      .from("orders")
      .select(
        "id, status, currency, total_minor, buyer_company_id, expected_ship_date, " +
          "shipped_at, expected_delivery_date, delivered_at, created_at"
      )
      .in("supplier_company_id", companyIds)
      .gte("created_at", since),

    // Repeat business is an all-time question. A supplier with one loyal
    // buyer over two years should not read "no repeat buyers" because the
    // window happens to be ninety days.
    supabase
      .from("orders")
      .select("buyer_company_id")
      .in("supplier_company_id", companyIds)
      .not("status", "eq", "cancelled"),
  ]);

  const enquiries = (enquiryRes.data as unknown as EnquiryRow[]) ?? [];
  const quotations = (quotationRes.data as unknown as QuotationRow[]) ?? [];
  const orders = (orderRes.data as unknown as OrderRow[]) ?? [];
  const allOrders =
    (allOrderRes.data as unknown as { buyer_company_id: string | null }[]) ?? [];

  // A cancelled enquiry was withdrawn by the buyer, often within minutes.
  // Counting it against the supplier's response rate would punish them for
  // somebody else changing their mind.
  const live = enquiries.filter((e) => e.status !== "cancelled");

  const quotedEnquiryIds = new Set(quotations.map((q) => q.enquiry_id));
  const answered = live.filter((e) => e.first_response_at !== null);

  const responseHours = answered
    .map((e) => hoursBetween(e.created_at, e.first_response_at as string))
    .filter((h) => Number.isFinite(h) && h >= 0);

  // Draft quotations are already excluded by the query: a draft is the
  // supplier still writing, and counting it would hold an unfinished
  // thought against them.
  const sent = quotations;
  const accepted = sent.filter((q) => q.status === "accepted");

  // Only orders with a date to miss, that have actually moved, can be
  // judged on timing.
  const shipJudgements = orders
    .map((o) => onTime(o.shipped_at, o.expected_ship_date))
    .filter((v): v is boolean => v !== null);

  const deliveryJudgements = orders
    .map((o) => onTime(o.delivered_at, o.expected_delivery_date))
    .filter((v): v is boolean => v !== null);

  const repeat = repeatBusiness(allOrders.map((o) => o.buyer_company_id));

  return {
    days,
    enquiriesReceived: live.length,
    responded: rate(answered.length, live.length),
    quoted: rate(
      live.filter((e) => quotedEnquiryIds.has(e.id)).length,
      live.length
    ),
    medianResponseHours: median(responseHours),
    won: rate(accepted.length, sent.length),
    awaitingBuyer: sent.filter(
      (q) => q.status === "sent" || q.status === "revision_requested"
    ).length,
    expired: sent.filter((q) => q.status === "expired").length,
    ordersWon: totalsByCurrency(orders),
    shippedOnTime: rate(
      shipJudgements.filter(Boolean).length,
      shipJudgements.length
    ),
    deliveredOnTime: rate(
      deliveryJudgements.filter(Boolean).length,
      deliveryJudgements.length
    ),
    repeatBuyers: repeat.repeat,
    totalBuyers: repeat.total,
    thin: live.length < MIN_FOR_RATE && sent.length < MIN_FOR_RATE,
  };
}
