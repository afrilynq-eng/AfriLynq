import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/supabase-server";
import { currentAgent } from "@/lib/delivery-agents";
import CompanyFields from "@/components/carrier/CompanyFields";
import { startRegistration } from "./actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Register as a delivery agent",
  description:
    "Carry goods for AfriLynq buyers. What we ask of a logistics partner, what we pay, and how to register.",
  alternates: { canonical: "/delivery-agents/join" },
};

/**
 * Where a logistics company starts.
 *
 * The page says what the deal is before it asks for anything, including the
 * commission, because a partner who finds out about that after filling in
 * seven sections is a partner who leaves. Being plain about it costs us the
 * registrations that were never going to work out, which is not a cost.
 */

const WE_ASK = [
  {
    t: "A current insurance certificate",
    d: "This is the one we do not waive. We hold the expiry date, and the day it passes you come off the directory and out of the picker until a new one arrives. No exceptions and no reminder chase.",
  },
  {
    t: "Your registration and licences",
    d: "Certificate of incorporation, and whichever of freight council, customs agency or air cargo accreditation applies to what you run. We check the numbers, we do not publish them.",
  },
  {
    t: "At least one depot address",
    d: "With coordinates if you can give them. The supplier brings the goods to you; there is no collection leg in an AfriLynq order, which is what keeps the cost predictable for the buyer.",
  },
  {
    t: "A price when we ask for one",
    d: "You get the weights, the dimensions and the route. You send a price. We either accept it or come back once. Nothing moves until it is agreed in writing on the platform.",
  },
  {
    t: "Movement updates as they happen",
    d: "Picked up, on its way, clearing customs, delivered. A delivery is held for us to confirm before the buyer sees it, because that event starts the clock that pays the supplier.",
  },
];

const WE_GIVE = [
  {
    t: "Work you did not have to find",
    d: "Orders are assigned by route and by which of your depots is nearest the supplier. You see them in your own portal with everything you need to price them.",
  },
  {
    t: "A public listing",
    d: "Your company on the delivery agent directory, with your cover, your modes, your transit times and a count of what you have actually delivered.",
  },
  {
    t: "One party to chase",
    d: "You invoice AfriLynq, not the buyer and not the supplier. Disputes come to us. You are never chasing a trader in another country for a freight bill.",
  },
  {
    t: "A commission of 10 percent",
    d: "Out of what you charge, not added on top of it. If you quote 400 pounds for a job, you invoice 400 and we retain 40. Quote your normal rate; do not pad it for us.",
  },
];

const ERRORS: Record<string, string> = {
  incomplete: "Fill in your trading name, your registered name and your country.",
  already:
    "This account is already linked to a delivery agent. Sign in with the account you used the first time, or use a different email address.",
  failed:
    "We could not start the registration. It has been logged at our end. Try again in a few minutes.",
};

export default async function JoinPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;

  const user = await currentUser();
  // Somebody who already has a registration belongs in it, not here.
  const agent = user ? await currentAgent() : null;
  if (agent) redirect("/carrier/registration");

  return (
    <>
      <section className="border-b border-sand-deep bg-sand">
        <div className="mx-auto max-w-4xl px-6 py-14">
          <Link
            href="/delivery-agents"
            className="text-sm font-semibold text-forest hover:underline"
          >
            All delivery agents
          </Link>
          <h1 className="mt-5 text-4xl sm:text-5xl">
            Carry for AfriLynq buyers
          </h1>
          <p className="mt-4 max-w-2xl text-lg leading-relaxed text-ink-soft">
            We move agricultural goods from African producers to buyers in the
            UK and Europe. We do not own trucks, aircraft or ships. You do.
            Here is exactly what we ask and exactly what you get, so you can
            decide before you fill anything in.
          </p>
        </div>
      </section>

      <section className="mx-auto max-w-4xl px-6 py-12">
        <div className="grid gap-10 sm:grid-cols-2">
          <div>
            <h2 className="text-2xl">What we ask of you</h2>
            <ul className="mt-5 space-y-5">
              {WE_ASK.map((item) => (
                <li key={item.t}>
                  <h3 className="text-base">{item.t}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">
                    {item.d}
                  </p>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h2 className="text-2xl">What you get</h2>
            <ul className="mt-5 space-y-5">
              {WE_GIVE.map((item) => (
                <li key={item.t}>
                  <h3 className="text-base">{item.t}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">
                    {item.d}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section className="border-t border-sand-deep bg-sand" id="start">
        <div className="mx-auto max-w-2xl px-6 py-14">
          <h2 className="text-2xl">Start your registration</h2>

          {error && ERRORS[error] && (
            <p className="mt-4 rounded-lg border-l-4 border-[#C2453F] bg-[#C2453F]/5 px-4 py-3 text-sm leading-relaxed text-ink">
              {ERRORS[error]}
            </p>
          )}

          {!user ? (
            <>
              <p className="mt-4 leading-relaxed text-ink-soft">
                You need an AfriLynq account first. It is free, and it is the
                same account you will use to sign in to the agent portal and
                price jobs.
              </p>
              {/*
                Agents have their own sign-up and sign-in now, so this page
                hands off to them rather than sending people through the
                trader form with an instruction about which tile to press.
              */}
              <div className="mt-6 flex flex-wrap gap-3">
                <Link href="/carrier/sign-up" className="btn-lift btn-primary">
                  Register as a delivery agent
                </Link>
                <Link href="/carrier/login" className="btn-lift btn-ghost">
                  I already have one
                </Link>
              </div>
              <p className="mt-4 text-sm text-stone">
                Once your email is confirmed we take you straight to your
                company details.
              </p>
            </>
          ) : (
            <>
              <p className="mt-4 leading-relaxed text-ink-soft">
                Six details to begin. Nothing becomes public and nobody here
                looks at it until you have added your insurance and sent it to
                us, which is the next screen.
              </p>

              <form action={startRegistration} className="mt-7 space-y-5">
                <CompanyFields />

                <button type="submit" className="btn-lift btn-primary">
                  Start registration
                </button>
              </form>
            </>
          )}
        </div>
      </section>
    </>
  );
}
