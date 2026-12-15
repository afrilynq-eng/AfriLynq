import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/supabase-server";
import { currentAgent } from "@/lib/delivery-agents";
import { authErrorMessage } from "@/lib/auth-errors";
import SignUpForm from "@/components/auth/SignUpForm";
import Gate from "@/components/carrier/Gate";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Register as a delivery agent",
  description:
    "Create your delivery agent account and register your logistics company with AfriLynq.",
  alternates: { canonical: "/carrier/sign-up" },
  robots: { index: false, follow: true },
};

/**
 * The delivery agent's own front door.
 *
 * Agents used to sign up on the public form alongside farmers, retailers
 * and shoppers, having been told in a footnote to pick the right tile, and
 * then sign in somewhere else entirely. Sign up and sign in now sit in the
 * same place and look like the same place.
 *
 * The form is the shared SignUpForm with its role locked, not a second
 * copy. Two sign-up forms would mean two sets of password rules that agree
 * on the day they are written and never again.
 */
export default async function CarrierSignUpPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  // Somebody already registered does not need this page.
  const agent = await currentAgent();
  if (agent) redirect("/carrier");

  const user = await currentUser();
  if (user) redirect("/carrier/start");

  const { error } = await searchParams;

  return (
    <Gate
      title="Register as a delivery agent"
      intro="For logistics companies carrying consignments for AfriLynq buyers. Free to register. Your company details come next, and nothing is public until we have checked your documents."
      wide
      footer={
        <>
          Already have a login?{" "}
          <Link href="/carrier/login" className="text-forest underline underline-offset-2">
            Sign in to the agent portal
          </Link>
          .
        </>
      }
    >
      <SignUpForm lockedRole="carrier" initialError={authErrorMessage(error)} />
    </Gate>
  );
}
