import Link from "next/link";
import Image from "next/image";
import mark from "@/public/brand/mark-reverse.png";
import SignOutButton from "@/app/admin/SignOutButton";
import { serviceClient } from "@/lib/supabase";

/**
 * Administration shell.
 *
 * A dark, fixed sidebar with the working area to its right, in the same
 * arrangement as the Ova-Sabi platform dashboard. The palette is AfriLynq's
 * own rather than borrowed, so an administrator never has to wonder which
 * system they are looking at.
 */

const NAV = [
  {
    // Real accounts and real companies, as opposed to the marketing capture
    // below. These were invisible in administration until now.
    heading: "Marketplace",
    items: [
      // Overview belongs at the top of the marketplace, not buried under
      // Registrations as "Dashboard". The page stopped being about the
      // registration form some time ago.
      { href: "/admin", label: "Overview", icon: "grid" },
      { href: "/admin/verification", label: "Verification", icon: "shield" },
      { href: "/admin/companies", label: "Companies", icon: "building" },
      { href: "/admin/products", label: "Listings", icon: "tag" },
      { href: "/admin/accounts", label: "Accounts", icon: "people" },
    ],
  },
  {
    // Stage 4. Three ledgers, three screens, in the order money moves
    // through them: in from a buyer, out to a supplier, back to a buyer.
    heading: "Money",
    items: [
      { href: "/admin/payments", label: "Payments", icon: "card" },
      { href: "/admin/payouts", label: "Payouts", icon: "send" },
      { href: "/admin/refunds", label: "Refunds", icon: "undo" },
      { href: "/admin/vat", label: "VAT", icon: "card" },
      { href: "/admin/disputes", label: "Disputes", icon: "flag" },
    ],
  },
  {
    // Logistics. Separate from Money because the questions are different:
    // money asks who is owed what, this asks where the goods are.
    heading: "Logistics",
    items: [
      { href: "/admin/shipments", label: "Shipments", icon: "truck" },
      // Two screens because they answer two questions. The approvals queue
      // asks "who is waiting on me"; the registry asks "who do we work with
      // and what are their lanes". Putting both behind one page meant the
      // queue was buried under agents nobody needed to look at.
      { href: "/admin/delivery-agents", label: "Agent approvals", icon: "shield" },
      { href: "/admin/cancellations", label: "Cancellations", icon: "undo" },
      { href: "/admin/carrier-changes", label: "Agent changes", icon: "route" },
      { href: "/admin/message-flags", label: "Reported messages", icon: "flag" },
      { href: "/admin/support", label: "Support questions", icon: "mail" },
      { href: "/admin/promotions", label: "Promotions", icon: "megaphone" },
      { href: "/admin/carriers", label: "Agent registry", icon: "route" },
    ],
  },
  {
    heading: "Registrations",
    items: [
      { href: "/admin/leads", label: "All leads", icon: "list" },
      { href: "/admin/buyers", label: "Buyers", icon: "cart" },
      { href: "/admin/suppliers", label: "Suppliers", icon: "leaf" },
      { href: "/admin/shoppers", label: "Shoppers", icon: "basket" },
      { href: "/admin/subscribers", label: "Subscribers", icon: "mail" },
    ],
  },
  {
    heading: "Site",
    items: [
      { href: "/", label: "View website", icon: "globe" },
      { href: "/categories", label: "Categories", icon: "tag" },
      { href: "/admin/audit", label: "Audit log", icon: "list" },
    ],
  },
];

