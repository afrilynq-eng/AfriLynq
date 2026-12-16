"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { browserClient } from "@/lib/supabase-browser";

/**
 * Setting the new password.
 *
 * Arriving here means the callback already exchanged the recovery code and
 * set a session, so this is an ordinary password change by somebody who is
 * signed in. Checked rather than assumed: a person who opens this page
 * directly, or whose link has expired, has no session and must be told
 * that plainly rather than shown a form that fails on submit.
 *
 * Where they go afterwards depends on who they are. A delivery agent sent
 * to the trader dashboard would find nothing of theirs on it.
 */
export default function ResetForm() {
  const router = useRouter();

  const [ready, setReady] = useState<boolean | null>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const supabase = browserClient();
    supabase.auth.getUser().then(({ data }) => setReady(Boolean(data.user)));
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;

    if (password.length < 8) {
      setError("Your password needs to be at least 8 characters.");
      return;
    }
    if (password !== confirm) {
      setError("The two passwords do not match.");
      return;
    }

    setBusy(true);
    setError("");

    const supabase = browserClient();
    const { error: err } = await supabase.auth.updateUser({ password });

    if (err) {
      /*
        The first version of this said "your link may have expired" for
        every failure, which was wrong and misleading: the commonest
        reason by far is reusing the password you already had, and by the
        time this form renders the link has demonstrably worked. The real
        reason went to the console, where nobody looks.

        Supabase's own wording is short and accurate, so it is shown
        rather than replaced. The cases below are only the ones worth
        saying better.
      */
      console.error("[reset] could not update:", err.message);

      const raw = err.message || "";
      const lower = raw.toLowerCase();

      if (lower.includes("different from the old password")) {
        setError(
          "That is the password you already have. Choose a different one."
        );
      } else if (lower.includes("should be at least") || lower.includes("weak")) {
        setError(raw);
      } else if (
        lower.includes("session") ||
        lower.includes("jwt") ||
        lower.includes("expired")
      ) {
        setError(
          "Your sign-in has expired while this page was open. Ask for a new link and try again."
        );
      } else if (lower.includes("rate") || lower.includes("many")) {
        setError("Too many attempts. Wait a minute and try again.");
      } else {
        // Shown rather than hidden. A person who can read the actual words
        // can tell you what happened; a person shown a guess cannot.
        setError(raw || "That did not save. Try again.");
      }

      setBusy(false);
      return;
    }

    // A carrier account has its own portal and nothing on the trader one.
    const { data } = await supabase
      .from("profiles")
      .select("account_type")
      .eq("id", (await supabase.auth.getUser()).data.user?.id ?? "")
      .maybeSingle();

    const type = (data as { account_type?: string } | null)?.account_type;
    router.push(type === "carrier" ? "/carrier" : "/account");
  }

  if (ready === null) {
    return <p className="text-sm text-stone">One moment.</p>;
  }

  if (!ready) {
    return (
      <div>
        <p className="text-sm leading-relaxed text-ink-soft">
          This link has expired, or it has already been used. Reset links
          are good for one hour and work once.
        </p>
        <a href="/forgot-password" className="btn-lift btn-primary mt-6 inline-block">
          Ask for a new one
        </a>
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
        <span className="text-sm font-medium text-ink">New password</span>
        <input
          type="password"
          required
          minLength={8}
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="mt-2 w-full rounded-lg border border-sand-deep bg-paper px-4 py-3 text-ink outline-none focus:border-gold focus:ring-2 focus:ring-gold/30"
        />
        <span className="mt-1 block text-xs text-stone">
          At least 8 characters.
        </span>
      </label>

      <label className="block">
        <span className="text-sm font-medium text-ink">Again, to be sure</span>
        <input
          type="password"
          required
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          className="mt-2 w-full rounded-lg border border-sand-deep bg-paper px-4 py-3 text-ink outline-none focus:border-gold focus:ring-2 focus:ring-gold/30"
        />
      </label>

      <button
        type="submit"
        disabled={busy}
        className="btn-lift btn-primary w-full disabled:opacity-50"
      >
        {busy ? "Saving" : "Save my new password"}
      </button>
    </form>
  );
}
