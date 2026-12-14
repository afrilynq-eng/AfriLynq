import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import {
  agentBySlug,
  depotsFor,
  recordsFor,
  logoUrl,
  limit,
  transitLabel,
  MODES,
  type AgentRecord,
} from "@/lib/delivery-agents";
import { COUNTRIES } from "@/lib/countries";
import AskAgent from "@/components/agents/AskAgent";
import { currentUser } from "@/lib/supabase-server";
import { currentAgent } from "@/lib/delivery-agents";

export const dynamic = "force-dynamic";

/**
 * One delivery agent, in public.
 *
 * Everything here comes from delivery_agents_public, which is narrower than
 * the carriers table on purpose. The liability limit is shown because it is
 * the single most useful number on the page: it is what a buyer can actually
 * recover if a pallet is lost. The policy number behind it is not shown,
 * because publishing somebody's policy number helps nobody and makes a
 * fraudulent claim easier.
 */

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const agent = await agentBySlug(slug).catch(() => null);
  if (!agent) return { title: "Delivery agent" };

  return {
    title: `${agent.name} . Delivery agent`,
    description:
      agent.summary ??
      `${agent.name} carries goods bought on AfriLynq. Registration, licences and insurance checked.`,
    alternates: { canonical: `/delivery-agents/${slug}` },
  };
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="border-b border-sand py-3 last:border-0">
      <dt className="text-xs text-stone">{label}</dt>
      <dd className="mt-1 text-ink">{children}</dd>
    </div>
  );
}

