import { redirect } from "next/navigation";
import Link from "next/link";
import { requireAdmin } from "@/lib/supabase-server";
import { serviceClient } from "@/lib/supabase";
import AdminShell, { Panel } from "@/components/admin/Shell";
import { TableWrap, Th, Td, Empty } from "@/components/admin/Money";
import { formatMinor } from "@/lib/money";
import { PLACEMENTS } from "@/lib/promotions";
import { settle } from "./actions";

export const dynamic = "force-dynamic";

/**
 * Placements waiting on somebody here.
 *
 * Reads with the service key because an administrator has to see every
 * supplier's requests, which the row policy deliberately hides from
 * everyone else. The decision goes back through the session, so the
 * database still checks who is asking.
 *
 * The queue is ordered by who is waiting on us rather than by date. A
 * request nobody has looked at is money not taken.
 */

const NOTICE: Record<string, { text: string; tone: string }> = {
  paid: {
    text: "Marked paid. The placement is live now, or starts on the date you gave.",
    tone: "border-[#2FA36B]/30 bg-[#2FA36B]/10 text-[#4CC98D]",
  },
  awaiting_payment: {
    text: "Approved and waiting for payment. Nothing is on screen yet.",
    tone: "border-gold/30 bg-gold/10 text-gold",
  },
  declined: {
    text: "Turned down. The supplier can read your note.",
    tone: "border-gold/30 bg-gold/10 text-gold",
  },
  needreason: {
    text: "Turning one down needs a reason. The supplier sees it and it is the only thing they have to act on.",
    tone: "border-[#C2453F]/30 bg-[#C2453F]/10 text-[#E58B85]",
  },
  needref: {
    text: "Marking something paid needs the payment reference. Without it nobody can reconcile this against the bank later.",
    tone: "border-[#C2453F]/30 bg-[#C2453F]/10 text-[#E58B85]",
  },
  unknown: {
    text: "That decision was not recognised.",
    tone: "border-[#C2453F]/30 bg-[#C2453F]/10 text-[#E58B85]",
  },
};

const STATE: Record<string, { label: string; cls: string; rank: number }> = {
  requested: { label: "Needs a look", cls: "bg-gold/15 text-gold", rank: 0 },
  awaiting_payment: {
    label: "Waiting for payment",
    cls: "bg-gold/15 text-gold",
    rank: 1,
  },
  paid: { label: "Paid", cls: "bg-[#2FA36B]/15 text-[#4CC98D]", rank: 2 },
  declined: { label: "Turned down", cls: "bg-white/10 text-white/60", rank: 3 },
  cancelled: { label: "Cancelled", cls: "bg-white/10 text-white/60", rank: 4 },
};

interface Row {
  id: string;
  placement: string;
  status: string;
  price_minor: number;
  currency: string;
  starts_on: string | null;
  ends_on: string | null;
  payment_ref: string | null;
  admin_note: string | null;
  created_at: string;
  products: { name: string; slug: string } | { name: string; slug: string }[] | null;
  companies:
    | { legal_name: string; trading_name: string | null }
    | { legal_name: string; trading_name: string | null }[]
    | null;
}

const one = <T,>(v: T | T[] | null): T | null =>
  Array.isArray(v) ? (v[0] ?? null) : v;

