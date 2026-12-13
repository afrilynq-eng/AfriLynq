import Link from "next/link";
import { formatMinor } from "@/lib/money";
import {
  requestsFor,
  ruleFor,
  REQUEST_STATE,
  BASIS,
  STAGE,
  type Side,
} from "@/lib/cancellations";
import {
  requestCancellation,
  withdrawCancellation,
} from "@/app/(site)/account/orders/[id]/cancel-actions";

/**
 * Stopping an order, from the trader's side.
 *
 * What this panel shows is decided by the policy in the database, not here:
 * it asks what this side may do at this stage and renders the answer. At a
 * stage where cancelling is not possible it still says so, in the policy's
 * own words, rather than showing nothing. "Where has the button gone" is a
 * worse experience than "the goods have left and the freight is paid for".
 *
 * Both parties see every request on the order, including the other side's.
 * A cancellation is a conversation between them, and hiding half of it
 * would make it impossible to answer.
 */

const TONE = {
  wait: "border-gold bg-gold/8",
  ok: "border-[#2FA36B] bg-[#2FA36B]/8",
  bad: "border-[#C2453F] bg-[#C2453F]/6",
  done: "border-sand-deep bg-sand",
};

function day(iso: string) {
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export default async function CancelOrder({
  orderId,
  status,
  side,
  notice,
  refused,
}: {
  orderId: string;
  status: string;
  side: Side;
  notice?: string;
  refused?: string;
}) {
  const [rule, requests] = await Promise.all([
    ruleFor(status, side).catch(() => null),
    requestsFor(orderId).catch(() => []),
  ]);

  const open = requests.find((r) => r.status === "open");
  const settled = requests.filter((r) => r.status !== "open");

  // Nothing to say at all only if the policy itself has nothing, which
  // would mean a stage nobody wrote a rule for.
  if (!rule && requests.length === 0) return null;

  return (
    <section className="rounded-xl border border-sand-deep bg-paper p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="text-lg">Cancelling this order</h2>
        <Link href="/refunds" className="text-sm font-semibold text-forest hover:underline">
          Read the policy
        </Link>
      </div>

      {notice === "asked" && (
        <p className="mt-4 rounded-lg border-l-4 border-forest bg-forest/5 px-4 py-3 text-sm text-ink">
          Asked. We will look at it and come back to you, and the other side
          can see it now.
        </p>
      )}
      {notice === "withdrawn" && (
        <p className="mt-4 rounded-lg border-l-4 border-sand-deep bg-sand px-4 py-3 text-sm text-ink">
          Withdrawn. The order carries on as normal.
        </p>
      )}
      {notice === "needreason" && (
        <p className="mt-4 rounded-lg border-l-4 border-[#C2453F] bg-[#C2453F]/5 px-4 py-3 text-sm text-ink">
          Say why. The other side sees it, and a request with no reason is one
          nobody can agree to.
        </p>
      )}
      {notice === "withdrawfailed" && (
        <p className="mt-4 rounded-lg border-l-4 border-[#C2453F] bg-[#C2453F]/5 px-4 py-3 text-sm text-ink">
          That could not be withdrawn. It may already have been settled.
        </p>
      )}
      {refused && (
        <p className="mt-4 rounded-lg border-l-4 border-[#C2453F] bg-[#C2453F]/5 px-4 py-3 text-sm leading-relaxed text-ink">
          {refused}
        </p>
      )}

      {requests.length > 0 && (
        <ul className="mt-5 space-y-3">
          {[...(open ? [open] : []), ...settled].map((r) => {
            const state = REQUEST_STATE[r.status] ?? REQUEST_STATE.withdrawn;
            return (
              <li
                key={r.id}
                className={`rounded-lg border border-sand-deep border-l-4 px-4 py-3.5 ${TONE[state.tone]}`}
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-sm font-semibold text-ink">
                    {r.requested_side === side
                      ? "You asked to cancel"
                      : `The ${r.requested_side} asked to cancel`}
                  </p>
                  <span className="text-sm font-semibold text-forest">
                    {state.label}
                  </span>
                </div>

                <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">
                  {r.reason}
                </p>
                <p className="mt-1 text-[0.78rem] text-stone">
                  {day(r.created_at)}
                  {" . at "}
                  {STAGE[r.status_at_request] ?? r.status_at_request}
                  {" . "}
                  {BASIS[r.rule_basis] ?? r.rule_basis}
                </p>

                {r.status === "agreed" && r.refund_minor != null && r.currency && (
                  <p className="mt-2.5 text-sm text-ink">
                    Refund of {formatMinor(r.refund_minor, r.currency)}
                    {r.costs_minor ? (
                      <>
                        {" , after "}
                        {formatMinor(r.costs_minor, r.currency)} of costs
                        already spent
                      </>
                    ) : null}
                    . It goes back the way you paid.
                  </p>
                )}

                {r.decision_note && (
                  <p className="mt-2 rounded bg-white/60 px-3 py-2 text-sm leading-relaxed text-ink">
                    <b>What we said:</b> {r.decision_note}
                  </p>
                )}

                {r.status === "open" && r.requested_side === side && (
                  <form action={withdrawCancellation} className="mt-3">
                    <input type="hidden" name="order_id" value={orderId} />
                    <input type="hidden" name="request_id" value={r.id} />
                    <button
                      type="submit"
                      className="rounded-lg border border-sand-deep bg-paper px-3.5 py-1.5 text-sm font-semibold text-ink-soft hover:bg-sand"
                    >
                      Withdraw this request
                    </button>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {rule && !open && (
        <div className="mt-5">
          <p className="text-sm font-semibold text-ink">{rule.headline}</p>
          <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">
            {rule.detail}
          </p>

          {rule.allowed && (
            <form action={requestCancellation} className="mt-4">
              <input type="hidden" name="order_id" value={orderId} />
              <label htmlFor="cancel-reason" className="sr-only">
                Why you are cancelling
              </label>
              <textarea
                id="cancel-reason"
                name="reason"
                rows={3}
                required
                maxLength={1000}
                placeholder={
                  side === "buyer"
                    ? "Why you need to stop this order. The supplier sees this."
                    : "Why you cannot fill this order. The buyer sees this."
                }
                className="w-full rounded-lg border border-sand-deep bg-sand px-4 py-3 text-sm text-ink outline-none focus:border-gold focus:ring-2 focus:ring-gold/30"
              />
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <button type="submit" className="btn-lift btn-primary">
                  Request cancellation
                </button>
                <span className="text-[0.78rem] leading-relaxed text-stone">
                  {rule.needs_agreement
                    ? "This asks rather than cancels. We speak to the other side before anything is settled."
                    : "This asks rather than cancels. We confirm it before the order stops."}
                </span>
              </div>
            </form>
          )}
        </div>
      )}
    </section>
  );
}
