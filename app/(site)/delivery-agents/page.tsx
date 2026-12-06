import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import {
  listAgents,
  depotsFor,
  recordsFor,
  logoUrl,
  limit,
  transitLabel,
  MODES,
  type PublicAgent,
  type AgentRecord,
} from "@/lib/delivery-agents";
import { COUNTRIES } from "@/lib/countries";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Delivery agents",
  description:
    "Logistics companies that carry goods bought on AfriLynq. Each one has given us its registration, its licences and a current insurance certificate, and we have checked them.",
  alternates: { canonical: "/delivery-agents" },
};

/**
 * The public delivery agent directory.
 *
 * It exists for two reasons that pull in the same direction. A buyer wants to
 * know who is actually going to be holding their goods, and a logistics
 * company wants a reason to go through a registration that asks for its
 * insurance certificate. Being listed in public is that reason.
 *
 * What is shown is chosen by the view, not by this page. If something ought
 * not to be public it is absent from delivery_agents_public, so there is no
 * way for a change here to leak it.
 */

function Credential({ children }: { children: React.ReactNode }) {
  return (
    <span className="rounded-full border border-sand-deep bg-sand px-2.5 py-1 text-[0.7rem] font-semibold text-ink-soft">
      {children}
    </span>
  );
}

function credentials(a: PublicAgent): string[] {
  const out: string[] = [];
  if (a.has_freight_council) out.push("Freight council");
  if (a.has_customs_licence) out.push("Customs licence");
  if (a.has_air_freight) out.push("Air cargo agent");
  if (a.trade_body) out.push(a.trade_body);
  if (a.chilled) out.push("Chilled");
  return out;
}

