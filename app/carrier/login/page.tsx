import Link from "next/link";
import { redirect } from "next/navigation";
import { currentCarrier } from "@/lib/carrier";
import { currentAgent } from "@/lib/delivery-agents";
import { currentUser } from "@/lib/supabase-server";
import LoginForm from "./LoginForm";

export const dynamic = "force-dynamic";

export default async function CarrierLoginPage() {
  // Already signed in as a carrier, so skip the form.
  const account = await currentCarrier();
  if (account) redirect("/carrier");

  /*
    currentCarrier() requires the agent to be active, and a registration
    that has just been submitted is inactive by design. So a brand new
    agent who came back to the portal was shown this form again, signed in
    a second time with the credentials they already had, and only then
    reached their own registration.

    The same reasoning /carrier already uses: a signed in person part way
    through registering has somewhere to be, and it is not a login form
    they have already passed.
  */
  const agent = await currentAgent();
  if (agent) redirect("/carrier/registration");

  /*
    Signed in, but not an agent. Previously this showed the login form, so
    a buyer who wandered in signed in successfully, was pushed to /carrier,
    was bounced straight back here, and ended up staring at the same form
    with nothing explaining why. Tell them instead.
  */
  const user = await currentUser();

  return (
    <div className="flex min-h-screen items-center justify-center bg-sand px-5 py-16">
      <div className="w-full max-w-md">
        <div className="mb-8 text-center">
          <div className="text-2xl font-extrabold tracking-tight text-forest">
            Afri<span className="text-gold">Lynq</span>
          </div>
          <div className="mt-3 inline-block rounded-md bg-gold px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#04281a]">
            Delivery agent portal
          </div>
        </div>

        {user ? (
          <div className="rounded-xl border border-sand-deep bg-white p-7">
            <h1 className="text-xl font-extrabold tracking-tight">
              This account is not a delivery agent
            </h1>
            <p className="mt-2 text-[13px] leading-relaxed text-stone">
              You are signed in as {user.email}, but that account is not
              registered as a delivery agent. Signing in again here will not
              change that.
            </p>
            <div className="mt-6 flex flex-col gap-3">
              <Link href="/carrier/sign-up" className="btn-lift btn-primary text-center">
                Register this account as a delivery agent
              </Link>
              <Link href="/account" className="btn-lift btn-ghost text-center">
                Go to my AfriLynq account
              </Link>
            </div>
          </div>
        ) : (
        <div className="rounded-xl border border-sand-deep bg-white p-7">
          <h1 className="text-xl font-extrabold tracking-tight">Sign in</h1>
          <p className="mt-2 mb-6 text-[13px] leading-relaxed text-stone">
            For logistics companies carrying consignments for AfriLynq
            buyers.
          </p>
          <LoginForm />
        </div>
        )}

        {/*
          There was no way to register from here at all, because this page
          was written when AfriLynq created every agent login by hand. An
          agent who bookmarked the portal was told to ask us for an account
          they can now make themselves in two minutes.
        */}
        <p className="mt-5 text-center text-[12.5px] text-stone">
          <Link
            href="/forgot-password"
            className="text-forest underline underline-offset-2"
          >
            Forgot your password?
          </Link>
        </p>

        <p className="mt-4 text-center text-[12.5px] leading-relaxed text-stone">
          New delivery agent?{" "}
          <Link
            href="/carrier/sign-up"
            className="text-forest underline underline-offset-2"
          >
            Register your company
          </Link>
          .
        </p>

        <p className="mt-3 text-center text-[12px] leading-relaxed text-stone">
          This page is for delivery agents only. Buyers and suppliers sign in
          from the main site.
        </p>
      </div>
    </div>
  );
}
