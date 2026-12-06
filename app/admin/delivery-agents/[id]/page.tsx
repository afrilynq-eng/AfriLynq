import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { requireAdmin } from "@/lib/supabase-server";
import { serviceClient } from "@/lib/supabase";
import AdminShell, { Panel } from "@/components/admin/Shell";
import { COUNTRIES } from "@/lib/countries";
import { DOCUMENT_KINDS, limit, transitLabel, MODES } from "@/lib/delivery-agents";
import { decide } from "../actions";

export const dynamic = "force-dynamic";

/**
 * One registration, in full, for the person deciding on it.
 *
 * Everything the agent gave us is here including the parts the public view
 * withholds: policy number, tax id, contact phone. That is the point of a
 * review. The documents are opened with short lived signed URLs generated
 * when this page renders, because the bucket is private and five minutes is
 * long enough to read a certificate.
 */

const NOTICE: Record<string, { text: string; tone: string }> = {
  needreason: {
    text: "Turning somebody down or suspending them needs a reason. They see it, and it is the only thing they have to act on.",
    tone: "border-gold/30 bg-gold/10 text-gold",
  },
  error: {
    text: "That decision did not save. The reason is in the server log.",
    tone: "border-[#C2453F]/30 bg-[#C2453F]/10 text-[#E58B85]",
  },
};

interface Carrier {
  id: string;
  name: string;
  slug: string | null;
  legal_name: string | null;
  country_code: string | null;
  registration_number: string | null;
  tax_id: string | null;
  trading_since: number | null;
  freight_council_number: string | null;
  customs_licence_number: string | null;
  air_freight_number: string | null;
  trade_body: string | null;
  insurer: string | null;
  insurance_policy_number: string | null;
  liability_limit_minor: number | null;
  goods_in_transit_minor: number | null;
  insurance_currency: string | null;
  insurance_expires_on: string | null;
  trading_conditions: string | null;
  modes: string[] | null;
  chilled: boolean;
  will_not_carry: string | null;
  collection_notice_hours: number | null;
  transit_days_min: number | null;
  transit_days_max: number | null;
  ops_contact_name: string | null;
  ops_contact_phone: string | null;
  escalation_name: string | null;
  escalation_hours: string | null;
  contact_email: string | null;
  website: string | null;
  summary: string | null;
  origin_countries: string[] | null;
  destination_countries: string[] | null;
  verification: string;
  active: boolean;
  self_registered: boolean;
  submitted_at: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  commission_rate: number | null;
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="border-b border-white/8 py-2.5 last:border-0">
      <dt className="text-[0.68rem] tracking-wide text-white/40 uppercase">{label}</dt>
      <dd className="mt-1 text-sm text-white/85">{children}</dd>
    </div>
  );
}

const or = (value: string | number | null | undefined, fallback = "Not given") =>
  value === null || value === undefined || value === "" ? (
    <span className="text-white/35">{fallback}</span>
  ) : (
    String(value)
  );

