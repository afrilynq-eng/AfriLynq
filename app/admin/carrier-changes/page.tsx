import { redirect } from "next/navigation";
import Link from "next/link";
import { requireAdmin } from "@/lib/supabase-server";
import { serviceClient } from "@/lib/supabase";
import AdminShell, { Panel } from "@/components/admin/Shell";
import { TableWrap, Th, Td, Empty } from "@/components/admin/Money";
import { FIELD_LABELS } from "@/lib/delivery-agents-shared";
import { markSeen } from "./actions";

export const dynamic = "force-dynamic";

/**
 * What approved agents have changed since you approved them.
 *
 * The gap this closes: approval is granted on a set of facts, and an agent
 * can change those facts afterwards. Their insurer, their cover limit,
 * their expiry date, their registered name. Every change has been logged
 * since the self service migration went in, and nothing read the log, so
 * an approval could go stale without anybody noticing.
 *
 * Insurance expiry is pulled to the top because it is the only field here
 * that silently takes an agent off the directory, so it is the only one
 * where a delay in looking has a cost to somebody.
 *
 * The agent name links to their public page rather than an admin record,
 * because there is no admin detail route for a carrier. A link to one
 * would be a 404 dressed up as a feature.
 */

export default async function AdminCarrierChangesPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; refused?: string; show?: string }>;
}) {
  const admin = await requireAdmin();
  if (!admin) redirect("/admin/login");

  const sp = await searchParams;
  const showSeen = sp.show === "checked";

  const supabase = serviceClient();

  let query = supabase
    .from("carrier_changes")
    .select(
      `id, field, old_value, new_value, changed_at, seen_at,
       carrier:carrier_id ( id, slug, name, verification )`
    )
    .order("changed_at", { ascending: false })
    .limit(200);

  query = showSeen ? query.not("seen_at", "is", null) : query.is("seen_at", null);

  const { data } = await query;
  const rows = (data as Record<string, unknown>[] | null) ?? [];

  const ordered = [...rows].sort((a, b) => {
    const ai = a.field === "insurance_expires_on" ? 0 : 1;
    const bi = b.field === "insurance_expires_on" ? 0 : 1;
    return ai - bi;
  });

  const insuranceWaiting = rows.filter(
    (r) => r.field === "insurance_expires_on" && r.seen_at === null
  ).length;

  return (
    <AdminShell
      admin={admin}
      title="Agent changes"
      subtitle="What approved agents have changed since you approved them"
    >
      {sp.notice === "seen" ? (
        <div className="mb-5 rounded-xl border border-[#2FA36B]/30 bg-[#2FA36B]/10 px-4 py-3 text-sm text-[#4CC98D]">
          Marked as checked. The agent can see that somebody looked.
        </div>
      ) : null}

      {sp.refused ? (
        <div className="mb-5 rounded-xl border border-[#C2453F]/30 bg-[#C2453F]/10 px-4 py-3 text-sm text-[#E58B85]">
          Refused: {sp.refused}
        </div>
      ) : null}

      <div className="mb-5 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm leading-relaxed text-white/60">
        You approved each of these agents on a set of facts. These are the
        facts that have moved since. Marking one checked is not an approval
        and changes nothing about their standing; it records that somebody
        looked, which is what the agent sees at their end.
      </div>

      {insuranceWaiting > 0 && !showSeen ? (
        <div className="mb-5 rounded-xl border border-gold/30 bg-gold/[0.07] px-4 py-3 text-sm leading-relaxed text-gold">
          <strong>
            {insuranceWaiting} insurance{" "}
            {insuranceWaiting === 1 ? "change" : "changes"} waiting.
          </strong>{" "}
          Insurance is the one field that takes an agent off the directory on
          its own. A renewal nobody looks at is an agent sitting idle
          wondering why the work stopped.
        </div>
      ) : null}

      <div className="mb-5 flex gap-2">
        <a
          href="/admin/carrier-changes"
          className={`rounded-lg px-3 py-1.5 text-sm transition ${
            showSeen
              ? "border border-white/15 text-white/60 hover:text-white"
              : "bg-gold text-[#1a1203]"
          }`}
        >
          Waiting
        </a>
        <a
          href="/admin/carrier-changes?show=checked"
          className={`rounded-lg px-3 py-1.5 text-sm transition ${
            showSeen
              ? "bg-gold text-[#1a1203]"
              : "border border-white/15 text-white/60 hover:text-white"
          }`}
        >
          Checked
        </a>
      </div>

      <Panel title={showSeen ? "Checked" : `Waiting (${rows.length})`}>
        {ordered.length === 0 ? (
          <Empty>
            {showSeen
              ? "Nothing has been checked yet."
              : "Nothing waiting. Every change an agent has made has been looked at."}
          </Empty>
        ) : (
          <TableWrap>
            <thead>
              <tr>
                <Th>Agent</Th>
                <Th>What changed</Th>
                <Th>From</Th>
                <Th>To</Th>
                <Th>When</Th>
                <Th>{""}</Th>
              </tr>
            </thead>
            <tbody>
              {ordered.map((r) => {
                const c = r.carrier as Record<string, unknown> | null;
                const isInsurance = r.field === "insurance_expires_on";

                return (
                  <tr key={String(r.id)}>
                    <Td>
                      {c?.slug ? (
                        <Link
                          href={`/delivery-agents/${String(c.slug)}`}
                          className="text-white hover:text-gold"
                        >
                          {String(c?.name ?? "Unknown")}
                        </Link>
                      ) : (
                        <span className="text-white">
                          {String(c?.name ?? "Unknown")}
                        </span>
                      )}
                      {c?.verification ? (
                        <span className="ml-2 text-[0.7rem] text-white/40">
                          {String(c.verification)}
                        </span>
                      ) : null}
                    </Td>
                    <Td>
                      <span className={isInsurance ? "text-gold" : "text-white/80"}>
                        {FIELD_LABELS[String(r.field)] ?? String(r.field)}
                      </span>
                    </Td>
                    <Td muted>{r.old_value ? String(r.old_value) : "not set"}</Td>
                    <Td>{r.new_value ? String(r.new_value) : "not set"}</Td>
                    <Td muted>{String(r.changed_at).slice(0, 10)}</Td>
                    <Td>
                      {showSeen ? (
                        <span className="text-white/40">
                          {String(r.seen_at).slice(0, 10)}
                        </span>
                      ) : (
                        <form action={markSeen}>
                          <input type="hidden" name="change_id" value={String(r.id)} />
                          <button
                            type="submit"
                            className="rounded-lg border border-white/15 px-2.5 py-1 text-xs text-white/70 transition hover:border-gold hover:text-gold"
                          >
                            Checked
                          </button>
                        </form>
                      )}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </TableWrap>
        )}
      </Panel>
    </AdminShell>
  );
}
