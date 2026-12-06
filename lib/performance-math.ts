/**
 * The arithmetic behind the supplier performance page.
 *
 * Separated from the queries so it can be tested without a database, and
 * because this is the part worth testing: an off-by-one in an on-time
 * comparison tells a supplier they are late when they were not, and nobody
 * would catch it by looking at the page.
 *
 * Two rules run through all of it, and both exist because this page will
 * mostly be read by suppliers with very little history.
 *
 * A percentage needs a denominator worth dividing. One accepted quote out of
 * two is not a 50 percent win rate, it is two quotes. Below MIN_FOR_RATE the
 * fraction is shown and the percentage withheld, because a number that
 * swings 50 points on a single enquiry invites exactly the wrong decision.
 *
 * Money is never summed across currencies. A supplier quoting in GBP and NGN
 * has two totals, not one, and adding them at today's rate would invent a
 * figure that was never true on any day.
 */

/** Below this, a rate is noise. Show the fraction instead. */
export const MIN_FOR_RATE = 5;

export interface Rate {
  /** How many met the condition. */
  hit: number;
  /** How many could have. */
  of: number;
  /** null when `of` is too small for the percentage to mean anything. */
  percent: number | null;
}

export function rate(hit: number, of: number): Rate {
  return {
    hit,
    of,
    percent: of >= MIN_FOR_RATE ? Math.round((hit / of) * 100) : null,
  };
}

export interface MoneyTotal {
  currency: string;
  minor: number;
  count: number;
}

export interface Performance {
  /** Days the window covers. */
  days: number;
  enquiriesReceived: number;
  /** Enquiries you answered at all, quote or reply. */
  responded: Rate;
  /** Enquiries you sent a quotation against. */
  quoted: Rate;
  /** Median hours from enquiry to your first reply. null with nothing to go on. */
  medianResponseHours: number | null;
  /** Quotations the buyer accepted, out of those you sent. */
  won: Rate;
  /** Quotations still waiting on the buyer. */
  awaitingBuyer: number;
  /** Quotations that ran out of time before anyone acted. */
  expired: number;
  ordersWon: MoneyTotal[];
  /** Orders shipped on or before the date you gave. */
  shippedOnTime: Rate;
  /** Orders delivered on or before the date given. */
  deliveredOnTime: Rate;
  /** Buyers who have ordered from you more than once, all time. */
  repeatBuyers: number;
  /** Distinct buyers all time, the denominator for the above. */
  totalBuyers: number;
  /** True when there is so little history that none of this means much. */
  thin: boolean;
}

export const EMPTY: Performance = {
  days: 90,
  enquiriesReceived: 0,
  responded: rate(0, 0),
  quoted: rate(0, 0),
  medianResponseHours: null,
  won: rate(0, 0),
  awaitingBuyer: 0,
  expired: 0,
  ordersWon: [],
  shippedOnTime: rate(0, 0),
  deliveredOnTime: rate(0, 0),
  repeatBuyers: 0,
  totalBuyers: 0,
  thin: true,
};

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

export function hoursBetween(from: string, to: string): number {
  return (new Date(to).getTime() - new Date(from).getTime()) / 3_600_000;
}

/**
 * Was it on time?
 *
 * The actual moment is a timestamp and the promise is a date, so the
 * comparison is made on the date alone. A delivery at 23:40 on the day
 * promised is on time; comparing a timestamp against midnight would call it
 * late and the supplier would be right to say the figure is wrong.
 *
 * An order with no promised date is not judged at all rather than counted as
 * a success, which is why these return null and the caller filters.
 */
export function onTime(
  actual: string | null,
  promised: string | null
): boolean | null {
  if (!actual || !promised) return null;
  return actual.slice(0, 10) <= promised.slice(0, 10);
}

export interface OrderLike {
  status: string;
  currency: string;
  total_minor: number;
}

