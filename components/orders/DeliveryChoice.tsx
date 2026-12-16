import type { MatchedAgent, DeliveryChoice as Choice } from "@/lib/delivery-choice";
import {
  pickAgent,
  pickOutside,
} from "@/app/(site)/account/orders/[id]/delivery-actions";

/**
 * Who is carrying this order, asked before the buyer pays.
 *
 * From the 15 December meeting. The thing this has to get right is not the
 * form, it is the sentence beside option two: choosing your own carrier
 * moves the risk onto whoever chose them. Burying that and producing it
 * during a dispute would be worse than never asking.
 *
 * Either side can name an outside company, because either side may be the
 * one with the haulier. Whoever does is recorded as having put them
 * forward, and the page says so before they submit rather than after.
 */

const input =
  "mt-2 w-full rounded-lg border border-sand-deep bg-paper px-3.5 py-2.5 text-sm text-ink outline-none focus:border-forest";
const label = "text-[13px] font-medium text-ink";

export default function DeliveryChoice({
  orderId,
  agents,
  choice,
  side,
}: {
  orderId: string;
  agents: MatchedAgent[];
  choice: Choice | null;
  /** Which side the reader is on, so the warning names them. */
  side: "buyer" | "supplier";
}) {
  if (choice) {
    const outside = choice.kind === "outside";
    const theirs = choice.proposed_by_side === side;

    return (
      <div className="rounded-xl border border-sand-deep bg-paper p-6 shadow-sm">
        <h2 className="text-lg">Delivery</h2>

        {outside ? (
          <>
            <p className="mt-2 text-sm leading-relaxed text-ink-soft">
              Going with <strong>{choice.outside_name}</strong>, a logistics
              company outside AfriLynq.
              {choice.outside_origin_port && choice.outside_destination_port ? (
                <>
                  {" "}
                  {choice.outside_origin_port} to{" "}
                  {choice.outside_destination_port}.
                </>
              ) : null}
              {choice.outside_transit_days ? (
                <> Quoted at {choice.outside_transit_days} days.</>
              ) : null}
            </p>
            <p className="mt-3 rounded-lg border-l-4 border-gold bg-gold/[0.08] px-4 py-3 text-[13px] leading-relaxed text-ink">
              {theirs
                ? "You put this company forward, so if they fail to deliver it is yours to pursue with them. AfriLynq has not checked them and does not hold their insurance."
                : `The ${choice.proposed_by_side} put this company forward. If they fail to deliver, it is the ${choice.proposed_by_side} who answers for that choice.`}{" "}
              AfriLynq still holds the payment and will still read the
              conversation if a dispute is raised.
            </p>
          </>
        ) : (
          <p className="mt-2 text-sm leading-relaxed text-ink-soft">
            Going with an AfriLynq accredited delivery agent. They are
            verified, their insurance is current, and a failure on their side
            is covered by the platform.
          </p>
        )}

        <details className="mt-4">
          <summary className="cursor-pointer text-[13px] text-forest underline underline-offset-2">
            Change this
          </summary>
          <div className="mt-4">
            <Picker orderId={orderId} agents={agents} side={side} />
          </div>
        </details>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-gold/40 bg-gold/5 p-6">
      <h2 className="text-lg">How is this being delivered?</h2>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-soft">
        Choose before paying. It decides who is responsible if the goods do
        not arrive, so it is worth a moment.
      </p>
      <div className="mt-5">
        <Picker orderId={orderId} agents={agents} side={side} />
      </div>
    </div>
  );
}

function Picker({
  orderId,
  agents,
  side,
}: {
  orderId: string;
  agents: MatchedAgent[];
  side: "buyer" | "supplier";
}) {
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <div className="rounded-lg border border-sand-deep bg-paper p-5">
        <h3 className="text-[15px] font-bold text-forest">
          An AfriLynq delivery agent
        </h3>
        <p className="mt-1.5 text-[13px] leading-relaxed text-ink-soft">
          Checked, insured, and covered by the platform if something goes
          wrong. These are the agents that run this route and will carry
          these goods.
        </p>

        {agents.length === 0 ? (
          <p className="mt-4 rounded-lg bg-sand px-3.5 py-3 text-[13px] leading-relaxed text-ink-soft">
            No accredited agent currently covers this route. That is not a
            fault on your order; the directory is still growing. Use your own
            logistics company for this one.
          </p>
        ) : (
          <ul className="mt-4 space-y-2.5">
            {agents.map((a) => (
              <li key={a.id}>
                <form action={pickAgent} className="flex items-center gap-3">
                  <input type="hidden" name="order_id" value={orderId} />
                  <input type="hidden" name="carrier_id" value={a.id} />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13.5px] font-semibold text-ink">
                      {a.name}
                    </p>
                    <p className="text-[12px] text-stone">
                      {a.transit_days
                        ? `About ${a.transit_days} days`
                        : "Transit time on request"}
                      {a.chilled ? " / chilled" : ""}
                      {a.modes && a.modes.length > 0
                        ? ` / ${a.modes.join(", ")}`
                        : ""}
                    </p>
                  </div>
                  <button
                    type="submit"
                    className="shrink-0 rounded-lg bg-forest px-3.5 py-2 text-[13px] font-semibold text-white hover:bg-forest/90"
                  >
                    Use them
                  </button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="rounded-lg border border-sand-deep bg-paper p-5">
        <h3 className="text-[15px] font-bold text-forest">
          Your own logistics company
        </h3>
        <p className="mt-1.5 text-[13px] leading-relaxed text-ink-soft">
          Tell us who they are so the order carries a record of it.
        </p>

        {/*
          Said before the button, not after. Somebody about to hand goods to
          a haulier of their own should know what that changes while they
          can still change their mind.
        */}
        <p className="mt-3 rounded-lg border-l-4 border-gold bg-gold/10 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-ink">
          AfriLynq has not checked this company and does not hold their
          insurance. Because you are naming them, a failure by them is yours
          to pursue. The payment is still held until the goods are confirmed
          as arrived, and a dispute can still be raised.
        </p>

        <form action={pickOutside} className="mt-4 space-y-3.5">
          <input type="hidden" name="order_id" value={orderId} />

          <label className="block">
            <span className={label}>Logistics company</span>
            <input
              name="outside_name"
              required
              maxLength={160}
              className={input}
            />
          </label>

          <div className="grid gap-3.5 sm:grid-cols-2">
            <label className="block">
              <span className={label}>Port of loading</span>
              <input
                name="outside_origin_port"
                maxLength={120}
                className={input}
              />
            </label>
            <label className="block">
              <span className={label}>Port of discharge</span>
              <input
                name="outside_destination_port"
                maxLength={120}
                className={input}
              />
            </label>
          </div>

          <div className="grid gap-3.5 sm:grid-cols-2">
            <label className="block">
              <span className={label}>Days they have quoted</span>
              <input
                name="outside_transit_days"
                type="number"
                min={1}
                max={365}
                className={input}
              />
            </label>
            <label className="block">
              <span className={label}>Their contact</span>
              <input
                name="outside_contact"
                maxLength={120}
                className={input}
              />
            </label>
          </div>

          <button
            type="submit"
            className="w-full rounded-lg border border-forest px-4 py-2.5 text-[13px] font-semibold text-forest transition hover:bg-forest hover:text-white"
          >
            Use this company, as the {side}
          </button>
        </form>
      </div>
    </div>
  );
}
