import { formatMinor } from "@/lib/money";
import { setCategory } from "@/app/admin/disputes/actions";

/**
 * What the rules would do, shown to the person who decides.
 *
 * It suggests. A person settles. That distinction is in the wording as
 * well as the behaviour: no "verdict", no "AfriLynq finds", and the
 * figure sits in a read-only line rather than being typed into the box
 * for them, so accepting it is an act rather than a default.
 *
 * Every fact it used is listed. A supplier who asks why can be told, and
 * the administrator can see which step they disagree with rather than
 * disagreeing with a number.
 */

export interface Suggestion {
  answerable: string | null;
  refund_minor: number | null;
  release_minor: number | null;
  headline: string;
  basis: string[];
  needs_judgment: boolean;
}

export interface Category {
  code: string;
  label: string;
}

const WHO: Record<string, string> = {
  supplier: "The supplier",
  buyer: "The buyer",
  carrier: "The delivery agent",
  nobody: "Nobody",
};

export default function SuggestionPanel({
  disputeId,
  suggestion,
  categories,
  currency,
  scale,
}: {
  disputeId: string;
  suggestion: Suggestion | null;
  categories: Category[];
  currency: string;
  scale: number;
}) {
  if (!suggestion) return null;

  const soft = suggestion.needs_judgment || suggestion.answerable === null;

  return (
    <div
      className={`mt-4 rounded-lg border px-4 py-3.5 ${
        soft
          ? "border-gold/30 bg-gold/[0.07]"
          : "border-white/12 bg-white/[0.04]"
      }`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-white/45">
          Suggested, not decided
        </p>
        {suggestion.needs_judgment && (
          <span className="rounded-full bg-gold/20 px-2 py-0.5 text-[11px] font-bold text-gold">
            needs your judgment
          </span>
        )}
      </div>

      {/* Picking what went wrong is what produces a suggestion at all. */}
      <form action={setCategory.bind(null, disputeId)} className="mt-3 flex flex-wrap items-center gap-2">
        <select
          name="category"
          defaultValue=""
          className="rounded-lg border border-white/15 bg-[#0a1410] px-3 py-1.5 text-sm text-white"
        >
          <option value="" disabled>
            What went wrong?
          </option>
          {categories.map((c) => (
            <option key={c.code} value={c.code}>
              {c.label}
            </option>
          ))}
        </select>
        <button
          type="submit"
          className="rounded-lg border border-white/15 px-3 py-1.5 text-xs text-white/70 transition hover:border-gold hover:text-gold"
        >
          Apply
        </button>
      </form>

      <p className="mt-3 text-sm leading-relaxed text-white">
        {suggestion.headline}
      </p>

      {suggestion.answerable && suggestion.refund_minor !== null && (
        <p className="mt-1.5 text-[13px] text-white/60">
          {WHO[suggestion.answerable] ?? suggestion.answerable} answers for
          this. That works out as{" "}
          <span className="tabular font-semibold text-white">
            {formatMinor(suggestion.refund_minor, currency, scale)}
          </span>{" "}
          back to the buyer and{" "}
          <span className="tabular font-semibold text-white">
            {formatMinor(suggestion.release_minor ?? 0, currency, scale)}
          </span>{" "}
          released.
        </p>
      )}

      {suggestion.basis.length > 0 && (
        <ul className="mt-3 space-y-1.5 border-t border-white/10 pt-3">
          {suggestion.basis.map((b, i) => (
            <li key={i} className="text-[12.5px] leading-relaxed text-white/50">
              {b}
            </li>
          ))}
        </ul>
      )}

      <p className="mt-3 text-[12px] leading-relaxed text-white/35">
        Type the figure you have decided on below. It does not have to be
        this one, and what you settle is recorded against what was suggested
        so a rule that keeps being overturned can be found and corrected.
      </p>
    </div>
  );
}