/** Order value, kept apart by currency and sorted largest first. */
export function totalsByCurrency(orders: OrderLike[]): MoneyTotal[] {
  const byCurrency = new Map<string, MoneyTotal>();

  for (const o of orders) {
    // A cancelled order is money that never arrived. Counting it as won
    // would make the page a worse guide than no page.
    if (o.status === "cancelled") continue;

    const entry = byCurrency.get(o.currency) ?? {
      currency: o.currency,
      minor: 0,
      count: 0,
    };
    entry.minor += o.total_minor ?? 0;
    entry.count += 1;
    byCurrency.set(o.currency, entry);
  }

  return [...byCurrency.values()].sort((a, b) => b.minor - a.minor);
}

/** How many buyers have come back, and how many there are in total. */
export function repeatBusiness(
  buyerIds: (string | null)[]
): { repeat: number; total: number } {
  const counts = new Map<string, number>();
  for (const id of buyerIds) {
    if (!id) continue;
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return {
    repeat: [...counts.values()].filter((n) => n > 1).length,
    total: counts.size,
  };
}

/* ------------------------------------------------------------------
   Wording
   ------------------------------------------------------------------ */

/** A rate as text, without pretending a small sample is a percentage. */
export function rateLabel(r: Rate, noun: string): string {
  if (r.of === 0) return `No ${noun} yet`;
  if (r.percent === null) return `${r.hit} of ${r.of}`;
  return `${r.percent}%`;
}

/**
 * Median rather than mean, deliberately.
 *
 * One enquiry answered three weeks late drags a mean so far that a supplier
 * who normally replies the same morning reads "average response: 4 days" and
 * concludes the figure is broken. The median says what a typical buyer
 * actually waits.
 */
export function hoursLabel(hours: number | null): string {
  if (hours === null) return "Nothing to measure yet";
  if (hours < 1) return "Under an hour";
  if (hours < 24) {
    const h = Math.round(hours);
    return `${h} hour${h === 1 ? "" : "s"}`;
  }
  const d = hours / 24;
  return d < 2 ? "About a day" : `${Math.round(d)} days`;
}

/**
 * What to do about it, from the figures rather than from a template.
 *
 * At most two, because a page that tells a supplier five things to fix tells
 * them nothing. Each one names the number it came from so they can check it.
 */
export function advice(p: Performance): { title: string; body: string }[] {
  const out: { title: string; body: string }[] = [];

  if (p.enquiriesReceived === 0) {
    out.push({
      title: "No enquiries in this period",
      body: "Buyers find suppliers through listings. A company page with no live listings, or listings with no photographs and no price indication, rarely gets an enquiry. That is the first thing to look at.",
    });
    return out;
  }

  const unanswered = p.responded.of - p.responded.hit;
  if (unanswered > 0) {
    out.push({
      title: `${unanswered} enquir${unanswered === 1 ? "y" : "ies"} never answered`,
      body: "An enquiry with no reply is a buyer who went elsewhere and will not come back. Even a short note saying you cannot supply it keeps you in mind for the next one.",
    });
  }

  if (p.medianResponseHours !== null && p.medianResponseHours > 48 && out.length < 2) {
    out.push({
      title: "Replies are taking more than two days",
      body: "Buyers here are usually asking several suppliers at once. The first credible quote tends to set the terms the rest are measured against, so speed is worth more than polish.",
    });
  }

  if (p.expired > 0 && out.length < 2) {
    out.push({
      title: `${p.expired} quotation${p.expired === 1 ? "" : "s"} expired untouched`,
      body: "Nobody accepted or rejected these before the validity date ran out. A shorter validity with a clear follow-up usually beats a long one nobody acts on.",
    });
  }

  if (
    p.won.percent !== null &&
    p.won.percent < 20 &&
    p.won.of >= MIN_FOR_RATE &&
    out.length < 2
  ) {
    out.push({
      title: "Few quotes are being accepted",
      body: "When quoting is not the problem, price or lead time usually is. Compare a couple of your rejected quotes against what the buyer asked for: a lead time longer than the required-by date loses the order whatever the price.",
    });
  }

  if (p.deliveredOnTime.percent !== null && p.deliveredOnTime.percent < 80 && out.length < 2) {
    out.push({
      title: "Deliveries are arriving after the date given",
      body: "The date on a quotation is what the buyer plans around. Quoting a date you can keep is worth more than quoting a fast one you cannot, because a missed date is what stops somebody ordering twice.",
    });
  }

  return out.slice(0, 2);
}
