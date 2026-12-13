import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/supabase-server";
import { serviceClient } from "@/lib/supabase";
import AdminShell, { Panel } from "@/components/admin/Shell";
import { TableWrap, Th, Td } from "@/components/admin/Money";
import { formatMinor } from "@/lib/money";
import { saveVat } from "./actions";

export const dynamic = "force-dynamic";

/**
 * VAT settings.
 *
 * One switch, and it changes what every customer is charged, so the screen
 * is written to be read rather than skimmed: it states the assumption the
 * whole thing rests on, shows worked examples against the live setting, and
 * says plainly that an accountant signs this off rather than a developer.
 */

const NOTICE: Record<string, { text: string; tone: string }> = {
  on: {
    text: "VAT is on. UK customers are now charged on AfriLynq's fees from this moment.",
    tone: "border-[#2FA36B]/30 bg-[#2FA36B]/10 text-[#4CC98D]",
  },
  off: {
    text: "VAT is off. No VAT is added to anything.",
    tone: "border-gold/30 bg-gold/10 text-gold",
  },
  neednumber: {
    text: "A registered business has to show its VAT number on its invoices. Add the number before switching this on.",
    tone: "border-[#C2453F]/30 bg-[#C2453F]/10 text-[#E58B85]",
  },
  unknown: {
    text: "That basis was not recognised.",
    tone: "border-[#C2453F]/30 bg-[#C2453F]/10 text-[#E58B85]",
  },
};

