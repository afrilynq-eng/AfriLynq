"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { browserClient } from "@/lib/supabase-browser";
import SocialButtons from "./SocialButtons";
import { Eye } from "./PasswordField";

type Mode = "sign-up" | "sign-in";

const COPY: Record<
  Mode,
  {
    band: string;
    bandSub: string;
    action: string;
    switchText: string;
    switchLink: string;
    switchHref: string;
  }
> = {
  "sign-up": {
    band: "Create your account",
    bandSub: "Free. One account, whether you supply or buy",
    action: "Create account",
    switchText: "Already have an account?",
    switchLink: "Sign in",
    switchHref: "/sign-in",
  },
  "sign-in": {
    band: "Sign in",
    bandSub: "Welcome back",
    action: "Sign in",
    switchText: "No account yet?",
    switchLink: "Create one",
    switchHref: "/sign-up",
  },
};

/**
 * Where a signed in visitor is sent next.
 *
 * Anything that is not a plain path on this site becomes /account. A value
 * starting "//" or "https://" would take them off AfriLynq entirely, and a
 * sign-in page that forwards wherever its query string says is exactly the
 * ingredient a phishing link needs: our domain, our form, somebody else's
 * destination.
 */
function safeNext(value: string): string {
  if (!value.startsWith("/") || value.startsWith("//")) return "/account";
  return value;
}

/**
 * Sign up and sign in.
 *
 * One component with a mode, matching how RegisterForm handles its three
 * audiences, so the two forms cannot drift apart in styling.
 *
 * There is no supplier or buyer choice here on purpose. platform_role is only
 * user or admin; whether someone supplies or buys is a property of their
 * company, not of them. A trader who does both would otherwise need two
 * accounts.
 */
