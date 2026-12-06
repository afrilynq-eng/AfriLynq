import Link from "next/link";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/supabase-server";
import { serviceClient } from "@/lib/supabase";
import AdminShell, { Panel } from "@/components/admin/Shell";
import { TableWrap, Th, Td, Empty } from "@/components/admin/Money";
import { COUNTRIES } from "@/lib/countries";

export const dynamic = "force-dynamic";

/**
 * The delivery agent review queue.
 *
 * Reads through the service key because an administrator has to see the
 * registrations that are deliberately invisible to everybody else: a draft
 * nobody has finished, a rejection from last month, an agent whose insurance
 * ran out on Tuesday. The decision itself goes back through the session, so
 * the database still checks who is asking.
 *
 * Ordered by what is waiting on us rather than by date. Submitted first,
 * then lapsed cover, then everything else.
 */

const NOTICE: Record<string, { text: string; tone: string }> = {
  verified: {
    text: "Verified. They are now public and can be assigned jobs.",
    tone: "border-[#2FA36B]/30 bg-[#2FA36B]/10 text-[#4CC98D]",
  },
  rejected: {
    text: "Turned down. They can see your note and send it back when it is put right.",
    tone: "border-gold/30 bg-gold/10 text-gold",
  },
  suspended: {
    text: "Suspended. They are off the directory and out of the picker.",
    tone: "border-gold/30 bg-gold/10 text-gold",
  },
  unknown: {
    text: "That decision was not recognised.",
    tone: "border-[#C2453F]/30 bg-[#C2453F]/10 text-[#E58B85]",
  },
};

const STATE: Record<string, { label: string; cls: string; rank: number }> = {
  submitted: { label: "Waiting on us", cls: "bg-gold/15 text-gold", rank: 0 },
  verified: { label: "Verified", cls: "bg-[#2FA36B]/15 text-[#4CC98D]", rank: 2 },
  rejected: { label: "Turned down", cls: "bg-[#C2453F]/15 text-[#E58B85]", rank: 3 },
  suspended: { label: "Suspended", cls: "bg-[#C2453F]/15 text-[#E58B85]", rank: 3 },
  draft: { label: "Not sent yet", cls: "bg-white/10 text-white/60", rank: 4 },
};

interface Row {
  id: string;
  name: string;
  legal_name: string | null;
  slug: string | null;
  country_code: string | null;
  verification: string;
  active: boolean;
  self_registered: boolean;
  modes: string[] | null;
  insurance_expires_on: string | null;
  submitted_at: string | null;
  reviewed_at: string | null;
}

function lapsed(row: Row): boolean {
  return (
    row.verification === "verified" &&
    row.insurance_expires_on != null &&
    row.insurance_expires_on < new Date().toISOString().slice(0, 10)
  );
}

export default async function AdminDeliveryAgentsPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string }>;
}) {
  const admin = await requireAdmin();
  if (!admin) redirect("/admin/login");

  const { notice } = await searchParams;
  const svc = serviceClient();

  const { data } = await svc
    .from("carriers")
    .select(
      "id, name, legal_name, slug, country_code, verification, active, " +
        "self_registered, modes, insurance_expires_on, submitted_at, reviewed_at"
    )
    .order("submitted_at", { ascending: false, nullsFirst: false });

  const rows = ((data as unknown as Row[]) ?? []).slice().sort((a, b) => {
    // Lapsed cover on a verified agent is the quietest failure here, so it
    // is sorted next to the queue rather than lost among the verified.
    const rank = (r: Row) => (lapsed(r) ? 1 : (STATE[r.verification]?.rank ?? 5));
    const diff = rank(a) - rank(b);
    return diff !== 0 ? diff : a.name.localeCompare(b.name);
  });

  const waiting = rows.filter((r) => r.verification === "submitted").length;
  const lapsedCount = rows.filter(lapsed).length;
  const countryName = new Map(COUNTRIES.map((c) => [c.code, c.name]));
  const note = notice ? NOTICE[notice] : undefined;

  return (
    <AdminShell
      admin={admin}
      title="Delivery agents"
      subtitle="Logistics companies that have registered, and what each one is waiting on"
    >
      {note && (
        <p className={`mb-5 rounded-lg border px-4 py-3 text-sm ${note.tone}`}>
          {note.text}
        </p>
      )}

      {lapsedCount > 0 && (
        <p className="mb-5 rounded-lg border border-[#C2453F]/30 bg-[#C2453F]/10 px-4 py-3 text-sm text-[#E58B85]">
          {lapsedCount} verified agent{lapsedCount === 1 ? " has" : "s have"}{" "}
          insurance that has expired. They are already off the directory and
          out of the picker. Chase the certificate or suspend them.
        </p>
      )}

      <Panel
        title={
          waiting === 0
            ? "Registrations"
            : `Registrations . ${waiting} waiting on you`
        }
        action={
          <Link
            href="/admin/carriers"
            className="text-[0.72rem] font-semibold text-white/50 hover:text-white"
          >
            Agent registry
          </Link>
        }
      >
        {rows.length === 0 ? (
          <Empty>
            No delivery agents yet. One appears here as soon as a logistics
            company starts a registration at /delivery-agents/join.
          </Empty>
        ) : (
          <TableWrap>
            <thead>
              <tr>
                <Th>Company</Th>
                <Th>Based</Th>
                <Th>Modes</Th>
                <Th>Insurance</Th>
                <Th>State</Th>
                <Th>How</Th>
                <Th> </Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const state = STATE[r.verification] ?? STATE.draft;
                const expired = lapsed(r);

                return (
                  <tr key={r.id}>
                    <Td>
                      <span className="font-semibold text-white">{r.name}</span>
                      {r.legal_name && r.legal_name !== r.name && (
                        <span className="block text-[0.72rem] text-white/40">
                          {r.legal_name}
                        </span>
                      )}
                    </Td>
                    <Td>
                      {r.country_code
                        ? (countryName.get(r.country_code) ?? r.country_code)
                        : "Not stated"}
                    </Td>
                    <Td>
                      {(r.modes ?? []).length > 0
                        ? (r.modes ?? []).join(", ")
                        : "Not stated"}
                    </Td>
                    <Td>
                      {r.insurance_expires_on ? (
                        <span className={expired ? "text-[#E58B85]" : undefined}>
                          {expired ? "Expired " : "To "}
                          {r.insurance_expires_on}
                        </span>
                      ) : (
                        <span className="text-white/40">None on file</span>
                      )}
                    </Td>
                    <Td>
                      <span
                        className={`inline-block rounded-full px-2.5 py-1 text-[0.68rem] font-semibold ${state.cls}`}
                      >
                        {state.label}
                      </span>
                    </Td>
                    <Td>
                      <span className="text-[0.72rem] text-white/40">
                        {r.self_registered ? "Registered itself" : "Added here"}
                      </span>
                    </Td>
                    <Td>
                      <Link
                        href={`/admin/delivery-agents/${r.id}`}
                        className="font-semibold text-gold hover:underline"
                      >
                        {r.verification === "submitted" ? "Review" : "Open"}
                      </Link>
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
