import type { Metadata } from "next";
import Link from "next/link";
import { userCompanies } from "@/lib/supabase-server";
import { formatMinor } from "@/lib/money";
import {
  performanceFor,
  rateLabel,
  hoursLabel,
  advice,
  MIN_FOR_RATE,
  type Rate,
} from "@/lib/performance";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Performance",
  robots: { index: false, follow: false },
};

/**
 * What the numbers say about a supplier's own trading.
 *
 * Counted, not scored. Every figure traces back to specific enquiries,
 * quotations and orders that the supplier can go and look at, which is the
 * difference between a page that changes behaviour and a page that gets
 * argued with.
 *
 * Nothing here is shown to buyers. A supplier should be able to look at a
 * bad month honestly without it costing them work, and a private page is
 * what makes that possible.
 */

const PERIODS = [
  { days: 30, label: "30 days" },
  { days: 90, label: "90 days" },
  { days: 365, label: "12 months" },
];

function Tile({
  label,
  value,
  foot,
}: {
  label: string;
  value: string;
  foot?: string;
}) {
  return (
    <div className="rounded-xl border border-sand-deep bg-paper p-5">
      <p className="text-[0.68rem] font-semibold tracking-wide text-stone uppercase">
        {label}
      </p>
      <p className="mt-2 text-2xl text-ink">{value}</p>
      {foot && <p className="mt-1.5 text-[0.78rem] leading-relaxed text-stone">{foot}</p>}
    </div>
  );
}

/** A rate tile that says what the number is made of, not just a percentage. */
function RateTile({
  label,
  r,
  noun,
  foot,
}: {
  label: string;
  r: Rate;
  noun: string;
  foot?: string;
}) {
  const detail =
    r.of === 0
      ? undefined
      : r.percent === null
        ? `Too few to read as a percentage yet. ${MIN_FOR_RATE} needed.`
        : `${r.hit} of ${r.of}`;

  return <Tile label={label} value={rateLabel(r, noun)} foot={detail ?? foot} />;
}