export default function AuthForm({
  mode,
  initialError = "",
  next = "/account",
}: {
  mode: Mode;
  /** A failure that happened before this form rendered, such as an OAuth
   *  provider refusing or a confirmation link having expired. */
  initialError?: string;
  /**
   * Where to go once signed in. Defaults to the account area, which is right
   * for somebody who came to the sign-in page by themselves. A visitor sent
   * here mid-task, such as a logistics company part way through registering,
   * gets put back where they were instead of being dropped somewhere that
   * makes no sense to them.
   *
   * Only a path within this site is honoured. See safeNext below: an open
   * redirect is how a convincing phishing link gets built.
   */
  next?: string;
}) {
  const router = useRouter();
  const copy = COPY[mode];

  const [state, setState] = useState<"idle" | "sending" | "check-email">("idle");
  const [error, setError] = useState(initialError);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);

    const email = String(data.get("email") ?? "").trim();
    const password = String(data.get("password") ?? "");
    const firstName = String(data.get("firstName") ?? "").trim();
    const lastName = String(data.get("lastName") ?? "").trim();

    setError("");

    if (mode === "sign-up") {
      // Supabase enforces six characters. Eight is the lowest figure worth
      // defending, and catching it here saves a round trip.
      if (password.length < 8) {
        setError("Your password needs to be at least 8 characters.");
        return;
      }
      if (password !== String(data.get("confirmPassword") ?? "")) {
        setError("The two passwords do not match.");
        return;
      }
    }

    setState("sending");
    const supabase = browserClient();

    try {
      if (mode === "sign-up") {
        const { error: err } = await supabase.auth.signUp({
          email,
          password,
          options: {
            // Read by the on_auth_user_created trigger when it builds the
            // profiles row. It stores the two parts and joins them into
            // full_name itself, so full_name is not sent from here.
            data: { first_name: firstName, last_name: lastName },
            emailRedirectTo: `${window.location.origin}/auth/callback`,
          },
        });
        if (err) throw err;
        setState("check-email");
        return;
      }

      const { error: err } = await supabase.auth.signInWithPassword({
        email,
        password,
      });
      if (err) throw err;

      // refresh() so the server components pick up the new session cookie.
      router.push(safeNext(next));
      router.refresh();
    } catch (err) {
      setState("idle");
      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong on our side. Please try again."
      );
    }
  }

  const label =
    "block text-[0.7rem] font-semibold tracking-widest text-forest uppercase";
  const field =
    "mt-2 w-full rounded-lg border border-sand-deep bg-paper px-4 py-3 text-ink outline-none transition-shadow focus:border-gold focus:ring-2 focus:ring-gold/30";

  if (state === "check-email") {
    return (
      <div className="overflow-hidden rounded-xl bg-paper shadow-lg ring-1 ring-sand-deep">
        <div className="bg-forest px-7 py-6">
          <h1 className="text-xl !text-paper">Check your email</h1>
        </div>
        <div className="px-7 py-10 text-center">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-gold/15">
            <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" aria-hidden="true">
              <rect
                x="3"
                y="5"
                width="18"
                height="14"
                rx="2"
                stroke="var(--color-gold)"
                strokeWidth="1.8"
              />
              <path
                d="M3.5 6.5 12 13l8.5-6.5"
                stroke="var(--color-gold)"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <p className="mt-5 text-lg text-ink">
            We have sent you a link to confirm your address.
          </p>
          <p className="mt-3 leading-relaxed text-ink-soft">
            Open it and you will be signed in. If it is not there in a few
            minutes, look in your spam folder.
          </p>
          <Link href="/sign-in" className="btn-lift btn-ghost mt-8 inline-block">
            Back to sign in
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl bg-paper shadow-lg ring-1 ring-sand-deep">
      <div className="bg-forest px-7 py-6">
        <h1 className="text-xl !text-paper">{copy.band}</h1>
        <p className="mt-1 text-sm text-sand-deep">{copy.bandSub}</p>
      </div>

      <div className="px-7 pt-7">
        <SocialButtons />
      </div>

      <form onSubmit={submit} className="px-7 pb-7">
        {/* First and last kept apart rather than one Full name box. A
            marketplace addresses people by first name in email and greets
            them by it on the portal, and splitting a single string on the
            space gets that wrong for anyone with two given names. */}
        {mode === "sign-up" && (
          <div className="grid gap-5 sm:grid-cols-2">
            <label className="block">
              <span className={label}>
                First name <span className="text-gold">*</span>
              </span>
              <input
                type="text"
                name="firstName"
                required
                autoComplete="given-name"
                placeholder="Your first name"
                className={field}
              />
            </label>

            <label className="block">
              <span className={label}>
                Last name <span className="text-gold">*</span>
              </span>
              <input
                type="text"
                name="lastName"
                required
                autoComplete="family-name"
                placeholder="Your last name"
                className={field}
              />
            </label>
          </div>
        )}

        <label className={mode === "sign-up" ? "mt-5 block" : "block"}>
          <span className={label}>
            Email address <span className="text-gold">*</span>
          </span>
          <input
            type="email"
            name="email"
            required
            autoComplete="email"
            placeholder="your@email.com"
            className={field}
          />
        </label>

        {/* The eye.

            These inputs stay uncontrolled, because the form reads its
            values out of FormData on submit. Switching an uncontrolled
            input's type between password and text keeps whatever is
            typed in it, so revealing the password needs nothing more
            than this flag. */}
        <label className="mt-5 block">
          <span className={label}>
            Password <span className="text-gold">*</span>
          </span>
          <div className="relative">
            <input
              type={showPassword ? "text" : "password"}
              name="password"
              required
              minLength={mode === "sign-up" ? 8 : undefined}
              autoComplete={
                mode === "sign-up" ? "new-password" : "current-password"
              }
              placeholder={mode === "sign-up" ? "At least 8 characters" : "Your password"}
              className={`${field} pr-12`}
            />
            <button
              type="button"
              onClick={() => setShowPassword((s) => !s)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="absolute top-1/2 right-3 mt-1 -translate-y-1/2 rounded p-1 text-stone transition-colors hover:text-forest"
            >
              <Eye open={showPassword} />
            </button>
          </div>
        </label>

        {mode === "sign-up" && (
          <label className="mt-5 block">
            <span className={label}>
              Confirm password <span className="text-gold">*</span>
            </span>
            <div className="relative">
              <input
                type={showConfirm ? "text" : "password"}
                name="confirmPassword"
                required
                minLength={8}
                autoComplete="new-password"
                placeholder="Type it again"
                className={`${field} pr-12`}
              />
              <button
                type="button"
                onClick={() => setShowConfirm((s) => !s)}
                aria-label={showConfirm ? "Hide password" : "Show password"}
                className="absolute top-1/2 right-3 mt-1 -translate-y-1/2 rounded p-1 text-stone transition-colors hover:text-forest"
              >
                <Eye open={showConfirm} />
              </button>
            </div>
          </label>
        )}

        {error && (
          <p className="mt-5 rounded-lg border-l-2 border-gold bg-sand px-4 py-3 text-sm text-ink">
            {error}
          </p>
        )}
        {/*
          Shown only when signing in. There was no password recovery
          anywhere on this platform until now, for any kind of account, so
          the only route was asking AfriLynq by hand.
        */}
        {mode === "sign-in" && (
          <p className="mt-4 text-right text-sm">
            <a
              href="/forgot-password"
              className="text-forest underline underline-offset-2"
            >
              Forgot your password?
            </a>
          </p>
        )}

        <button
          type="submit"
          disabled={state === "sending"}
          className="btn-lift mt-6 flex w-full items-center justify-center gap-2 rounded-lg bg-forest py-4 font-medium text-paper transition-colors hover:bg-gold hover:text-forest-deep disabled:opacity-60"
        >
          {state === "sending" ? "Please wait" : copy.action}
          {state !== "sending" && <span aria-hidden="true">&rarr;</span>}
        </button>

        <p className="mt-6 text-center text-sm text-ink-soft">
          {copy.switchText}{" "}
          <Link href={copy.switchHref} className="link-quiet text-forest">
            {copy.switchLink}
          </Link>
        </p>

        {mode === "sign-up" && (
          <p className="mt-4 text-center text-xs leading-relaxed text-stone">
            By creating an account you agree to our{" "}
            <Link href="/terms" className="underline">
              terms of use
            </Link>{" "}
            and{" "}
            <Link href="/privacy" className="underline">
              privacy notice
            </Link>
            .
          </p>
        )}
      </form>
    </div>
  );
}
