"use client";

import { useState } from "react";
import Link from "next/link";
import { browserClient } from "@/lib/supabase-browser";

/**
 * Asking for a reset link.
 *
 * The thing to get right here is what it says back. It says the same
 * sentence whether or not that email has an account, because a page that
 * says "no account with that email" is a page that tells anyone which of
 * your users exist. The person who really owns the address gets the email;
 * everybody else learns nothing.
 *
 * That does mean somebody who mistypes their address waits for an email
 * that never comes, so the message says to check the address as well.
 */
export default function ForgotForm() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;

    setBusy(true);
    setError("");

    const supabase = browserClient();
    const { error: err } = await supabase.auth.resetPasswordForEmail(
      email.trim(),
      {
        // Through the existing callback, which exchanges the code and sets
        // the session before handing over. Without that the reset page has
        // no session and updateUser has nobody to update.
        redirectTo: `${window.location.origin}/auth/callback?next=/reset-password`,
      }
    );

    // Only a genuine failure to send is reported. A refusal because the
    // address has no account is not surfaced, on purpose.
    if (err && !/user|not found|invalid/i.test(err.message)) {
      console.error("[reset] could not send:", err.message);
      setError("We could not send that just now. Try again in a moment.");
      setBusy(false);
      return;
    }

    setSent(true);
    setBusy(false);
  }

  if (sent) {
    return (
      <div>
        <p className="text-sm leading-relaxed text-ink-soft">
          If <strong>{email.trim()}</strong> has an AfriLynq account, a link
          to set a new password is on its way. It is good for one hour.
        </p>
        <p className="mt-3 text-sm leading-relaxed text-stone">
          Nothing arrived? Check the spam folder, and check the address
          above is the one you signed up with.
        </p>
        <Link
          href="/sign-in"
          className="btn-lift btn-primary mt-6 inline-block"
        >
          Back to sign in
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {error && (
        <p className="rounded-lg border-l-4 border-[#C2453F] bg-[#C2453F]/5 px-4 py-3 text-sm text-ink">
          {error}
        </p>
      )}

      <label className="block">
        <span className="text-sm font-medium text-ink">Your email</span>
        <input
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="mt-2 w-full rounded-lg border border-sand-deep bg-paper px-4 py-3 text-ink outline-none focus:border-gold focus:ring-2 focus:ring-gold/30"
        />
      </label>

      <button
        type="submit"
        disabled={busy || !email.trim()}
        className="btn-lift btn-primary w-full disabled:opacity-50"
      >
        {busy ? "Sending" : "Send me a link"}
      </button>
    </form>
  );
}