export default async function DeliveryAgentsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; country?: string; mode?: string }>;
}) {
  const { q, country, mode } = await searchParams;

  // A database problem must not white-screen a public page, and it must not
  // be reported as "no agents" either, which would be a lie that costs us a
  // registration.
  let agents: PublicAgent[] = [];
  let unavailable = false;
  try {
    agents = await listAgents({ q, country, mode });
  } catch (err) {
    unavailable = true;
    console.error("[delivery-agents] could not load the directory:", err);
  }

  const ids = agents.map((a) => a.id);
  const [depots, records] = await Promise.all([
    depotsFor(ids).catch(() => []),
    recordsFor(ids).catch(() => ({}) as Record<string, AgentRecord>),
  ]);

  const depotCount = new Map<string, number>();
  for (const d of depots) {
    depotCount.set(d.carrier_id, (depotCount.get(d.carrier_id) ?? 0) + 1);
  }

  const countryName = new Map(COUNTRIES.map((c) => [c.code, c.name]));
  const available = [
    ...new Set(agents.map((a) => a.country_code).filter(Boolean)),
  ] as string[];

  const filtered = Boolean(q || country || mode);

  return (
    <>
      <section className="border-b border-sand-deep bg-sand">
        <div className="mx-auto max-w-6xl px-6 py-14">
          <h1 className="text-4xl sm:text-5xl">Delivery agents</h1>
          <p className="mt-4 max-w-2xl text-lg leading-relaxed text-ink-soft">
            The logistics companies that move goods bought here. Every one has
            given us its registration, its licences and a current insurance
            certificate, and we have checked them. An agent whose cover lapses
            comes off this page the same day, without anyone having to notice.
          </p>

          <form className="mt-8 flex flex-wrap gap-3" action="/delivery-agents">
            <label htmlFor="q" className="sr-only">
              Search delivery agents
            </label>
            <input
              id="q"
              name="q"
              type="search"
              defaultValue={q ?? ""}
              placeholder="Company name or what they carry"
              className="min-w-[14rem] flex-1 rounded-lg border border-sand-deep bg-paper px-4 py-3 text-ink outline-none transition-shadow focus:border-gold focus:ring-2 focus:ring-gold/30"
            />

            <select
              name="mode"
              defaultValue={mode ?? ""}
              aria-label="Mode"
              className="rounded-lg border border-sand-deep bg-paper px-4 py-3 text-ink outline-none focus:border-gold"
            >
              <option value="">Any mode</option>
              {MODES.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>

            {available.length > 1 && (
              <select
                name="country"
                defaultValue={country ?? ""}
                aria-label="Based in"
                className="rounded-lg border border-sand-deep bg-paper px-4 py-3 text-ink outline-none focus:border-gold"
              >
                <option value="">Anywhere</option>
                {available.map((code) => (
                  <option key={code} value={code}>
                    {countryName.get(code) ?? code}
                  </option>
                ))}
              </select>
            )}

            <button type="submit" className="btn-lift btn-primary">
              Search
            </button>

            {filtered && (
              <Link href="/delivery-agents" className="btn-lift btn-ghost">
                Clear
              </Link>
            )}
          </form>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 py-12">
        {unavailable ? (
          <div className="rounded-xl border border-sand-deep bg-paper p-10 text-center">
            <h2 className="text-2xl">
              We cannot reach the delivery agent directory right now
            </h2>
            <p className="mx-auto mt-4 max-w-xl leading-relaxed text-ink-soft">
              This is a problem at our end, not yours, and it is being logged.
              Try again in a few minutes.
            </p>
            <div className="mt-8">
              <Link href="/delivery-agents" className="btn-lift btn-primary">
                Try again
              </Link>
            </div>
          </div>
        ) : agents.length === 0 ? (
          <div className="rounded-xl border border-sand-deep bg-paper p-10 text-center">
            <h2 className="text-2xl">
              {filtered ? "Nothing matches that" : "No delivery agents listed yet"}
            </h2>
            <p className="mx-auto mt-4 max-w-xl leading-relaxed text-ink-soft">
              {filtered
                ? "Try a broader search, or clear the filters."
                : "Logistics companies are being checked now. Each one appears here once its documents have been seen."}
            </p>
            <div className="mt-8">
              <Link
                href={filtered ? "/delivery-agents" : "/delivery-agents/join"}
                className="btn-lift btn-primary"
              >
                {filtered ? "See everyone" : "Register your company"}
              </Link>
            </div>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <p className="text-sm text-ink-soft">
                {agents.length} verified agent{agents.length === 1 ? "" : "s"}
              </p>
              <Link
                href="/delivery-agents/join"
                className="text-sm font-semibold text-forest hover:underline"
              >
                Are you a logistics company?
              </Link>
            </div>

            <div className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {agents.map((a) => {
                const record = records[a.id];
                const logo = logoUrl(a.logo_path);
                const creds = credentials(a);

                return (
                  <article
                    key={a.id}
                    className="flex flex-col rounded-xl border border-sand-deep bg-paper p-6 shadow-sm transition-shadow hover:shadow-md"
                  >
                    <div className="flex items-start gap-3">
                      {logo ? (
                        <Image
                          src={logo}
                          alt=""
                          width={48}
                          height={48}
                          unoptimized
                          className="h-12 w-12 shrink-0 rounded-lg object-contain"
                        />
                      ) : (
                        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-forest text-lg font-semibold text-paper">
                          {a.name.charAt(0).toUpperCase()}
                        </span>
                      )}
                      <div className="min-w-0">
                        <h3 className="leading-snug">
                          {a.slug ? (
                            <Link
                              href={`/delivery-agents/${a.slug}`}
                              className="text-ink transition-colors hover:text-forest"
                            >
                              {a.name}
                            </Link>
                          ) : (
                            a.name
                          )}
                        </h3>
                        <p className="mt-0.5 text-sm text-stone">
                          {[
                            a.country_code
                              ? (countryName.get(a.country_code) ?? a.country_code)
                              : null,
                            (a.modes ?? [])
                              .map(
                                (m) => MODES.find((x) => x.value === m)?.label ?? m
                              )
                              .join(", ") || null,
                          ]
                            .filter(Boolean)
                            .join(" . ")}
                        </p>
                      </div>
                    </div>

                    {a.summary && (
                      <p className="mt-4 line-clamp-3 text-sm leading-relaxed text-ink-soft">
                        {a.summary}
                      </p>
                    )}

                    <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                      <div>
                        <dt className="text-xs text-stone">Typical transit</dt>
                        <dd className="text-ink">
                          {transitLabel(a.transit_days_min, a.transit_days_max)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-stone">Liability cover</dt>
                        <dd className="text-ink">
                          {limit(a.liability_limit_minor, a.insurance_currency)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-stone">Depots</dt>
                        <dd className="text-ink">{depotCount.get(a.id) ?? 0}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-stone">Delivered</dt>
                        <dd className="text-ink">
                          {record ? record.jobs_delivered : 0}
                        </dd>
                      </div>
                    </dl>

                    {creds.length > 0 && (
                      <div className="mt-4 flex flex-wrap gap-1.5">
                        {creds.map((c) => (
                          <Credential key={c}>{c}</Credential>
                        ))}
                      </div>
                    )}

                    <div className="mt-auto flex items-center justify-between border-t border-sand pt-3.5 text-sm">
                      {a.slug ? (
                        <Link
                          href={`/delivery-agents/${a.slug}`}
                          className="font-semibold text-forest hover:underline"
                        >
                          What they carry
                        </Link>
                      ) : (
                        <span />
                      )}
                      <span className="rounded-full bg-forest/10 px-2.5 py-1 text-[0.68rem] font-semibold tracking-wide text-forest uppercase">
                        Verified
                      </span>
                    </div>
                  </article>
                );
              })}
            </div>
          </>
        )}
      </section>

      <section className="border-t border-sand-deep bg-sand">
        <div className="mx-auto max-w-6xl px-6 py-12">
          <h2 className="text-2xl">What the badge means</h2>
          <div className="mt-6 grid gap-6 sm:grid-cols-3">
            {[
              {
                t: "We have seen the papers",
                d: "Registration, licences and a current insurance certificate, checked by a person here before the company appears on this page.",
              },
              {
                t: "The cover has to stay current",
                d: "Every policy has an expiry date on file. The day it passes, the agent drops off this page and out of the picker until a new certificate arrives.",
              },
              {
                t: "The record is counted, not rated",
                d: "Jobs delivered and jobs running, taken from what actually happened on this platform. No stars, because stars on a young marketplace say nothing.",
              },
            ].map((item) => (
              <div key={item.t}>
                <h3 className="text-base">{item.t}</h3>
                <p className="mt-2 text-sm leading-relaxed text-ink-soft">{item.d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
