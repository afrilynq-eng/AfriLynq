import type { Metadata } from "next";
import Link from "next/link";
import ForgotForm from "@/components/auth/ForgotForm";

export const metadata: Metadata = {
  title: "Forgot your password",
  description: "Ask for a link to set a new AfriLynq password.",
  alternates: { canonical: "/forgot-password" },
  robots: { index: false, follow: true },
};

/**
 * There was no way to recover an account on this platform at all. Not for
 * buyers, not for suppliers, not for agents. The only route was asking
 * AfriLynq, which works until it is a Saturday.
 */
export default function ForgotPasswordPage() {
  return (
    <section className="mx-auto max-w-md px-6 py-20">
      <h1 className="text-3xl">Forgot your password</h1>
      <p className="mt-3 mb-8 text-sm leading-relaxed text-ink-soft">
        Tell us the email you signed up with and we will send a link to set
        a new one.
      </p>

      <ForgotForm />

      <p className="mt-8 text-sm text-stone">
        Remembered it?{" "}
        <Link href="/sign-in" className="text-forest underline underline-offset-2">
          Sign in
        </Link>
        . Delivery agents sign in{" "}
        <Link href="/carrier/login" className="text-forest underline underline-offset-2">
          at the agent portal
        </Link>
        .
      </p>
    </section>
  );
}