export default async function AdminAgentPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ notice?: string }>;
}) {
  const admin = await requireAdmin();
  if (!admin) redirect("/admin/login");

  const { id } = await params;
  const { notice } = await searchParams;
  const svc = serviceClient();

  const { data } = await svc.from("carriers").select("*").eq("id", id).maybeSingle();
  const agent = data as Carrier | null;
  if (!agent) notFound();

  const [{ data: depotData }, { data: docData }, { data: userData }] = await Promise.all([
    svc
      .from("carrier_depots")
      .select("id, label, address, city, country_code, latitude, longitude, active")
      .eq("carrier_id", id),
    svc
      .from("carrier_documents")
      .select("id, kind, storage_path, file_name, expires_on, uploaded_at")
      .eq("carrier_id", id)
      .order("uploaded_at", { ascending: false }),
    svc
      .from("carrier_users")
      .select("user_id, role_title, active, profiles:user_id ( email, full_name )")
      .eq("carrier_id", id),
  ]);

  const depots = (depotData ?? []) as {
    id: string;
    label: string | null;
    address: string;
    city: string | null;
    country_code: string | null;
    latitude: number | null;
    longitude: number | null;
    active: boolean;
  }[];

  const documents = (docData ?? []) as {
    id: string;
    kind: string;
    storage_path: string;
    file_name: string | null;
    expires_on: string | null;
    uploaded_at: string;
  }[];

  // Signed for five minutes each, generated as the page renders. Long enough
  // to open them, short enough that a copied URL is useless by the time it
  // reaches anyone else.
  const links = await Promise.all(
    documents.map(async (d) => {
      const { data: signed } = await svc.storage
        .from("agent-documents")
        .createSignedUrl(d.storage_path, 300);
      return { id: d.id, url: signed?.signedUrl ?? null };
    })
  );
  const linkFor = new Map(links.map((l) => [l.id, l.url]));

  const countryName = new Map(COUNTRIES.map((c) => [c.code, c.name]));
  const kindLabel = new Map(DOCUMENT_KINDS.map((k) => [k.value, k.label]));
  const country = (code: string | null) =>
    code ? (countryName.get(code) ?? code) : null;

  const today = new Date().toISOString().slice(0, 10);
  const expired =
    agent.insurance_expires_on != null && agent.insurance_expires_on < today;
  const hasInsuranceDoc = documents.some((d) => d.kind === "insurance");
  const note = notice ? NOTICE[notice] : undefined;

  // What a reviewer should look at before deciding, worked out rather than
  // left to memory. Nothing here blocks a decision; it is a reading aid.
  const flags: string[] = [];
  if (!hasInsuranceDoc) flags.push("No insurance certificate uploaded");
  if (expired) flags.push("The insurance policy on file has already expired");
  if (!agent.legal_name) flags.push("No registered company name");
  if (!agent.registration_number) flags.push("No company registration number");
  if (depots.filter((d) => d.active).length === 0) flags.push("No active depot");
  if ((agent.modes ?? []).length === 0) flags.push("No modes stated");
  if (depots.some((d) => d.latitude == null || d.longitude == null))
    flags.push("A depot has no coordinates, so it cannot be sorted by distance");

  return (
    <AdminShell
      admin={admin}
      title={agent.name}
      subtitle={
        agent.self_registered
          ? "Registered itself through the public page"
          : "Added by hand in the agent registry"
      }
    >
      <Link
        href="/admin/delivery-agents"
        className="mb-5 inline-block text-[0.78rem] font-semibold text-white/50 hover:text-white"
      >
        All delivery agents
      </Link>

      {note && (
        <p className={`mb-5 rounded-lg border px-4 py-3 text-sm ${note.tone}`}>
          {note.text}
        </p>
      )}

      {flags.length > 0 && (
        <div className="mb-5 rounded-lg border border-gold/30 bg-gold/10 px-4 py-3">
          <p className="text-sm font-semibold text-gold">Worth looking at</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-gold/85">
            {flags.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Company">
          <dl>
            <Row label="Trading name">{agent.name}</Row>
            <Row label="Registered name">{or(agent.legal_name)}</Row>
            <Row label="Country">{or(country(agent.country_code))}</Row>
            <Row label="Registration number">{or(agent.registration_number)}</Row>
            <Row label="Tax id">{or(agent.tax_id)}</Row>
            <Row label="Trading since">{or(agent.trading_since)}</Row>
            <Row label="Website">
              {agent.website ? (
                <a
                  href={agent.website}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="text-gold hover:underline"
                >
                  {agent.website}
                </a>
              ) : (
                or(null)
              )}
            </Row>
          </dl>
        </Panel>

        <Panel title="Insurance">
          <dl>
            <Row label="Insurer">{or(agent.insurer)}</Row>
            <Row label="Policy number">{or(agent.insurance_policy_number)}</Row>
            <Row label="Liability limit">
              {limit(agent.liability_limit_minor, agent.insurance_currency)}
            </Row>
            <Row label="Goods in transit">
              {limit(agent.goods_in_transit_minor, agent.insurance_currency)}
            </Row>
            <Row label="Expires">
              {agent.insurance_expires_on ? (
                <span className={expired ? "text-[#E58B85]" : undefined}>
                  {agent.insurance_expires_on}
                  {expired ? " . already expired" : ""}
                </span>
              ) : (
                or(null)
              )}
            </Row>
            <Row label="Trading conditions">{or(agent.trading_conditions)}</Row>
          </dl>
        </Panel>

        <Panel title="Licences">
          <dl>
            <Row label="Freight forwarding council">
              {or(agent.freight_council_number)}
            </Row>
            <Row label="Customs agent licence">{or(agent.customs_licence_number)}</Row>
            <Row label="Air cargo accreditation">{or(agent.air_freight_number)}</Row>
            <Row label="Trade body">{or(agent.trade_body)}</Row>
          </dl>
        </Panel>

        <Panel title="Capability">
          <dl>
            <Row label="Modes">
              {(agent.modes ?? []).length > 0
                ? (agent.modes ?? [])
                    .map((m) => MODES.find((x) => x.value === m)?.label ?? m)
                    .join(", ")
                : or(null, "None stated")}
            </Row>
            <Row label="Chilled">{agent.chilled ? "Yes" : "No"}</Row>
            <Row label="Typical transit">
              {transitLabel(agent.transit_days_min, agent.transit_days_max)}
            </Row>
            <Row label="Notice needed">
              {agent.collection_notice_hours != null
                ? `${agent.collection_notice_hours} hours`
                : or(null)}
            </Row>
            <Row label="Will not carry">{or(agent.will_not_carry)}</Row>
            <Row label="Collects from">
              {or((agent.origin_countries ?? []).map((c) => c.trim()).join(", "))}
            </Row>
            <Row label="Delivers to">
              {or((agent.destination_countries ?? []).map((c) => c.trim()).join(", "))}
            </Row>
            <Row label="Our commission">
              {agent.commission_rate != null ? `${agent.commission_rate}%` : or(null)}
            </Row>
          </dl>
        </Panel>

        <Panel title="Who we call">
          <dl>
            <Row label="Operations">
              {or(agent.ops_contact_name)}
              {agent.ops_contact_phone ? ` . ${agent.ops_contact_phone}` : ""}
            </Row>
            <Row label="Escalation">
              {or(agent.escalation_name)}
              {agent.escalation_hours ? ` . ${agent.escalation_hours}` : ""}
            </Row>
            <Row label="Company email">{or(agent.contact_email)}</Row>
            <Row label="Portal logins">
              {(userData ?? []).length === 0 ? (
                or(null, "None")
              ) : (
                <ul className="space-y-1">
                  {(userData ?? []).map((u) => {
                    const row = u as unknown as {
                      user_id: string;
                      role_title: string | null;
                      active: boolean;
                      profiles:
                        | { email: string | null; full_name: string | null }
                        | { email: string | null; full_name: string | null }[]
                        | null;
                    };
                    const p = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
                    return (
                      <li key={row.user_id}>
                        {p?.email ?? row.user_id}
                        {row.role_title ? ` . ${row.role_title}` : ""}
                        {row.active ? "" : " . withdrawn"}
                      </li>
                    );
                  })}
                </ul>
              )}
            </Row>
          </dl>
        </Panel>

        <Panel title="Depots">
          {depots.length === 0 ? (
            <p className="text-sm text-white/40">None.</p>
          ) : (
            <ul className="space-y-3">
              {depots.map((d) => (
                <li key={d.id} className="border-b border-white/8 pb-3 last:border-0">
                  <p className="text-sm font-semibold text-white">
                    {d.label ?? d.city ?? "Depot"}
                    {d.active ? "" : " . inactive"}
                  </p>
                  <p className="mt-0.5 text-[0.78rem] text-white/60">
                    {[d.address, d.city, country(d.country_code)]
                      .filter(Boolean)
                      .join(", ")}
                  </p>
                  <p className="mt-0.5 text-[0.72rem] text-white/35">
                    {d.latitude != null && d.longitude != null
                      ? `${d.latitude}, ${d.longitude}`
                      : "No coordinates"}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Documents">
          {documents.length === 0 ? (
            <p className="text-sm text-white/40">
              Nothing uploaded. An agent cannot submit without an insurance
              certificate, so this is empty only on a draft.
            </p>
          ) : (
            <ul className="space-y-3">
              {documents.map((d) => {
                const url = linkFor.get(d.id);
                return (
                  <li key={d.id} className="border-b border-white/8 pb-3 last:border-0">
                    <p className="text-sm font-semibold text-white">
                      {kindLabel.get(d.kind) ?? d.kind}
                    </p>
                    <p className="mt-0.5 truncate text-[0.78rem] text-white/60">
                      {d.file_name ?? d.storage_path}
                      {d.expires_on ? ` . expires ${d.expires_on}` : ""}
                    </p>
                    {url ? (
                      <a
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-1 inline-block text-[0.78rem] font-semibold text-gold hover:underline"
                      >
                        Open, link good for five minutes
                      </a>
                    ) : (
                      <span className="mt-1 inline-block text-[0.78rem] text-[#E58B85]">
                        The file is missing from storage
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        {agent.summary && (
          <Panel title="Their public summary">
            <p className="text-sm leading-relaxed text-white/80">{agent.summary}</p>
          </Panel>
        )}
      </div>

      <div className="mt-5">
        <Panel title="Decide">
          <dl className="mb-4">
            <Row label="State">
              {agent.verification}
              {agent.active ? " . active" : " . inactive"}
            </Row>
            <Row label="Sent to us">{or(agent.submitted_at)}</Row>
            <Row label="Last reviewed">{or(agent.reviewed_at, "Never")}</Row>
            {agent.review_note && <Row label="Last note">{agent.review_note}</Row>}
          </dl>

          <form action={decide} className="space-y-4">
            <input type="hidden" name="carrier_id" value={agent.id} />

            <label className="block">
              <span className="text-[0.68rem] tracking-wide text-white/40 uppercase">
                Note to them
              </span>
              <textarea
                name="note"
                rows={3}
                placeholder="Required when turning somebody down or suspending them. They see this word for word."
                className="mt-2 w-full rounded-lg border border-white/10 bg-white/[0.04] px-4 py-3 text-sm text-white outline-none focus:border-gold"
              />
            </label>

            <div className="flex flex-wrap gap-3">
              <button
                type="submit"
                name="decision"
                value="verified"
                className="rounded-lg bg-[#2FA36B] px-4 py-2.5 text-[0.8rem] font-bold text-white hover:brightness-110"
              >
                Verify and list
              </button>
              <button
                type="submit"
                name="decision"
                value="rejected"
                className="rounded-lg border border-white/15 px-4 py-2.5 text-[0.8rem] font-bold text-white/80 hover:bg-white/5"
              >
                Send it back
              </button>
              <button
                type="submit"
                name="decision"
                value="suspended"
                className="rounded-lg border border-[#C2453F]/40 px-4 py-2.5 text-[0.8rem] font-bold text-[#E58B85] hover:bg-[#C2453F]/10"
              >
                Suspend
              </button>
            </div>

            <p className="text-[0.75rem] leading-relaxed text-white/40">
              Verifying is also what makes them assignable. Sending back or
              suspending takes them out of the directory and out of the picker
              at the same moment, including off any job they have not yet been
              priced on.
            </p>
          </form>
        </Panel>
      </div>
    </AdminShell>
  );
}
