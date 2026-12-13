"use client";

import { useEffect, useRef, useState } from "react";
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

export default function SupportWidget() {
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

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
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Ask a question"
        className="fixed bottom-5 right-5 z-40 flex items-center gap-2 rounded-full bg-forest px-4 py-3 text-sm text-white shadow-lg transition hover:bg-forest-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5Z"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        Ask a question
      </button>
    );
  }

  return (
    <div
      role="dialog"
      aria-label="Ask a question"
      className="fixed bottom-5 right-5 z-40 flex h-[32rem] max-h-[calc(100vh-2.5rem)] w-[calc(100vw-2.5rem)] max-w-sm flex-col overflow-hidden rounded-2xl border border-sand-deep bg-paper shadow-2xl"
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
