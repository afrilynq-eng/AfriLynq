import Link from "next/link";

/**
 * The shell around the delivery agent portal's own sign in and sign up.
 *
 * It exists so the two look like one place. Before this, an agent signed
 * up on the public site among farmers and shoppers and signed in on a
 * separate branded page, which left the portal feeling like somewhere they
 * had been let into rather than somewhere that was theirs.
 */
export default function Gate({
  badge = "Delivery agent portal",
  title,
  intro,
  children,
  footer,
  wide = false,
}: {
  badge?: string;
  title: string;
  intro?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-sand px-5 py-16">
      <div className={`w-full ${wide ? "max-w-2xl" : "max-w-md"}`}>
        <div className="mb-8 text-center">
          <Link
            href="/delivery-agents"
            className="text-2xl font-extrabold tracking-tight text-forest"
          >
            Afri<span className="text-gold">Lynq</span>
          </Link>
          <div className="mt-3 inline-block rounded-md bg-gold px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#04281a]">
            {badge}
          </div>
        </div>

        <div className="rounded-xl border border-sand-deep bg-white p-7">
          <h1 className="text-xl font-extrabold tracking-tight">{title}</h1>
          {intro && (
            <p className="mt-2 mb-6 text-[13px] leading-relaxed text-stone">
              {intro}
            </p>
          )}
          {children}
        </div>

        {footer && (
          <div className="mt-6 text-center text-[12.5px] leading-relaxed text-stone">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
