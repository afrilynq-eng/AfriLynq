import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage, Section } from "@/components/Legal";
import { cancellationPolicy, STAGE, type PolicyRow } from "@/lib/cancellations";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Cancellations and refunds",
  description:
    "When an AfriLynq order can be cancelled, what comes back, and how disputes are settled. The stage by stage rules the platform actually applies.",
  alternates: { canonical: "/refunds" },
};

/**
 * The cancellations and refunds policy.
 *
 * The table in the middle is not written here. It is read from
 * cancellation_policy() in the database, which is the same function the
 * cancel button and the admin screen read. So the page cannot promise
 * something the system will not do, and changing the policy changes this
 * page with it.
 *
 * The surrounding prose describes how the platform behaves. It has not been
 * through a lawyer: AfriLynq owns the legal accuracy of its published
 * terms, the same arrangement as /terms.
 */

const ORDER: string[] = [
  "confirmed",
  "in_production",
  "shipped",
  "in_transit",
  "delivered",
  "completed",
];

export default async function RefundsPage() {
  const policy = await cancellationPolicy().catch(() => [] as PolicyRow[]);

  const byStage = ORDER.map((status) => ({
    status,
    buyer: policy.find((r) => r.status === status && r.side === "buyer"),
    supplier: policy.find((r) => r.status === status && r.side === "supplier"),
  })).filter((row) => row.buyer || row.supplier);

  return (
    <LegalPage
      title="Cancellations and refunds"
      updated="December 2026"
      intro="What happens when an order needs to stop. These are the rules the platform applies, not a description of them: the table below is read from the same place the cancel button reads, so what you are told here is what will happen."
    >
      <Section heading="The short version">
        <p>
          Your money is held by AfriLynq from the moment you pay until seven
          days after delivery. It does not reach the supplier before that. So
          the earlier an order stops, the simpler it is: before anything has
          been harvested or packed, a cancellation costs nobody anything and
          you get everything back.
        </p>
        <p>
          Once goods are moving, cancelling stops being possible, because
          freight has been paid for and produce does not keep. From that
          point the protection is the seven day window after delivery, during
          which you can tell us something is wrong and we hold the money
          until it is settled.
        </p>
      </Section>

      <Section heading="Stage by stage">
        {byStage.length === 0 ? (
          <p>
            We cannot load the current rules just now. Please try again, or
            contact us and we will tell you where your order stands.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-sand-deep text-left">
                  <th className="py-3 pr-4 font-semibold text-ink">Stage</th>
                  <th className="py-3 pr-4 font-semibold text-ink">If you are buying</th>
                  <th className="py-3 font-semibold text-ink">If you are selling</th>
                </tr>
              </thead>
              <tbody>
                {byStage.map((row) => (
                  <tr key={row.status} className="border-b border-sand align-top">
                    <td className="py-4 pr-4 font-medium text-ink">
                      {STAGE[row.status] ?? row.status}
                    </td>
                    <td className="py-4 pr-4 text-ink-soft">
                      <span className="block font-medium text-ink">
                        {row.buyer?.headline}
                      </span>
                      <span className="mt-1 block leading-relaxed">
                        {row.buyer?.detail}
                      </span>
                    </td>
                    <td className="py-4 text-ink-soft">
                      <span className="block font-medium text-ink">
                        {row.supplier?.headline}
                      </span>
                      <span className="mt-1 block leading-relaxed">
                        {row.supplier?.detail}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section heading="What “less what the supplier has spent” means">
        <p>
          If you cancel while your order is being prepared, the supplier may
          already have harvested, graded or packed for you. Those are real
          costs that somebody has to carry, and it should not be the person
          who did the work on your instruction.
        </p>
        <p>
          So we ask the supplier what has been spent, we ask for evidence
          where the figure is material, and we refund the rest. If they have
          spent nothing, you get everything back. The figure is never set by
          the supplier alone and never by us without asking them.
        </p>
      </Section>

      <Section heading="How to cancel">
        <p>
          Open the order in your account and use Request cancellation. Say
          why: the other side sees it, and a request with no reason is one
          nobody can agree to.
        </p>
        <p>
          A request does not stop the order on its own. We look at it, speak
          to the other side where the stage calls for agreement, and either
          agree it or come back to you with a reason. You can withdraw your
          own request at any time before it is settled.
        </p>
      </Section>

      <Section heading="If something is wrong with what arrived">
        <p>
          That is a dispute rather than a cancellation, and it has its own
          route. You have seven days from delivery. Until that window closes
          or the dispute is settled, the money stays with us.
        </p>
        <p>
          Tell us what is wrong, with photographs where it is a condition or
          quality question. We put it to the supplier, and we settle it by
          splitting the order value between a refund to you and a release to
          them, according to what each side can show.
        </p>
      </Section>

      <Section heading="When refunds actually arrive">
        <p>
          Once a refund is agreed we return it by the route the payment came
          in on. How long it then takes is the payment provider&rsquo;s and
          your bank&rsquo;s, not ours, and for an international card payment
          it is commonly five to ten working days.
        </p>
        <p>
          A refund is always for a stated amount against a stated order, and
          you can see it on the order in your account. We never net a refund
          off a future order without being asked to.
        </p>
      </Section>

      <Section heading="Freight and placement">
        <p>
          Where freight has already been booked with a delivery agent, the
          freight cost may not be recoverable even where the goods are. We
          tell you the position before agreeing a cancellation rather than
          after.
        </p>
        <p>
          Paid placements bought by suppliers under{" "}
          <Link href="/account/promote">Promote</Link> are a separate matter.
          A placement can be cancelled without charge before it has been paid
          for. Once a run has started it is not refundable, because the slot
          was held and nobody else could buy it.
        </p>
      </Section>

      <Section heading="Asking us to look again">
        <p>
          If you disagree with a decision, reply on the order and ask for it
          to be reviewed. Tell us what we got wrong rather than restating the
          request, because that is the part a second look turns on.
        </p>
        <p>
          Nothing here limits whatever rights you have under the law where
          you are. This policy describes how AfriLynq handles cancellations
          between businesses trading on the platform.
        </p>
      </Section>
    </LegalPage>
  );
}