export default async function PerformancePage({
  searchParams,
}: {
  searchParams: Promise<{ days?: string }>;
}) {
  const { days: dayParam } = await searchParams;
  const days = PERIODS.some((p) => String(p.days) === dayParam)
    ? Number(dayParam)
    : 90;

  const companies = await userCompanies();
  const ids = companies.map((c) => c.id);
  const p = await performanceFor(ids, days).catch(() => null);

  if (ids.length === 0) {
    return (
      <>
        <h1 className="text-3xl">Performance</h1>
        <div className="mt-8 rounded-xl border border-sand-deep bg-paper p-10 text-center">
          <h2 className="text-xl">Nothing to measure yet</h2>
          <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-ink-soft">
            These figures are counted from enquiries, quotations and orders
            against your company. Create your company and this page fills
            itself in.
          </p>
          <Link href="/account/company" className="btn-lift btn-primary mt-7 inline-block">
            Create your company
          </Link>
        </div>
      </>
    );
  }

  if (!p) {
    return (
      <>
        <h1 className="text-3xl">Performance</h1>
        <p className="mt-6 rounded-lg border-l-4 border-[#C2453F] bg-[#C2453F]/5 px-4 py-3 text-sm text-ink">
          We could not work these out just now. It is a problem at our end and
          it is being logged.
        </p>
      </>
    );
  }

  const tips = advice(p);

  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl">Performance</h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-ink-soft">
            Counted from what actually happened on your enquiries, quotations
            and orders. Only you can see this.
          </p>
        </div>

        <nav className="flex gap-1 rounded-lg border border-sand-deep bg-paper p-1">
          {PERIODS.map((period) => (
            <Link
              key={period.days}
              href={`/account/performance?days=${period.days}`}
              aria-current={period.days === days ? "page" : undefined}
              className={
                "rounded px-3 py-1.5 text-sm transition-colors " +
                (period.days === days
                  ? "bg-forest font-medium text-paper"
                  : "text-ink-soft hover:bg-sand")
              }
            >
              {period.label}
            </Link>
          ))}
        </nav>
      </header>

      {p.thin && p.enquiriesReceived > 0 && (
        <p className="mt-6 rounded-lg border-l-4 border-gold bg-gold/8 px-4 py-3 text-sm leading-relaxed text-ink">
          There is not much history here yet, so treat these as counts rather
          than trends. Percentages appear once there are at least{" "}
          {MIN_FOR_RATE} of something: before that, one enquiry moves the
          figure by half and tells you nothing.
        </p>
      )}

      <section className="mt-8">
        <h2 className="text-lg">Enquiries</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Tile
            label="Received"
            value={String(p.enquiriesReceived)}
            foot={`In the last ${days} days. Cancelled enquiries are left out.`}
          />
          <RateTile label="Answered" r={p.responded} noun="enquiries" />
          <RateTile label="Quoted" r={p.quoted} noun="enquiries" />
          <Tile
            label="Typical reply time"
            value={hoursLabel(p.medianResponseHours)}
            foot="The middle of your replies, not the average. One late reply should not describe the rest."
          />
        </div>
      </section>

      <section className="mt-10">
        <h2 className="text-lg">Quotations</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <RateTile label="Accepted" r={p.won} noun="quotations" />
          <Tile
            label="Waiting on the buyer"
            value={String(p.awaitingBuyer)}
            foot="Sent, and not yet accepted or rejected."
          />
          <Tile
            label="Expired"
            value={String(p.expired)}
            foot="Nobody acted before the validity date ran out."
          />
          <Tile
            label="Repeat buyers"
            value={
              p.totalBuyers === 0
                ? "None yet"
                : `${p.repeatBuyers} of ${p.totalBuyers}`
            }
            foot="Buyers who have ordered from you more than once, all time."
          />
        </div>
      </section>

      <section className="mt-10">
        <h2 className="text-lg">Orders</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {p.ordersWon.length === 0 ? (
            <Tile
              label="Won"
              value="None yet"
              foot={`No orders in the last ${days} days.`}
            />
          ) : (
            p.ordersWon.map((m) => (
              <Tile
                key={m.currency}
                label={`Won in ${m.currency}`}
                value={formatMinor(m.minor, m.currency)}
                foot={`${m.count} order${m.count === 1 ? "" : "s"}. Currencies are kept apart rather than converted.`}
              />
            ))
          )}
          <RateTile label="Shipped on time" r={p.shippedOnTime} noun="shipped orders" />
          <RateTile label="Delivered on time" r={p.deliveredOnTime} noun="deliveries" />
        </div>
      </section>

      {tips.length > 0 && (
        <section className="mt-10">
          <h2 className="text-lg">Worth doing something about</h2>
          <div className="mt-4 space-y-4">
            {tips.map((t) => (
              <div
                key={t.title}
                className="rounded-xl border border-sand-deep bg-paper p-5"
              >
                <h3 className="text-base">{t.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">{t.body}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="mt-10 rounded-xl border border-sand-deep bg-sand p-6">
        <h2 className="text-base">How these are worked out</h2>
        <ul className="mt-3 space-y-2 text-sm leading-relaxed text-ink-soft">
          <li>
            Nothing is scored or rated. Every figure is a count of real
            enquiries, quotations and orders, and you can go and look at each
            one.
          </li>
          <li>
            A percentage only appears once there are at least {MIN_FOR_RATE} of
            something. Below that you see the fraction, because one enquiry
            should not move a headline number by half.
          </li>
          <li>
            Money is never added across currencies. Converting at today's rate
            would produce a total that was never true on any day.
          </li>
          <li>
            On-time counts only orders that have a date to miss and have
            actually shipped or arrived.
          </li>
          <li>
            This page is yours. Buyers do not see any of it.
          </li>
        </ul>
      </section>
    </>
  );
}
