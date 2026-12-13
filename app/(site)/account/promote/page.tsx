import type { Metadata } from "next";
import Link from "next/link";
import { sessionClient, userCompanies } from "@/lib/supabase-server";
import { formatMinor } from "@/lib/money";
import {
  promotionPlans,
  myPromotions,
  promotionState,
  PLACEMENTS,
  type Promotion,
} from "@/lib/promotions";
import { feeVat, TREATMENT } from "@/lib/vat";
import { requestPromotion, cancelPromotion } from "./actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Promote",
  robots: { index: false, follow: false },
};

/**
 * Buying a placement.
 *
 * The page is honest about two things that a supplier would otherwise find
 * out the hard way. Payment is arranged by hand at the moment, so the
 * sequence is ask, get invoiced, pay, go live rather than a card form that
 * does not exist yet. And a placement moves a listing up a page; it does
 * not make anybody buy. Promising more would sell a few slots once and none
 * afterwards.
 */

const NOTICES: Record<string, { text: string; good: boolean }> = {
  requested: {
    text: "Asked for. We will look at the listing and send you an invoice, usually within a working day.",
    good: true,
  },
  cancelled: { text: "Request cancelled.", good: true },
  cancelfailed: {
    text: "That could not be cancelled. A placement that has been paid for has to be sorted out with us.",
    good: false,
  },
  incomplete: { text: "Choose a listing and a plan.", good: false },
};