export default async function AdminPromotionsPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; refused?: string }>;
}) {
  const admin = await requireAdmin();
  if (!admin) redirect("/admin/login");

  const { notice, refused } = await searchParams;
  const svc = serviceClient();

  const [{ data }, { data: planData }] = await Promise.all([
    svc
      .from("promotions")
      .select(
        "id, placement, status, price_minor, currency, starts_on, ends_on, " +
          "payment_ref, admin_note, created_at, " +
          "products ( name, slug ), companies ( legal_name, trading_name )"
      )
      .order("created_at", { ascending: false }),
    svc
      .from("promotion_plans")
      .select("placement, slots")
      .eq("active", true),
  ]);

  const rows = ((data as unknown as Row[]) ?? [])
    .slice()
    .sort(
      (a, b) =>
        (STATE[a.status]?.rank ?? 9) - (STATE[b.status]?.rank ?? 9) ||
        b.created_at.localeCompare(a.created_at)
    );

  const waiting = rows.filter(
    (r) => r.status === "requested" || r.status === "awaiting_payment"
  ).length;

  const today = new Date().toISOString().slice(0, 10);
  const liveNow = rows.filter(
    (r) =>
      r.status === "paid" &&
      r.starts_on &&
      r.ends_on &&
      r.starts_on <= today &&
      r.ends_on >= today
  );

  // How full each strip is right now, so somebody settling a request knows
  // before they try rather than after the database refuses them.
  const slots = new Map<string, number>();
  for (const p of (planData as { placement: string; slots: number }[]) ?? []) {
    slots.set(p.placement, Math.max(slots.get(p.placement) ?? 0, p.slots));
  }
  const takenNow = new Map<string, number>();
  for (const r of liveNow) {
    takenNow.set(r.placement, (takenNow.get(r.placement) ?? 0) + 1);
  }

  const message = notice ? NOTICE[notice] : undefined;

  return (
    <AdminShell
      admin={admin}
      title="Promotions"
      subtitle="Paid placements, and what each one is waiting on"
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

      <div className="mb-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[...slots.entries()].map(([placement, total]) => {
          const taken = takenNow.get(placement) ?? 0;
          return (
            <div
              key={placement}
              className="rounded-lg border border-white/10 bg-white/[0.03] px-4 py-3"
            >
              <p className="text-[0.68rem] tracking-wide text-white/40 uppercase">
                {PLACEMENTS[placement]?.label ?? placement}
              </p>
              <p className="mt-1 text-lg text-white">
                {taken} of {total} running
              </p>
              <p className="mt-0.5 text-[0.72rem] text-white/40">
                {taken >= total
                  ? "Full today. A new run has to start after one ends."
                  : `${total - taken} free today`}
              </p>
            </div>
          );
        })}
      </div>

      <Panel
        title={waiting === 0 ? "Placements" : `Placements . ${waiting} waiting on you`}
      >
        {rows.length === 0 ? (
          <Empty>
            No placements requested yet. Suppliers ask for one from Promote in
            their account.
          </Empty>
        ) : (
          <TableWrap>
            <thead>
              <tr>
                <Th>Listing</Th>
                <Th>Supplier</Th>
                <Th>Placement</Th>
                <Th>Price</Th>
                <Th>Dates</Th>
                <Th>State</Th>
                <Th>Settle</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const product = one(r.products);
                const company = one(r.companies);
                const state = STATE[r.status] ?? STATE.cancelled;
                const open =
                  r.status === "requested" || r.status === "awaiting_payment";

                return (
                  <tr key={r.id}>
                    <Td>
                      <span className="font-semibold text-white">
                        {product?.name ?? "A listing"}
                      </span>
                    </Td>
                    <Td>
                      {company?.trading_name || company?.legal_name || "Unknown"}
                    </Td>
                    <Td>{PLACEMENTS[r.placement]?.label ?? r.placement}</Td>
                    <Td>{formatMinor(r.price_minor, r.currency)}</Td>
                    <Td>
                      {r.starts_on && r.ends_on ? (
                        <>
                          {r.starts_on} to {r.ends_on}
                        </>
                      ) : (
                        <span className="text-white/35">Not set</span>
                      )}
                      {r.payment_ref && (
                        <span className="block text-[0.7rem] text-white/40">
                          {r.payment_ref}
                        </span>
                      )}
                    </Td>
                    <Td>
                      <span
                        className={`inline-block rounded-full px-2.5 py-1 text-[0.68rem] font-semibold ${state.cls}`}
                      >
                        {state.label}
                      </span>
                      {r.admin_note && (
                        <span className="mt-1 block max-w-[16rem] text-[0.7rem] text-white/40">
                          {r.admin_note}
                        </span>
                      )}
                    </Td>
                    <Td>
                      {open ? (
                        <form action={settle} className="space-y-2">
                          <input type="hidden" name="promotion_id" value={r.id} />

                          <input
                            type="date"
                            name="starts_on"
                            min={today}
                            defaultValue={r.starts_on ?? today}
                            aria-label="Start date"
                            className="w-full rounded border border-white/10 bg-white/[0.04] px-2 py-1.5 text-[0.75rem] text-white outline-none focus:border-gold"
                          />
                          <input
                            name="payment_ref"
                            placeholder="Bank reference"
                            aria-label="Payment reference"
                            className="w-full rounded border border-white/10 bg-white/[0.04] px-2 py-1.5 text-[0.75rem] text-white outline-none focus:border-gold"
                          />
                          <input
                            name="note"
                            placeholder="Note to the supplier"
                            aria-label="Note to the supplier"
                            className="w-full rounded border border-white/10 bg-white/[0.04] px-2 py-1.5 text-[0.75rem] text-white outline-none focus:border-gold"
                          />

                          <div className="flex flex-wrap gap-1.5">
                            {r.status === "requested" && (
                              <button
                                type="submit"
                                name="decision"
                                value="awaiting_payment"
                                className="rounded border border-white/15 px-2.5 py-1.5 text-[0.72rem] font-bold text-white/80 hover:bg-white/5"
                              >
                                Invoice
                              </button>
                            )}
                            <button
                              type="submit"
                              name="decision"
                              value="paid"
                              className="rounded bg-[#2FA36B] px-2.5 py-1.5 text-[0.72rem] font-bold text-white hover:brightness-110"
                            >
                              Paid, go live
                            </button>
                            <button
                              type="submit"
                              name="decision"
                              value="declined"
                              className="rounded border border-[#C2453F]/40 px-2.5 py-1.5 text-[0.72rem] font-bold text-[#E58B85] hover:bg-[#C2453F]/10"
                            >
                              Decline
                            </button>
                          </div>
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
        There is no card payment yet, so &quot;Paid&quot; means somebody has
        checked the bank and seen the money. The reference is required so this
        can be reconciled later. When a provider is connected it fills in the
        same two fields and nothing else changes.{" "}
        <Link href="/marketplace" className="text-gold hover:underline">
          See the strip
        </Link>
      </p>
    </AdminShell>
  );
}