export default async function AdminVatPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; refused?: string }>;
}) {
  const admin = await requireAdmin();
  if (!admin) redirect("/admin/login");

  const sp = await searchParams;
  const notice = sp.notice ? NOTICE[sp.notice] : null;

  const supabase = serviceClient();

  const { data: settings } = await supabase
    .from("vat_settings")
    .select("*")
    .eq("id", 1)
    .maybeSingle();

  const { data: rates } = await supabase
    .from("vat_rates")
    .select("country, code, percent, valid_from, valid_to")
    .order("valid_from", { ascending: false });

  const s = settings as Record<string, unknown> | null;
  const on = Boolean(s?.is_registered);

  // Worked against the live setting, so the examples change the moment the
  // switch does. A £100 fee is the easiest number to check by eye.
  const { data: exUk } = await supabase.rpc("fee_vat", {
    p_net_minor: 10000,
    p_customer_country: "GB",
    p_customer_is_business: true,
  });
  const { data: exNg } = await supabase.rpc("fee_vat", {
    p_net_minor: 10000,
    p_customer_country: "NG",
    p_customer_is_business: true,
  });

  const uk = (exUk as Record<string, unknown>[] | null)?.[0] ?? null;
  const ng = (exNg as Record<string, unknown>[] | null)?.[0] ?? null;

  // What has actually been charged, so there is a figure to check against
  // the return rather than a promise that it works.
  const { data: charged } = await supabase
    .from("promotions")
    .select("vat_minor, vat_treatment, currency")
    .eq("status", "paid")
    .not("vat_minor", "is", null);

  const rows = (charged as Record<string, unknown>[] | null) ?? [];
  const collected = rows.reduce((a, r) => a + Number(r.vat_minor ?? 0), 0);
  const outside = rows.filter((r) => r.vat_treatment === "outside_scope").length;

  return (
    <AdminShell
      admin={admin}
      title="VAT"
      subtitle="What AfriLynq charges on its own fees, and on whom"
    >
      {notice ? (
        <div className={`mb-5 rounded-xl border px-4 py-3 text-sm ${notice.tone}`}>
          {notice.text}
        </div>
      ) : null}

      {sp.refused ? (
        <div className="mb-5 rounded-xl border border-[#C2453F]/30 bg-[#C2453F]/10 px-4 py-3 text-sm text-[#E58B85]">
          Refused: {sp.refused}
        </div>
      ) : null}

      <div
        className={`mb-6 rounded-xl border px-4 py-3 text-sm ${
          on
            ? "border-[#2FA36B]/30 bg-[#2FA36B]/10 text-[#4CC98D]"
            : "border-white/10 bg-white/[0.03] text-white/70"
        }`}
      >
        {on ? (
          <>
            <strong>VAT is on.</strong> Registered as{" "}
            <span className="font-mono">{String(s?.vat_number ?? "")}</span>
            {s?.registered_from ? ` from ${String(s.registered_from)}` : ""}.
          </>
        ) : (
          <>
            <strong>VAT is off.</strong> Nothing is being charged. This is the
            correct setting until the registration number arrives: adding VAT
            without one makes every invoice invalid.
          </>
        )}
      </div>

      <Panel title="What this is built on">
        <div className="space-y-3 px-5 py-4 text-sm leading-relaxed text-white/70">
          <p>
            AfriLynq charges VAT on <strong>its own fees</strong>, which is the
            commission, the service charge and paid placements. It does not
            charge VAT on the value of the goods moving between a supplier and
            a buyer.
          </p>
          <p>
            That is the ordinary shape of a marketplace, it matches how the
            business already describes itself, and it is the far lower
            exposure: as a principal, AfriLynq would be accounting for VAT on
            the full goods value of every order rather than on its cut.
          </p>
          <p className="rounded-lg border border-gold/30 bg-gold/[0.07] px-3 py-2 text-gold">
            It is also an accountant&apos;s determination and not a
            developer&apos;s. The basis below is set to{" "}
            <strong>{String(s?.supply_basis ?? "agent")}</strong>. Get it
            confirmed in writing before the first invoice goes out.
          </p>
        </div>
      </Panel>

      <div className="mt-6">
        <Panel title="Worked through, on the live setting">
          <TableWrap>
            <thead>
              <tr>
                <Th>A £100 fee charged to</Th>
                <Th>VAT</Th>
                <Th>They pay</Th>
                <Th>Why</Th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <Td>A buyer in the United Kingdom</Td>
                <Td>
                  {uk ? formatMinor(Number(uk.vat_minor), "GBP") : "-"}
                  {uk && Number(uk.percent) > 0 ? ` (${Number(uk.percent)}%)` : ""}
                </Td>
                <Td>{uk ? formatMinor(Number(uk.gross_minor), "GBP") : "-"}</Td>
                <Td muted>{uk ? String(uk.note) : "-"}</Td>
              </tr>
              <tr>
                <Td>A supplier in Nigeria</Td>
                <Td>
                  {ng ? formatMinor(Number(ng.vat_minor), "GBP") : "-"}
                  {ng && Number(ng.percent) > 0 ? ` (${Number(ng.percent)}%)` : ""}
                </Td>
                <Td>{ng ? formatMinor(Number(ng.gross_minor), "GBP") : "-"}</Td>
                <Td muted>{ng ? String(ng.note) : "-"}</Td>
              </tr>
            </tbody>
          </TableWrap>
          <p className="border-t border-white/10 px-5 py-3 text-xs leading-relaxed text-white/50">
            The second row is the one worth understanding. For services
            between businesses the place of supply is where the customer
            belongs, so a supplier outside the UK is outside the scope of UK
            VAT. Most AfriLynq suppliers are, which means most supplier
            commission carries no UK VAT at all. Their invoice says so in
            words rather than showing a zero somebody will query.
          </p>
        </Panel>
      </div>

      <div className="mt-6">
        <Panel title="Charged so far">
          <div className="grid grid-cols-1 gap-px bg-white/10 sm:grid-cols-3">
            <div className="bg-[#0f1a14] px-5 py-4">
              <div className="text-xs uppercase tracking-wide text-white/40">
                VAT on placements
              </div>
              <div className="mt-1 text-2xl text-white">
                {formatMinor(collected, "GBP")}
              </div>
            </div>
            <div className="bg-[#0f1a14] px-5 py-4">
              <div className="text-xs uppercase tracking-wide text-white/40">
                Placements invoiced
              </div>
              <div className="mt-1 text-2xl text-white">{rows.length}</div>
            </div>
            <div className="bg-[#0f1a14] px-5 py-4">
              <div className="text-xs uppercase tracking-wide text-white/40">
                Of those, outside the scope
              </div>
              <div className="mt-1 text-2xl text-white">{outside}</div>
            </div>
          </div>
          <p className="border-t border-white/10 px-5 py-3 text-xs leading-relaxed text-white/50">
            Each figure is the VAT worked out on the day that placement was
            paid, stored against it. It is not recomputed, so a rate change
            tomorrow does not rewrite what was charged yesterday.
          </p>
        </Panel>
      </div>

      <div className="mt-6">
        <Panel title="Settings">
          <form action={saveVat} className="space-y-5 px-5 py-5">
            <div>
              <label className="block text-xs uppercase tracking-wide text-white/40">
                Registered for VAT
              </label>
              <select
                name="is_registered"
                defaultValue={on ? "yes" : "no"}
                className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#0a1410] px-3 py-2 text-sm text-white"
              >
                <option value="no">No, do not charge VAT</option>
                <option value="yes">Yes, charge VAT</option>
              </select>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs uppercase tracking-wide text-white/40">
                  VAT number
                </label>
                <input
                  name="vat_number"
                  defaultValue={String(s?.vat_number ?? "")}
                  placeholder="GB123456789"
                  className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#0a1410] px-3 py-2 font-mono text-sm text-white placeholder:text-white/25"
                />
                <p className="mt-1 text-xs text-white/40">
                  Printed on every invoice. Required before VAT can be
                  switched on.
                </p>
              </div>
              <div>
                <label className="block text-xs uppercase tracking-wide text-white/40">
                  Registered from
                </label>
                <input
                  type="date"
                  name="registered_from"
                  defaultValue={String(s?.registered_from ?? "")}
                  className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#0a1410] px-3 py-2 text-sm text-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs uppercase tracking-wide text-white/40">
                Basis
              </label>
              <select
                name="supply_basis"
                defaultValue={String(s?.supply_basis ?? "agent")}
                className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#0a1410] px-3 py-2 text-sm text-white"
              >
                <option value="agent">
                  Agent, VAT on AfriLynq&apos;s fees only
                </option>
                <option value="principal">
                  Principal, VAT on the goods as well
                </option>
              </select>
              <p className="mt-1 text-xs text-white/40">
                Only change this on an accountant&apos;s written advice. It
                decides whether VAT falls on a few percent of each order or on
                all of it.
              </p>
            </div>

            <div>
              <label className="block text-xs uppercase tracking-wide text-white/40">
                Note for invoices
              </label>
              <input
                name="invoice_note"
                defaultValue={String(s?.invoice_note ?? "")}
                placeholder="Optional. Appears under the VAT line."
                className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#0a1410] px-3 py-2 text-sm text-white placeholder:text-white/25"
              />
            </div>

            <button
              type="submit"
              className="rounded-lg bg-gold px-4 py-2 text-sm font-medium text-[#1a1203] transition hover:bg-[#e0a13a]"
            >
              Save
            </button>
          </form>
        </Panel>
      </div>

      <div className="mt-6">
        <Panel title="Rates on file">
          <TableWrap>
            <thead>
              <tr>
                <Th>Country</Th>
                <Th>Rate</Th>
                <Th>Percent</Th>
                <Th>From</Th>
                <Th>To</Th>
              </tr>
            </thead>
            <tbody>
              {((rates as Record<string, unknown>[] | null) ?? []).map((r, i) => (
                <tr key={i}>
                  <Td>{String(r.country)}</Td>
                  <Td>{String(r.code)}</Td>
                  <Td>{Number(r.percent)}%</Td>
                  <Td>{String(r.valid_from)}</Td>
                  <Td muted>
                    {r.valid_to ? String(r.valid_to) : "current"}
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
          <p className="border-t border-white/10 px-5 py-3 text-xs leading-relaxed text-white/50">
            Rates carry the dates they applied, so an invoice raised last year
            keeps showing last year&apos;s rate. When a rate changes, close the
            old row off on the day before and add a new one, rather than
            editing the number in place.
          </p>
        </Panel>
      </div>
    </AdminShell>
  );
}