function day(iso: string) {
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

const TONE = {
  wait: "border-gold bg-gold/8",
  ok: "border-[#2FA36B] bg-[#2FA36B]/8",
  done: "border-sand-deep bg-sand",
  bad: "border-[#C2453F] bg-[#C2453F]/6",
};

export default async function PromotePage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; refused?: string }>;
}) {
  const { notice, refused } = await searchParams;

  const companies = await userCompanies();
  const ids = companies.map((c) => c.id);

  if (ids.length === 0) {
    return (
      <>
        <h1 className="text-3xl">Promote</h1>
        <div className="mt-8 rounded-xl border border-sand-deep bg-paper p-10 text-center">
          <h2 className="text-xl">Nothing to promote yet</h2>
          <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-ink-soft">
            Placements put one of your listings in front of buyers. Create
            your company and publish a listing first.
          </p>
          <Link href="/account/company" className="btn-lift btn-primary mt-7 inline-block">
            Create your company
          </Link>
        </div>
      </>
    );
  }

  const supabase = await sessionClient();
  const [{ data: productData }, plans, promotions] = await Promise.all([
    supabase
      .from("products")
      .select("id, name, status")
      .in("company_id", ids)
      .eq("status", "active")
      .order("name"),
    promotionPlans(),
    myPromotions(),
  ]);

  const products = (productData as { id: string; name: string }[]) ?? [];
  const productName = new Map(products.map((p) => [p.id, p.name]));

  const live = promotions.filter(
    (p) => p.status === "paid" || p.status === "requested" || p.status === "awaiting_payment"
  );
  const past = promotions.filter((p) => !live.includes(p));
  const message = notice ? NOTICES[notice] : undefined;

  const today = new Date().toISOString().slice(0, 10);

  /**
   * What each plan costs this supplier once VAT is on it.
   *
   * Worked out against their own company's country, because that is what
   * decides the treatment: a UK supplier pays 20 percent on the fee, one
   * outside the UK pays none because the place of supply is where they
   * belong. Showing the net figure alone and invoicing a different number
   * later is how a £49 slot turns into a complaint.
   */
  const country = companies[0]?.country_code ?? "GB";
  const vatRows = await Promise.all(
    plans.map((plan) => feeVat(plan.price_minor, country, true))
  );
  const vatOn = Object.fromEntries(
    plans.map((plan, i) => [plan.id, vatRows[i]])
  );

  function Card({ p }: { p: Promotion }) {
    const state = promotionState(p);
    const placement = PLACEMENTS[p.placement];

    return (
      <li className={`rounded-xl border-l-4 border border-sand-deep bg-paper p-5 ${TONE[state.tone]}`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-base leading-snug">
              {productName.get(p.product_id) ?? "A listing"}
            </h3>
            <p className="mt-0.5 text-sm text-stone">
              {placement?.label ?? p.placement}
              {" . "}
              {formatMinor(p.price_minor, p.currency)}
              {" . asked "}
              {day(p.created_at)}
            </p>
          </div>
          <span className="shrink-0 text-sm font-semibold text-forest">
            {state.label}
          </span>
        </div>

        {state.note && (
          <p className="mt-2 text-sm leading-relaxed text-ink-soft">{state.note}</p>
        )}

        {(p.status === "requested" || p.status === "awaiting_payment") && (
          <form action={cancelPromotion} className="mt-3">
            <input type="hidden" name="promotion_id" value={p.id} />
            <button
              type="submit"
              className="rounded-lg border border-sand-deep bg-paper px-3.5 py-1.5 text-sm font-semibold text-ink-soft hover:bg-sand"
            >
              Cancel this request
            </button>
          </form>
        )}
      </li>
    );
  }

  return (
    <>
      <header>
        <h1 className="text-3xl">Promote</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-soft">
          Put one of your listings where more buyers will see it. A placement
          moves your listing up a page for a set number of days. It does not
          change your prices, your listing or who can enquire.
        </p>
      </header>

      {message && (
        <p
          className={
            "mt-6 rounded-lg border-l-4 px-4 py-3 text-sm text-ink " +
            (message.good
              ? "border-forest bg-forest/5"
              : "border-[#C2453F] bg-[#C2453F]/5")
          }
        >
          {message.text}
        </p>
      )}
      {refused && (
        <p className="mt-6 rounded-lg border-l-4 border-[#C2453F] bg-[#C2453F]/5 px-4 py-3 text-sm text-ink">
          {refused}
        </p>
      )}

      {live.length > 0 && (
        <section className="mt-8">
          <h2 className="text-lg">Current</h2>
          <ul className="mt-4 space-y-3">
            {live.map((p) => (
              <Card key={p.id} p={p} />
            ))}
          </ul>
        </section>
      )}

      <section className="mt-10">
        <h2 className="text-lg">Buy a placement</h2>

        {products.length === 0 ? (
          <div className="mt-4 rounded-xl border border-sand-deep bg-paper p-8 text-center">
            <p className="text-sm leading-relaxed text-ink-soft">
              You have no live listings yet. A placement can only point at a
              listing a buyer can already open, so publish one first.
            </p>
            <Link href="/account/listings" className="btn-lift btn-primary mt-6 inline-block">
              Your listings
            </Link>
          </div>
        ) : (
          <>
            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              {plans.map((plan) => (
                <div
                  key={plan.id}
                  className="rounded-xl border border-sand-deep bg-paper p-5"
                >
                  <h3 className="text-base leading-snug">{plan.name}</h3>
                  <p className="mt-2 text-2xl text-ink">
                    {formatMinor(
                      vatOn[plan.id]?.gross_minor ?? plan.price_minor,
                      plan.currency
                    )}
                  </p>
                  {/*
                    What the invoice will actually say, under the figure
                    rather than discovered later. A supplier outside the UK
                    sees why there is no VAT rather than a bare zero, which
                    reads like an error.
                  */}
                  {vatOn[plan.id] ? (
                    <p className="mt-1 text-[0.78rem] leading-relaxed text-stone">
                      {vatOn[plan.id]!.vat_minor > 0 ? (
                        <>
                          {formatMinor(plan.price_minor, plan.currency)} plus{" "}
                          {formatMinor(vatOn[plan.id]!.vat_minor, plan.currency)}{" "}
                          VAT at {Number(vatOn[plan.id]!.percent)}%
                        </>
                      ) : (
                        TREATMENT[vatOn[plan.id]!.treatment]?.label ??
                        "No VAT charged"
                      )}
                    </p>
                  ) : null}
                  <p className="mt-1 text-sm text-stone">
                    {plan.days} day{plan.days === 1 ? "" : "s"}
                    {" . "}
                    {plan.slots} slot{plan.slots === 1 ? "" : "s"} in total
                  </p>
                  {plan.blurb && (
                    <p className="mt-3 text-sm leading-relaxed text-ink-soft">
                      {plan.blurb}
                    </p>
                  )}
                  <p className="mt-3 text-[0.78rem] leading-relaxed text-stone">
                    {PLACEMENTS[plan.placement]?.where}
                  </p>
                </div>
              ))}
            </div>

            <form
              action={requestPromotion}
              className="mt-6 grid gap-5 rounded-xl border border-sand-deep bg-paper p-6 sm:grid-cols-3"
            >
              <label className="block">
                <span className="text-[0.68rem] font-semibold tracking-wide text-stone uppercase">
                  Which listing
                </span>
                <select
                  name="product_id"
                  required
                  defaultValue=""
                  className="mt-2 w-full rounded-lg border border-sand-deep bg-sand px-3.5 py-2.5 text-sm text-ink outline-none focus:border-gold"
                >
                  <option value="" disabled>
                    Choose a listing
                  </option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="text-[0.68rem] font-semibold tracking-wide text-stone uppercase">
                  Which placement
                </span>
                <select
                  name="plan_id"
                  required
                  defaultValue=""
                  className="mt-2 w-full rounded-lg border border-sand-deep bg-sand px-3.5 py-2.5 text-sm text-ink outline-none focus:border-gold"
                >
                  <option value="" disabled>
                    Choose a plan
                  </option>
                  {plans.map((plan) => (
                    <option key={plan.id} value={plan.id}>
                      {plan.name} . {formatMinor(plan.price_minor, plan.currency)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="text-[0.68rem] font-semibold tracking-wide text-stone uppercase">
                  Start from
                </span>
                <input
                  type="date"
                  name="preferred_start"
                  min={today}
                  className="mt-2 w-full rounded-lg border border-sand-deep bg-sand px-3.5 py-2.5 text-sm text-ink outline-none focus:border-gold"
                />
              </label>

              <div className="sm:col-span-3">
                <button type="submit" className="btn-lift btn-primary">
                  Ask for this placement
                </button>
                <p className="mt-3 max-w-2xl text-[0.78rem] leading-relaxed text-stone">
                  Nothing is charged here. We check the listing, send you an
                  invoice, and the placement starts once the payment has
                  cleared. Your start date is a preference: slots are limited,
                  so we confirm the actual dates when we confirm the payment.
                </p>
              </div>
            </form>
          </>
        )}
      </section>

      {past.length > 0 && (
        <section className="mt-10">
          <h2 className="text-lg">Earlier</h2>
          <ul className="mt-4 space-y-3">
            {past.map((p) => (
              <Card key={p.id} p={p} />
            ))}
          </ul>
        </section>
      )}

      <section className="mt-10 rounded-xl border border-sand-deep bg-sand p-6">
        <h2 className="text-base">What a placement does, and what it does not</h2>
        <ul className="mt-3 space-y-2 text-sm leading-relaxed text-ink-soft">
          <li>
            It moves your listing to where more buyers look. Every placement
            on AfriLynq is labelled as paid, so buyers know what they are
            seeing.
          </li>
          <li>
            It changes nothing about the listing itself: not your price, not
            your terms, not your position in search once the run ends.
          </li>
          <li>
            It does not make anyone buy. A listing with no photographs and no
            indication of price will not sell better for being higher up the
            page.
          </li>
          <li>
            If your listing is unpublished or your company is unlisted during
            a run, the placement goes dark for as long as that lasts. Tell us
            and we will sort the days out.
          </li>
        </ul>
      </section>
    </>
  );
}
