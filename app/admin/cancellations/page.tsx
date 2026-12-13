import { redirect } from "next/navigation";
import Link from "next/link";
import { requireAdmin } from "@/lib/supabase-server";
import { serviceClient } from "@/lib/supabase";
import AdminShell, { Panel } from "@/components/admin/Shell";
import { TableWrap, Th, Td, Empty } from "@/components/admin/Money";
import { formatMinor } from "@/lib/money";
import { BASIS, STAGE } from "@/lib/cancellations";
import { decide } from "./actions";

export const dynamic = "force-dynamic";

/**
 * Cancellation requests waiting on somebody here.
 *
 * Reads with the service key so an administrator sees every order's
 * requests. The decision goes back through the session, so the database
 * still checks who is asking.
 *
 * The refund figure is deliberately not an input on this screen. It is
 * worked out from the order total and the costs stated, so there is no way
 * for a mistyped amount to leave with no trace back to the order it came
 * from.
 */

const NOTICE: Record<string, { text: string; tone: string }> = {
  agreed: {
    text: "Agreed. The order is cancelled and a refund has been raised for the stated amount.",
    tone: "border-[#2FA36B]/30 bg-[#2FA36B]/10 text-[#4CC98D]",
  },
  refused: {
    text: "Not agreed. Both sides can read your note on the order.",
    tone: "border-gold/30 bg-gold/10 text-gold",
  },
  needreason: {
    text: "Refusing needs a reason. It is the only thing they have to act on.",
    tone: "border-[#C2453F]/30 bg-[#C2453F]/10 text-[#E58B85]",
  },
  badcosts: {
    text: "Costs must be a number, in whole currency units.",
    tone: "border-[#C2453F]/30 bg-[#C2453F]/10 text-[#E58B85]",
  },
  unknown: {
    text: "That decision was not recognised.",
    tone: "border-[#C2453F]/30 bg-[#C2453F]/10 text-[#E58B85]",
  },
};

const STATE: Record<string, { label: string; cls: string; rank: number }> = {
  open: { label: "Waiting on you", cls: "bg-gold/15 text-gold", rank: 0 },
  agreed: { label: "Agreed", cls: "bg-[#2FA36B]/15 text-[#4CC98D]", rank: 1 },
  refused: { label: "Not agreed", cls: "bg-white/10 text-white/60", rank: 2 },
  withdrawn: { label: "Withdrawn", cls: "bg-white/10 text-white/60", rank: 3 },
};

interface Row {
  id: string;
  order_id: string;
  requested_side: string;
  reason: string;
  status_at_request: string;
  rule_basis: string;
  status: string;
  costs_minor: number | null;
  refund_minor: number | null;
  currency: string | null;
  decision_note: string | null;
  created_at: string;
  orders:
    | { reference: string; total_minor: number; currency: string }
    | { reference: string; total_minor: number; currency: string }[]
    | null;
}

const one = <T,>(v: T | T[] | null): T | null =>
  Array.isArray(v) ? (v[0] ?? null) : v;

