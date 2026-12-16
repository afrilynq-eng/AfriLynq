import type { Metadata } from "next";
import ResetForm from "@/components/auth/ResetForm";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Set a new password",
  alternates: { canonical: "/reset-password" },
  robots: { index: false, follow: false },
};

/** Where a reset link lands, after the callback has set the session. */
export default function ResetPasswordPage() {
  return (
    <section className="mx-auto max-w-md px-6 py-20">
      <h1 className="text-3xl">Set a new password</h1>
      <p className="mt-3 mb-8 text-sm leading-relaxed text-ink-soft">
        Choose something you have not used elsewhere. You will be signed in
        once it is saved.
      </p>
      <ResetForm />
    </section>
  );
}
