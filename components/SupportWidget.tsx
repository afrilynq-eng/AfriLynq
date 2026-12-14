"use client";

import { useEffect, useRef, useState } from "react";
import { readConsent } from "@/lib/consent";
import Link from "next/link";

/**
 * The support bubble.
 *
 * Written to be honest about what it is. It is not presented as a person,
 * it does not pretend to think, and when it does not know something it
 * says so and offers a person instead. A support widget that invents a
 * refund policy costs more than one that admits a gap.
 *
 * Everything it says comes back from /api/support, which returns AfriLynq's
 * own written answers word for word. Nothing is composed here.
 */

interface Link_ {
  href: string;
  label: string;
}

type Turn =
  | { from: "them"; text: string }
  | { from: "us"; text: string; link?: Link_ | null; others?: string[] }
  | { from: "us"; text: string; options: { q: string; a: string; link?: Link_ | null }[] }
  | { from: "us"; text: string; handoff: true };

/** Shown before anyone has typed, so the box is not a blank stare. */
const OPENERS = [
  "What does it cost?",
  "When do I get paid?",
  "How do I register as a delivery agent?",
  "Can I cancel an order?",
];


/**
 * The launcher mark: a farmer in a wide brimmed hat.
 *
 * Drawn flat and with very few shapes on purpose. It sits at 60px on a
 * desktop and smaller on a phone, so anything finer than this turns to mud.
 * Checked at 100, 64, 56, 48 and 40 before it went in; the brim is the
 * shape doing the work at the small end, which is why it is the heaviest
 * element.
 */