export default async function AdminCancellationsPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; refused?: string }>;
}) {
  const admin = await requireAdmin();
  if (!admin) redirect("/admin/login");

  const { notice, refused } = await searchParams;
  const svc = serviceClient();

  const { data } = await svc
    .from("order_cancellations")
    .select(
      "id, order_id, requested_side, reason, status_at_request, rule_basis, " +
        "status, costs_minor, refund_minor, currency, decision_note, created_at, " +
        "orders ( reference, total_minor, currency )"
    )
    .order("created_at", { ascending: false });

  const rows = ((data as unknown as Row[]) ?? [])
    .slice()
    .sort(
      (a, b) =>
        (STATE[a.status]?.rank ?? 9) - (STATE[b.status]?.rank ?? 9) ||
        b.created_at.localeCompare(a.created_at)
    );

  const waiting = rows.filter((r) => r.status === "open").length;
  const message = notice ? NOTICE[notice] : undefined;

  return (
    <AdminShell
      admin={admin}
      title="Cancellations"
      subtitle="Requests to stop an order, and what the policy allows at that stage"
    >
      {message && (
        <p className={`mb-5 rounded-lg border px-4 py-3 text-sm ${message.tone}`}>
          {message.text}
        </p>
      )}
      {refused && (
        <p className="mb-5 rounded-lg border border-[#C2453F]/30 bg-[#C2453F]/10 px-4 py-3 text-sm text-[#E58B85]">
          {refused}
        </p>
      )}

      <Panel
        title={waiting === 0 ? "Requests" : `Requests . ${waiting} waiting on you`}
        action={
          <Link
            href="/refunds"
            className="text-[0.72rem] font-semibold text-white/50 hover:text-white"
          >
            The published policy
          </Link>
        }
      >
        {rows.length === 0 ? (
          <Empty>
            No cancellation requests. Traders raise one from the order in
            their account.
          </Empty>
        ) : (
          <TableWrap>
            <thead>
              <tr>
                <Th>Order</Th>
                <Th>Asked by</Th>
                <Th>Stage and terms</Th>
                <Th>Reason</Th>
                <Th>State</Th>
                <Th>Decide</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const order = one(r.orders);
                const state = STATE[r.status] ?? STATE.withdrawn;
                const open = r.status === "open";
                const needsCosts = r.rule_basis === "less_costs";

                return (
                  <tr key={r.id}>
                    <Td>
                      <Link
                        href={`/admin/orders/${r.order_id}`}
                        className="font-semibold text-gold hover:underline"
                      >
                        {order?.reference ?? "Order"}
                      </Link>
                      {order && (
                        <span className="block text-[0.72rem] text-white/40">
                          {formatMinor(order.total_minor, order.currency)}
                        </span>
                      )}
                    </Td>
                    <Td>{r.requested_side}</Td>
                    <Td>
                      {STAGE[r.status_at_request] ?? r.status_at_request}
                      <span className="block text-[0.72rem] text-white/40">
                        {BASIS[r.rule_basis] ?? r.rule_basis}
                      </span>
                    </Td>
                    <Td>
                      <span className="block max-w-[18rem] text-white/80">
                        {r.reason}
                      </span>
                    </Td>
                    <Td>
                      <span
                        className={`inline-block rounded-full px-2.5 py-1 text-[0.68rem] font-semibold ${state.cls}`}
                      >
                        {state.label}
                      </span>
                      {r.refund_minor != null && r.currency && (
                        <span className="mt-1 block text-[0.72rem] text-white/60">
                          Refunded {formatMinor(r.refund_minor, r.currency)}
                        </span>
                      )}
                      {r.decision_note && (
                        <span className="mt-1 block max-w-[16rem] text-[0.7rem] text-white/40">
                          {r.decision_note}
                        </span>
                      )}
                    </Td>
                    <Td>
                      {open ? (
                        <form action={decide} className="space-y-2">
                          <input type="hidden" name="request_id" value={r.id} />

                          {needsCosts && (
                            <input
                              name="costs"
                              inputMode="decimal"
                              placeholder={`Costs already spent (${order?.currency ?? ""})`}
                              aria-label="Costs already spent"
                              className="w-full rounded border border-white/10 bg-white/[0.04] px-2 py-1.5 text-[0.75rem] text-white outline-none focus:border-gold"
                            />
                          )}
                          <input
                            name="note"
                            placeholder="Note to both sides"
                            aria-label="Note to both sides"
                            className="w-full rounded border border-white/10 bg-white/[0.04] px-2 py-1.5 text-[0.75rem] text-white outline-none focus:border-gold"
                          />

                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="submit"
                              name="decision"
                              value="agreed"
                              className="rounded bg-[#2FA36B] px-2.5 py-1.5 text-[0.72rem] font-bold text-white hover:brightness-110"
                            >
                              Agree and refund
                            </button>
                            <button
                              type="submit"
                              name="decision"
                              value="refused"
                              className="rounded border border-[#C2453F]/40 px-2.5 py-1.5 text-[0.72rem] font-bold text-[#E58B85] hover:bg-[#C2453F]/10"
                            >
                              Do not agree
                            </button>
                          </div>

                          {needsCosts && (
                            <p className="text-[0.68rem] leading-relaxed text-white/40">
                              Ask the supplier what they have spent before
                              agreeing. Leave it blank and the database will
                              refuse, which is deliberate.
                            </p>
                          )}
                        </form>
                      ) : (
                        <span className="text-[0.72rem] text-white/35">
                          Settled
                        </span>
                      )}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </TableWrap>
        )}
      </Panel>

      <p className="mt-5 text-[0.78rem] leading-relaxed text-white/40">
        The refund amount is worked out from the order total and the costs
        you state, so it always reconciles against the order. Agreeing raises
        a pending refund; it does not move money on its own until the
        payment provider is connected.
      </p>
    </AdminShell>
  );
}
