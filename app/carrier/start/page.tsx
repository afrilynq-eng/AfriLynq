import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/supabase-server";
import { currentAgent } from "@/lib/delivery-agents";
import { startRegistration } from "@/app/(site)/delivery-agents/join/actions";
import Gate from "@/components/carrier/Gate";
import CompanyFields from "@/components/carrier/CompanyFields";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Register your logistics company",
  alternates: { canonical: "/carrier/start" },
  robots: { index: false, follow: true },
};

const ERRORS: Record<string, string> = {
  incomplete: "We need at least a trading name, a registered name and a country.",
  already:
    "This account is already linked to a delivery agent. Sign in to the portal to carry on.",
  failed: "That did not save. Try again, and tell us if it keeps happening.",
};

/**
 * Step two of the portal's own sign-up: the company behind the account.
 *
 * Separate from the account step on purpose. The account is created and
 * verified first, so somebody who gets interrupted halfway can come back
 * and sign in rather than starting again from an email address.
 *
 * It posts to the same action as the public join page, so there is one set
 * of rules about what a registration needs and one place to change them.
 */
export default async function CarrierStartPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const user = await currentUser();
  if (!user) redirect("/carrier/sign-up");

  // Already registered, so this would create a second one, which the
  // database refuses anyway.
  const agent = await currentAgent();
  if (agent) redirect("/carrier/registration");

  const { error } = await searchParams;

  return (
    <Gate
      badge="Delivery agent portal"
      title="Register your company"
      intro="Six details to begin. Nothing becomes public and nobody is assigned work until we have checked your documents, which comes next."
      wide
      footer={
        <>
          Signed in as {user.email}.{" "}
          <Link href="/carrier/login" className="text-forest underline underline-offset-2">
            Not you?
          </Link>
        </>
      }
    >
      {error && ERRORS[error] && (
        <p className="mb-5 rounded-lg border-l-4 border-[#C2453F] bg-[#C2453F]/5 px-4 py-3 text-sm leading-relaxed text-ink">
          {ERRORS[error]}
        </p>
      )}

      <form action={startRegistration} className="space-y-5">
        <input type="hidden" name="from" value="carrier" />
        <CompanyFields />
        <button type="submit" className="btn-lift btn-primary w-full">
          Start my registration
        </button>
      </form>
    </Gate>
  );
}