function Icon({ name }: { name: string }) {
  const common = { fill: "none", stroke: "currentColor", strokeWidth: 1.6 };
  return (
    <svg viewBox="0 0 20 20" className="h-[18px] w-[18px] shrink-0" aria-hidden="true">
      {/* Paid placement. A megaphone rather than a tag or a star: a tag
          already means a category here, and a star reads as a rating,
          which is the one thing promotions must not look like. */}
      {name === "megaphone" && (
        <>
          <path
            d="M4 8.5v3a1.5 1.5 0 0 0 1.5 1.5H7l6 3.5V5L7 8.5H5.5A1.5 1.5 0 0 0 4 10z"
            {...common}
            strokeLinejoin="round"
          />
          <path d="M15.5 8.2a3 3 0 0 1 0 3.6" {...common} strokeLinecap="round" />
          <path d="M7 13v3.2" {...common} strokeLinecap="round" />
        </>
      )}
      {name === "grid" && (
        <>
          <rect x="2.5" y="2.5" width="6" height="6" rx="1.2" {...common} />
          <rect x="11.5" y="2.5" width="6" height="6" rx="1.2" {...common} />
          <rect x="2.5" y="11.5" width="6" height="6" rx="1.2" {...common} />
          <rect x="11.5" y="11.5" width="6" height="6" rx="1.2" {...common} />
        </>
      )}
      {name === "list" && (
        <>
          <path d="M6.5 5h11M6.5 10h11M6.5 15h11" {...common} strokeLinecap="round" />
          <circle cx="3" cy="5" r="1.1" fill="currentColor" />
          <circle cx="3" cy="10" r="1.1" fill="currentColor" />
          <circle cx="3" cy="15" r="1.1" fill="currentColor" />
        </>
      )}
      {name === "globe" && (
        <>
          <circle cx="10" cy="10" r="7.5" {...common} />
          <ellipse cx="10" cy="10" rx="3.2" ry="7.5" {...common} />
          <path d="M2.7 10h14.6" {...common} />
        </>
      )}
      {name === "basket" && (
        <>
          <path d="M3 7.5h14l-1.4 8.2a1.5 1.5 0 0 1-1.5 1.3H5.9a1.5 1.5 0 0 1-1.5-1.3z" {...common} strokeLinejoin="round" />
          <path d="M7 7.5 9.2 3M13 7.5 10.8 3" {...common} strokeLinecap="round" />
          <path d="M8 10.6v3.2M12 10.6v3.2" {...common} strokeLinecap="round" />
        </>
      )}
      {name === "cart" && (
        <>
          <path d="M2.5 3h2l2 9h8.5l2-6.5H6" {...common} strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="8" cy="15.6" r="1.3" fill="currentColor" />
          <circle cx="14.4" cy="15.6" r="1.3" fill="currentColor" />
        </>
      )}
      {name === "leaf" && (
        <>
          <path d="M16.5 3.5c0 7-4.4 10.4-9.4 10.4-2 0-3.6-.6-3.6-.6S3 6.9 9.6 5.1c3-.8 6.9-1.6 6.9-1.6Z" {...common} strokeLinejoin="round" />
          <path d="M14 6.2C9.8 8 7 11.4 5.4 16.5" {...common} strokeLinecap="round" />
        </>
      )}
      {name === "mail" && (
        <>
          <rect x="2.5" y="4.5" width="15" height="11" rx="1.6" {...common} />
          <path d="M3 5.6 10 11l7-5.4" {...common} strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
      {name === "shield" && (
        <>
          <path d="M10 2.4 16.2 4.8v5c0 4-2.6 6.6-6.2 7.8-3.6-1.2-6.2-3.8-6.2-7.8v-5z" {...common} strokeLinejoin="round" />
          <path d="M7.3 9.9 9.3 12l3.6-4" {...common} strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
      {name === "building" && (
        <>
          <rect x="3" y="3" width="8.5" height="14" rx="1.2" {...common} />
          <path d="M11.5 8h5a1 1 0 0 1 1 1v8h-6" {...common} strokeLinejoin="round" />
          <path d="M5.6 6.2h3.3M5.6 9.3h3.3M5.6 12.4h3.3" {...common} strokeLinecap="round" />
        </>
      )}
      {name === "people" && (
        <>
          <circle cx="7.6" cy="7" r="2.8" {...common} />
          <path d="M2.6 16.6c0-2.6 2.2-4.4 5-4.4s5 1.8 5 4.4" {...common} strokeLinecap="round" />
          <path d="M13.2 4.6a2.8 2.8 0 0 1 0 5.2M14.4 12.6c1.8.5 3 1.9 3 4" {...common} strokeLinecap="round" />
        </>
      )}
      {name === "truck" && (
        <>
          <path d="M2.4 13.6V5.4a.8.8 0 0 1 .8-.8h7.6v9H2.4Z" {...common} strokeLinejoin="round" />
          <path d="M10.8 7.8h3.3l2.5 2.6v3.2h-5.8z" {...common} strokeLinejoin="round" />
          <circle cx="6" cy="15" r="1.6" {...common} />
          <circle cx="14" cy="15" r="1.6" {...common} />
        </>
      )}
      {name === "route" && (
        <>
          <circle cx="5" cy="5" r="2.1" {...common} />
          <circle cx="15" cy="15" r="2.1" {...common} />
          <path d="M7.1 5h4.3a2.6 2.6 0 0 1 0 5.2H8.6a2.6 2.6 0 0 0 0 5.2h4.3" {...common} strokeLinecap="round" />
        </>
      )}
      {name === "flag" && (
        <>
          <path d="M4.5 17.5V3.2" {...common} strokeLinecap="round" />
          <path d="M4.5 4.2h10.2l-2.1 3.4 2.1 3.4H4.5z" {...common} strokeLinejoin="round" />
        </>
      )}
      {name === "card" && (
        <>
          <rect x="2" y="4.5" width="16" height="11" rx="1.8" {...common} />
          <path d="M2 8.4h16" {...common} />
          <path d="M5 12.3h3.4" {...common} strokeLinecap="round" />
        </>
      )}
      {name === "send" && (
        <>
          <path d="M17.5 2.5 9 11" {...common} strokeLinecap="round" strokeLinejoin="round" />
          <path d="M17.5 2.5 12 17.5 9 11 2.5 8z" {...common} strokeLinejoin="round" />
        </>
      )}
      {name === "undo" && (
        <>
          <path d="M3 9.5h8.8a4.2 4.2 0 1 1 0 8.4H6.5" {...common} strokeLinecap="round" />
          <path d="M6.2 5.6 2.6 9.5l3.6 3.9" {...common} strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
      {name === "tag" && (
        <>
          <path d="M3 3h6.5l7.5 7.5-6.5 6.5L3 9.5V3Z" {...common} strokeLinejoin="round" />
          <circle cx="6.6" cy="6.6" r="1.2" fill="currentColor" />
        </>
      )}
    </svg>
  );
}

export default async function AdminShell({
  admin,
  title,
  subtitle,
  children,
}: {
  admin: { email: string; full_name: string | null };
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  // The two queues an administrator is actually on the hook for. A badge
  // means "this is waiting on you", so nothing else gets one.
  const svc = serviceClient();
  const [{ count: waiting }, verifiedRes, activeRes, payoutsRes, { count: refundsOpen }, { count: disputesOpen }, { count: shipmentProblems }, { count: agentsWaiting }, { count: cancelsWaiting }, { count: flagsWaiting }, { count: changesWaiting }, { count: supportWaiting }] =
    await Promise.all([
      svc
        .from("companies")
        .select("id", { count: "exact", head: true })
        .eq("verification_status", "pending"),
      svc.from("companies").select("id").eq("verification_status", "verified"),
      svc.from("products").select("company_id").eq("status", "active"),
      // Only the payouts a person has to do something about: cleared and
      // not yet sent, or owed against a delivery the buyer has confirmed.
      // Everything else is waiting on goods moving, not on anybody here.
      svc.from("payouts").select("id, status, order_id").in("status", ["pending", "approved"]),
      svc.from("refunds").select("id", { count: "exact", head: true }).eq("status", "pending"),
      svc.from("disputes").select("id", { count: "exact", head: true }).eq("status", "open"),
      // Shipments that have hit a problem, which is the only logistics
      // state that genuinely needs somebody now.
      svc.from("shipments").select("id", { count: "exact", head: true }).eq("status", "exception"),
      // Delivery agents that have sent their registration and are waiting on
      // somebody here to look at it.
      svc
        .from("carriers")
        .select("id", { count: "exact", head: true })
        .eq("verification", "submitted"),
      // Cancellation requests nobody has settled.
      svc
        .from("order_cancellations")
        .select("id", { count: "exact", head: true })
        .eq("status", "open"),
      // Reported messages nobody has looked at.
      svc
        .from("message_flags")
        .select("id", { count: "exact", head: true })
        .eq("status", "open"),
      // Changes an approved agent has made that nobody has looked at. An
      // approval is granted on facts that the agent can change afterwards,
      // so this is how one stops going stale unnoticed.
      svc
        .from("carrier_changes")
        .select("id", { count: "exact", head: true })
        .is("seen_at", null),
      // Questions the support agent could not answer. Each one is an
      // answer that needs writing.
      svc
        .from("support_questions")
        .select("id", { count: "exact", head: true })
        .is("handled_at", null),
    ]);

  // A listing goes public only once its company is verified, so an active
  // listing on an unverified company is sitting in the queue.
  const verifiedIds = new Set(
    ((verifiedRes.data ?? []) as { id: string }[]).map((c) => c.id)
  );
  const held = ((activeRes.data ?? []) as { company_id: string }[]).filter(
    (p) => !verifiedIds.has(p.company_id)
  ).length;

  /**
   * A payout is only actionable once the buyer has confirmed delivery,
   * which is the rule the whole payout screen exists to enforce. So the
   * badge counts approved payouts plus pending ones whose order has
   * reached delivered, and ignores the rest.
   */
  const openPayouts = (payoutsRes.data ?? []) as {
    id: string;
    status: string;
    order_id: string;
  }[];
  const pendingOrderIds = openPayouts
    .filter((p) => p.status === "pending")
    .map((p) => p.order_id);

  let readyPayouts = openPayouts.filter((p) => p.status === "approved").length;
  if (pendingOrderIds.length > 0) {
    // Confirmed by the BUYER, not merely marked delivered by the supplier.
    // The two are different facts and only the first releases money.
    const { data: delivered } = await svc
      .from("orders")
      .select("id")
      .in("id", pendingOrderIds)
      .not("buyer_confirmed_at", "is", null);
    readyPayouts += ((delivered ?? []) as { id: string }[]).length;
  }

  const badges: Record<string, number> = {
    "/admin/verification": waiting ?? 0,
    "/admin/products": held,
    "/admin/payouts": readyPayouts,
    "/admin/refunds": refundsOpen ?? 0,
    "/admin/disputes": disputesOpen ?? 0,
    "/admin/shipments": shipmentProblems ?? 0,
    "/admin/delivery-agents": agentsWaiting ?? 0,
    "/admin/cancellations": cancelsWaiting ?? 0,
    "/admin/message-flags": flagsWaiting ?? 0,
    "/admin/carrier-changes": changesWaiting ?? 0,
    "/admin/support": supportWaiting ?? 0,
  };

  const today = new Date().toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  return (
    <div className="admin min-h-screen lg:flex">
      {/* Sidebar */}
      <aside className="shrink-0 border-b border-white/8 bg-[#042115] lg:min-h-screen lg:w-64 lg:border-b-0 lg:border-r">
        <div className="flex items-center gap-3 px-6 py-6">
          <Image src={mark} alt="" width={242} height={146} className="h-8 w-auto" />
          <div>
            <p className="font-semibold leading-tight text-white">AfriLynq</p>
            <p className="text-[0.7rem] leading-tight text-white/45">
              Administration
            </p>
          </div>
        </div>

        <div className="px-6 pb-5">
          <span className="inline-block rounded bg-gold/15 px-2.5 py-1 text-[0.68rem] font-semibold tracking-wide text-gold uppercase">
            Administrator
          </span>
        </div>

        <nav className="px-3 pb-6" aria-label="Administration">
          {NAV.map((group) => (
            <div key={group.heading} className="mb-5">
              <p className="px-3 pb-2 text-[0.68rem] font-semibold tracking-widest text-white/35 uppercase">
                {group.heading}
              </p>
              <ul className="space-y-0.5">
                {group.items.map((item) => (
                  <li key={item.href + item.label}>
                    <Link
                      href={item.href}
                      className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-[0.92rem] text-white/70 transition-colors hover:bg-white/6 hover:text-white"
                    >
                      <Icon name={item.icon} />
                      {item.label}
                      {badges[item.href] ? (
                        <span className="ml-auto rounded-full bg-gold px-2 py-0.5 text-xs font-semibold text-[#042115]">
                          {badges[item.href]}
                        </span>
                      ) : null}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        <div className="border-t border-white/8 px-6 py-5 lg:mt-auto">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gold font-semibold text-[#042115]">
              {(admin.full_name ?? admin.email).charAt(0).toUpperCase()}
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm text-white">
                {admin.full_name ?? "Administrator"}
              </p>
              <p className="truncate text-xs text-white/45">{admin.email}</p>
            </div>
          </div>
          <div className="mt-3">
            <SignOutButton />
          </div>
        </div>
      </aside>

      {/* Working area */}
      <main className="min-w-0 flex-1 bg-[#071B12]">
        <div className="mx-auto max-w-6xl px-6 py-8 lg:px-10">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="text-3xl !text-white">{title}</h1>
              <p className="mt-1 text-white/50">{subtitle}</p>
            </div>
            <p className="tabular text-sm text-white/40">{today}</p>
          </div>

          <div className="mt-8">{children}</div>
        </div>
      </main>
    </div>
  );
}

/** Stat card with a coloured rule across the top, as on the reference. */
export function StatCard({
  value,
  label,
  caption,
  accent = "gold",
}: {
  value: string | number;
  label: string;
  caption?: string;
  accent?: "gold" | "green" | "blue" | "red" | "slate";
}) {
  const colours: Record<string, string> = {
    gold: "#D08D1D",
    green: "#2FA36B",
    blue: "#3B82F6",
    red: "#C2453F",
    slate: "#6B7A72",
  };

  return (
    <div className="overflow-hidden rounded-xl bg-white/[0.04] ring-1 ring-white/8">
      <div className="h-[3px]" style={{ background: colours[accent] }} />
      <div className="px-5 py-5">
        <p className="text-[0.7rem] font-semibold tracking-widest text-white/45 uppercase">
          {label}
        </p>
        <p className="tabular mt-2 text-3xl font-semibold text-white">{value}</p>
        {caption && <p className="mt-1 text-sm text-white/40">{caption}</p>}
      </div>
    </div>
  );
}

export function Panel({
  title,
  action,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl bg-white/[0.04] p-5 ring-1 ring-white/8">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/8 pb-3">
        <h2 className="text-[0.72rem] font-semibold tracking-widest !text-white/60 uppercase">
          {title}
        </h2>
        {action}
      </div>
      <div className="pt-4">{children}</div>
    </section>
  );
}