function FarmerMark() {
  return (
    <svg width="38" height="38" viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <path
        d="M32 9.5c-7.1 0-11.8 5.1-12.4 11.5l-.4 4.4h25.6l-.4-4.4C43.8 14.6 39.1 9.5 32 9.5Z"
        fill="#f4f1e9"
      />
      <ellipse cx="32" cy="28.2" rx="26.5" ry="6" fill="#d08d1d" />
      <path
        d="M20.6 33.1v5.6a11.4 11.4 0 0 0 22.8 0v-5.6c-3.6.6-7.4.9-11.4.9s-7.8-.3-11.4-.9Z"
        fill="#f4f1e9"
      />
      <circle cx="26.6" cy="40.2" r="2.3" fill="#0c422b" />
      <circle cx="37.4" cy="40.2" r="2.3" fill="#0c422b" />
      <path
        d="M27.4 47c2.6 2.1 6.6 2.1 9.2 0"
        stroke="#0c422b"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

export default function SupportWidget({
  banner = false,
}: {
  /**
   * Whether a cookie banner can appear on this layout. Only the public
   * site mounts one, so the agent portal and the 404 page pass nothing and
   * the launcher stays in the corner where it belongs.
   *
   * Passed in rather than sniffed from the DOM: the banner mounts in its
   * own effect, so anything that looked for it would be racing a sibling
   * component and would be right only sometimes.
   */
  banner?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  /*
    The cookie banner is fixed to the bottom of the window across its full
    width at z-50, and this used to sit at z-40. So on any browser that had
    not answered the banner yet, which is every first visit, the launcher
    was behind it and invisible. Reported as "I cannot see the agent
    anywhere", and that is exactly what it looked like.

    Fixed by rising above the banner and standing clear of it, rather than
    by picking a bigger number and letting the two overlap. The banner
    already announces itself on afrilynq:consent and reserves 9rem of body
    padding, so this listens to the same signal instead of inventing a
    second one that could disagree with it.
  */
  const [awaitingConsent, setAwaitingConsent] = useState(false);

  useEffect(() => {
    setAwaitingConsent(readConsent() === null);
    const onConsent = (e: Event) =>
      setAwaitingConsent((e as CustomEvent).detail === null);
    window.addEventListener("afrilynq:consent", onConsent);
    return () => window.removeEventListener("afrilynq:consent", onConsent);
  }, []);

  // Clears the banner when it is up, sits in the corner when it is not.
  const clearing = banner && awaitingConsent;
  const lift = clearing ? "bottom-[10.5rem]" : "bottom-5";

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [turns, busy]);

  // Escape closes it, which is what everybody tries first.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;

    setTurns((t) => [...t, { from: "them", text: q }]);
    setText("");
    setBusy(true);

    try {
      const res = await fetch("/api/support", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: q }),
      });

      if (res.status === 429) {
        setTurns((t) => [
          ...t,
          { from: "us", text: "That is a lot of questions at once. Give it a minute.", handoff: true },
        ]);
        return;
      }

      const data = await res.json();

      if (data.kind === "answer") {
        setTurns((t) => [
          ...t,
          { from: "us", text: data.answer, link: data.link, others: data.others ?? [] },
        ]);
      } else if (data.kind === "unsure") {
        setTurns((t) => [...t, { from: "us", text: data.text, options: data.options }]);
      } else {
        setTurns((t) => [...t, { from: "us", text: data.text, handoff: true }]);
      }
    } catch {
      setTurns((t) => [
        ...t,
        {
          from: "us",
          text: "Something went wrong at our end rather than yours. Try again, or send it to the team.",
          handoff: true,
        },
      ]);
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <div className={`group fixed ${lift} right-5 z-[60] flex items-center gap-2.5 transition-[bottom] duration-200`}>
        {/*
          The label moved out of the button and into a tooltip when the
          launcher became an icon. It appears on hover and on keyboard
          focus, because a bare circle tells a first-time visitor nothing
          and a keyboard user would otherwise never see what it is.
          aria-label carries it for screen readers regardless.
        */}
        <span
          aria-hidden="true"
          className="pointer-events-none select-none rounded-lg bg-ink px-2.5 py-1.5 text-xs text-white opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100"
        >
          Ask a question
        </span>

        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Ask a question"
          className="flex h-[60px] w-[60px] shrink-0 items-center justify-center rounded-full bg-forest shadow-lg transition hover:bg-forest-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
        >
          <FarmerMark />
        </button>
      </div>
    );
  }

  return (
    <div
      role="dialog"
      aria-label="Ask a question"
      className={`fixed ${lift} right-5 z-[60] flex h-[32rem] w-[calc(100vw-2.5rem)] max-w-sm flex-col overflow-hidden rounded-2xl border border-sand-deep bg-paper shadow-2xl ${
        clearing ? "max-h-[calc(100vh-12rem)]" : "max-h-[calc(100vh-2.5rem)]"
      }`}
    >
      <div className="flex items-start justify-between gap-3 border-b border-sand-deep bg-forest px-4 py-3">
        <div>
          <p className="text-sm text-white">Ask AfriLynq</p>
          {/*
            Said once, at the top, rather than buried. Somebody typing a
            question about a shipment deserves to know what they are
            typing to.
          */}
          <p className="mt-0.5 text-[0.7rem] leading-snug text-white/60">
            Answers come from our help pages. For anything they do not cover,
            a person will pick it up.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label="Close"
          className="shrink-0 rounded-lg p-1 text-white/70 transition hover:bg-white/10 hover:text-white"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
        {turns.length === 0 && (
          <div>
            <p className="text-sm leading-relaxed text-ink-soft">
              Ask about costs, verification, payouts, delivery or anything
              else here.
            </p>
            <div className="mt-3 flex flex-col items-start gap-2">
              {OPENERS.map((o) => (
                <button
                  key={o}
                  type="button"
                  onClick={() => ask(o)}
                  className="rounded-full border border-sand-deep px-3 py-1.5 text-left text-[0.8rem] text-ink-soft transition hover:border-forest hover:text-forest"
                >
                  {o}
                </button>
              ))}
            </div>
          </div>
        )}

        {turns.map((t, i) =>
          t.from === "them" ? (
            <p
              key={i}
              className="ml-auto max-w-[85%] rounded-2xl rounded-br-sm bg-forest px-3 py-2 text-sm text-white"
            >
              {t.text}
            </p>
          ) : (
            <div key={i} className="max-w-[90%]">
              <p className="rounded-2xl rounded-bl-sm bg-sand px-3 py-2 text-sm leading-relaxed text-ink">
                {t.text}
              </p>

              {"link" in t && t.link ? (
                <Link
                  href={t.link.href}
                  className="mt-2 inline-block text-[0.8rem] text-forest underline underline-offset-2"
                >
                  {t.link.label}
                </Link>
              ) : null}

              {"options" in t ? (
                <div className="mt-2 flex flex-col items-start gap-1.5">
                  {t.options.map((o) => (
                    <button
                      key={o.q}
                      type="button"
                      onClick={() =>
                        setTurns((prev) => [
                          ...prev,
                          { from: "us", text: o.a, link: o.link, others: [] },
                        ])
                      }
                      className="rounded-full border border-sand-deep px-3 py-1.5 text-left text-[0.8rem] text-ink-soft transition hover:border-forest hover:text-forest"
                    >
                      {o.q}
                    </button>
                  ))}
                </div>
              ) : null}

              {"others" in t && t.others && t.others.length > 0 ? (
                <div className="mt-2 flex flex-col items-start gap-1.5">
                  <p className="text-[0.7rem] uppercase tracking-wide text-stone">
                    Also asked
                  </p>
                  {t.others.map((o) => (
                    <button
                      key={o}
                      type="button"
                      onClick={() => ask(o)}
                      className="text-left text-[0.8rem] text-forest underline underline-offset-2"
                    >
                      {o}
                    </button>
                  ))}
                </div>
              ) : null}

              {"handoff" in t ? (
                <Link
                  href="/contact"
                  className="mt-2 inline-block rounded-lg bg-forest px-3 py-1.5 text-[0.8rem] text-white transition hover:bg-forest-soft"
                >
                  Send it to the team
                </Link>
              ) : null}
            </div>
          )
        )}

        {busy && <p className="text-sm text-stone">Looking.</p>}
        <div ref={endRef} />
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(text);
        }}
        className="flex items-center gap-2 border-t border-sand-deep px-3 py-3"
      >
        <input
          ref={inputRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Type your question"
          maxLength={2000}
          aria-label="Your question"
          className="min-w-0 flex-1 rounded-lg border border-sand-deep px-3 py-2 text-sm text-ink placeholder:text-stone focus:border-forest focus:outline-none"
        />
        <button
          type="submit"
          disabled={busy || !text.trim()}
          className="shrink-0 rounded-lg bg-gold px-3 py-2 text-sm text-[#1a1203] transition hover:bg-[#e0a13a] disabled:opacity-40"
        >
          Ask
        </button>
      </form>
    </div>
  );
}