export default async function AgentProfilePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  const agent = await agentBySlug(slug).catch(() => null);
  // An agent whose insurance lapsed this morning is gone from the view, so
  // this is also the page a stale link lands on. 404 is the honest answer:
  // they are not currently somebody we would put work through.
  if (!agent) notFound();

  const [depots, records, viewer] = await Promise.all([
    depotsFor([agent.id]).catch(() => []),
    recordsFor([agent.id]).catch(() => ({}) as Record<string, AgentRecord>),
    // Who is reading. Two separate questions: whether they are signed in at
    // all, and whether they are this agent. currentAgent() answers only the
    // second, and returns null for every signed-in buyer too.
    Promise.all([
      currentUser().catch(() => null),
      currentAgent().catch(() => null),
    ]).then(([user, asAgent]) => ({
      signedIn: Boolean(user),
      carrierId: asAgent?.carrierId ?? null,
    })),
  ]);
  const record = records[agent.id];

  const countryName = new Map(COUNTRIES.map((c) => [c.code, c.name]));
  const logo = logoUrl(agent.logo_path);

  const modeLabels = (agent.modes ?? []).map(
    (m) => MODES.find((x) => x.value === m)?.label ?? m
  );

  const onTime =
    record && record.jobs_delivered > 0
      ? Math.round((record.delivered_on_time / record.jobs_delivered) * 100)
      : null;

  const lanes = (from: string[] | null, to: string[] | null) => {
    const names = (list: string[] | null) =>
      (list ?? []).map((c) => countryName.get(c.trim()) ?? c.trim());
    const a = names(from);
    const b = names(to);
    if (a.length === 0 && b.length === 0) return null;
    return { from: a, to: b };
  };
  const lane = lanes(agent.origin_countries, agent.destination_countries);

  return (
    <>
      <section className="border-b border-sand-deep bg-sand">
        <div className="mx-auto max-w-5xl px-6 py-12">
          <Link
            href="/delivery-agents"
            className="text-sm font-semibold text-forest hover:underline"
          >
            All delivery agents
          </Link>

          <div className="mt-6 flex flex-wrap items-start gap-5">
            {logo ? (
              <Image
                src={logo}
                alt=""
                width={72}
                height={72}
                unoptimized
                className="h-18 w-18 shrink-0 rounded-xl bg-paper object-contain p-2"
              />
            ) : (
              <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-forest text-2xl font-semibold text-paper">
                {agent.name.charAt(0).toUpperCase()}
              </span>
            )}

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="text-3xl sm:text-4xl">{agent.name}</h1>
                <span className="rounded-full bg-forest/10 px-3 py-1 text-[0.68rem] font-semibold tracking-wide text-forest uppercase">
                  Verified
                </span>
              </div>
              <p className="mt-2 text-ink-soft">
                {[
                  agent.country_code
                    ? (countryName.get(agent.country_code) ?? agent.country_code)
                    : null,
                  modeLabels.join(", ") || null,
                  agent.trading_since ? `Trading since ${agent.trading_since}` : null,
                ]
                  .filter(Boolean)
                  .join(" . ")}
              </p>
              {agent.summary && (
                <p className="mt-4 max-w-2xl leading-relaxed text-ink-soft">
                  {agent.summary}
                </p>
              )}
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-6 py-12">
        <div className="grid gap-10 lg:grid-cols-[1.4fr_1fr]">
          <div>
            <h2 className="text-2xl">What they carry</h2>
            <dl className="mt-4">
              <Row label="Modes">
                {modeLabels.length > 0 ? modeLabels.join(", ") : "Not stated"}
              </Row>
              <Row label="Typical transit">
                {transitLabel(agent.transit_days_min, agent.transit_days_max)}
              </Row>
              <Row label="Temperature controlled">
                {agent.chilled
                  ? "Yes, chilled loads accepted"
                  : "No, ambient only"}
              </Row>
              <Row label="Notice needed before a load is ready">
                {agent.collection_notice_hours != null
                  ? `${agent.collection_notice_hours} hours`
                  : "Not stated"}
              </Row>
              {agent.will_not_carry && (
                <Row label="Will not carry">{agent.will_not_carry}</Row>
              )}
              {lane && (
                <Row label="Where they run">
                  {lane.from.length > 0 && (
                    <span className="block">From: {lane.from.join(", ")}</span>
                  )}
                  {lane.to.length > 0 && (
                    <span className="block">To: {lane.to.join(", ")}</span>
                  )}
                </Row>
              )}
            </dl>

            {depots.length > 0 && (
              <>
                <h2 className="mt-10 text-2xl">Where to deliver</h2>
                <p className="mt-2 text-sm leading-relaxed text-ink-soft">
                  A supplier brings the goods to one of these. There is no
                  collection leg in an AfriLynq order, which is what keeps the
                  freight cost predictable.
                </p>
                <ul className="mt-4 grid gap-3 sm:grid-cols-2">
                  {depots.map((d) => (
                    <li
                      key={d.id}
                      className="rounded-lg border border-sand-deep bg-paper px-4 py-3"
                    >
                      <p className="font-medium text-ink">
                        {d.label ?? d.city ?? "Depot"}
                      </p>
                      <p className="mt-0.5 text-sm text-stone">
                        {[
                          d.city,
                          d.country_code
                            ? (countryName.get(d.country_code) ?? d.country_code)
                            : null,
                        ]
                          .filter(Boolean)
                          .join(", ")}
                      </p>
                    </li>
                  ))}
                </ul>
              </>
            )}

            {agent.trading_conditions && (
              <>
                <h2 className="mt-10 text-2xl">Their trading conditions</h2>
                <p className="mt-3 leading-relaxed text-ink-soft">
                  {agent.trading_conditions}
                </p>
              </>
            )}
          </div>

          <aside className="space-y-6">
            <div className="rounded-xl border border-sand-deep bg-paper p-6">
              <h2 className="text-lg">Cover</h2>
              <dl className="mt-3">
                <Row label="Insurer">{agent.insurer ?? "Not stated"}</Row>
                <Row label="Liability limit">
                  {limit(agent.liability_limit_minor, agent.insurance_currency)}
                </Row>
                <Row label="Goods in transit">
                  {limit(agent.goods_in_transit_minor, agent.insurance_currency)}
                </Row>
              </dl>
              <p className="mt-4 text-xs leading-relaxed text-stone">
                The limit is what their policy pays, not what AfriLynq pays.
                Most carrier liability is capped by weight under the relevant
                convention, so a light, valuable load can be worth more than
                the cover. Tell us before booking if that applies to yours.
              </p>
            </div>

            <div className="rounded-xl border border-sand-deep bg-paper p-6">
              <h2 className="text-lg">Record on AfriLynq</h2>
              <dl className="mt-3">
                <Row label="Delivered">{record?.jobs_delivered ?? 0}</Row>
                <Row label="Running now">{record?.jobs_live ?? 0}</Row>
                <Row label="Arrived by the date given">
                  {onTime === null ? "Not enough jobs yet" : `${onTime}%`}
                </Row>
              </dl>
              <p className="mt-4 text-xs leading-relaxed text-stone">
                Counted from jobs on this platform. We do not show stars,
                because a handful of ratings can be arranged and a count
                cannot.
              </p>
            </div>

            {(agent.has_freight_council ||
              agent.has_customs_licence ||
              agent.has_air_freight ||
              agent.trade_body) && (
              <div className="rounded-xl border border-sand-deep bg-paper p-6">
                <h2 className="text-lg">Registered with</h2>
                <ul className="mt-3 space-y-2 text-sm text-ink-soft">
                  {agent.has_freight_council && <li>A freight forwarding council</li>}
                  {agent.has_customs_licence && <li>Customs, as a licensed agent</li>}
                  {agent.has_air_freight && <li>An air cargo accreditation</li>}
                  {agent.trade_body && <li>{agent.trade_body}</li>}
                </ul>
                <p className="mt-4 text-xs leading-relaxed text-stone">
                  We hold the reference numbers and checked them. They are not
                  published here.
                </p>
              </div>
            )}

            {/*
              This used to be a paragraph telling people to mention the agent
              on an enquiry instead, which was a workaround for messaging not
              existing. It exists now.

              taking is always true here: agentBySlug reads
              delivery_agents_public, which only holds agents that are
              approved and insured, so an agent who is not open for business
              404s rather than reaching this page.
            */}
            <AskAgent
              carrierId={agent.id}
              slug={slug}
              name={agent.name ?? "this agent"}
              signedIn={viewer.signedIn}
              isSelf={viewer.carrierId === agent.id}
              taking
            />
          </aside>
        </div>
      </section>
    </>
  );
}
