"use client";

import { useState } from "react";
import { flagMessage } from "@/app/(site)/account/messages/[id]/flag-actions";

/**
 * Reporting one message.
 *
 * Collapsed to a quiet link until it is wanted. A report button sitting
 * open beside every message changes how a thread reads: it suggests the
 * other party is a problem before they have been one, which is the wrong
 * tone for two businesses trying to agree a price.
 *
 * Client side only to open and close. The report itself is a plain form
 * post, so it works with JavaScript off, and the server decides everything
 * that matters.
 */

const REASONS = [
  {
    value: "off_platform",
    label: "Trying to take this off AfriLynq",
    hint: "Asking to move to WhatsApp or email, or to pay outside the platform.",
  },
  {
    value: "fraud",
    label: "Looks like a scam",
    hint: "Asking for payment somewhere else, or something that does not add up.",
  },
  { value: "abuse", label: "Abusive or threatening", hint: "" },
  { value: "spam", label: "Spam or nothing to do with the order", hint: "" },
  { value: "other", label: "Something else", hint: "Tell us what is wrong." },
];

export default function FlagMessage({
  threadId,
  messageId,
}: {
  threadId: string;
  messageId: string;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("off_platform");

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-2 text-[0.72rem] font-medium text-stone transition-colors hover:text-[#C2453F]"
      >
        Report this message
      </button>
    );
  }

  const chosen = REASONS.find((r) => r.value === reason);

  return (
    <form
      action={flagMessage}
      className="mt-3 rounded-lg border border-sand-deep bg-sand p-3.5"
    >
      <input type="hidden" name="thread_id" value={threadId} />
      <input type="hidden" name="message_id" value={messageId} />

      <p className="text-[0.72rem] font-semibold tracking-wide text-stone uppercase">
        Why are you reporting it
      </p>

      <div className="mt-2 space-y-1.5">
        {REASONS.map((r) => (
          <label key={r.value} className="flex cursor-pointer gap-2.5">
            <input
              type="radio"
              name="reason"
              value={r.value}
              checked={reason === r.value}
              onChange={() => setReason(r.value)}
              className="mt-1 h-3.5 w-3.5 shrink-0 accent-[#1B5E3A]"
            />
            <span className="text-[0.8rem] leading-snug text-ink">{r.label}</span>
          </label>
        ))}
      </div>

      {chosen?.hint && (
        <p className="mt-2 text-[0.72rem] leading-relaxed text-stone">
          {chosen.hint}
        </p>
      )}

      <textarea
        name="note"
        rows={2}
        maxLength={500}
        required={reason === "other"}
        placeholder={
          reason === "other"
            ? "What is wrong with it"
            : "Anything else we should know (optional)"
        }
        className="mt-2.5 w-full rounded border border-sand-deep bg-paper px-3 py-2 text-[0.8rem] text-ink outline-none focus:border-gold"
      />

      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <button
          type="submit"
          className="rounded-lg bg-forest px-3.5 py-1.5 text-[0.78rem] font-semibold text-paper hover:brightness-110"
        >
          Send report
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="rounded-lg border border-sand-deep bg-paper px-3.5 py-1.5 text-[0.78rem] font-semibold text-ink-soft hover:bg-sand"
        >
          Cancel
        </button>
      </div>

      <p className="mt-2 text-[0.7rem] leading-relaxed text-stone">
        Only AfriLynq sees this. The other party is not told you reported
        them, and the message stays in the thread unless we decide otherwise.
      </p>
    </form>
  );
}
