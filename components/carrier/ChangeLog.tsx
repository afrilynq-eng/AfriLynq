import { FIELD_LABELS, type AgentChange } from "@/lib/delivery-agents-shared";

/**
 * What an agent has changed since approval, and whether anybody here has
 * looked at it yet.
 *
 * The reason this exists: an approved agent can still change the things
 * approval was granted on, including their insurance certificate and the
 * depots they cover. Every one of those is logged. Until now the log was
 * written and never read, by either side, which is the worst of both: the
 * agent cannot tell whether their renewal has been noticed, and nobody
 * here can tell what has moved under an approval they already gave.
 *
 * "Waiting to be checked" is deliberately not called pending approval.
 * Nothing is suspended while it sits here; the agent keeps working. It is
 * a record that something moved, not a gate.
 */

function label(field: string): string {
  return FIELD_LABELS[field] ?? field;
}

/** Dates read as dates; everything else as it was typed. */
function value(v: string | null): string {
  if (v === null || v.trim() === "") return "not set";
  return v;
}

export default function ChangeLog({ changes }: { changes: AgentChange[] }) {
  if (changes.length === 0) return null;

  const unseen = changes.filter((c) => c.seen_at === null);

  return (
    <section className="mt-6 rounded-xl border border-sand-deep bg-paper px-6 py-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[13.5px] font-extrabold text-forest">
          Changes since your approval
        </h2>
        {unseen.length > 0 && (
          <span className="rounded-full bg-gold/15 px-2.5 py-0.5 text-[11.5px] font-semibold text-gold-deep">
            {unseen.length} waiting to be checked
          </span>
        )}
      </div>

      <p className="mt-1.5 max-w-2xl text-[12.5px] leading-relaxed text-ink-soft">
        {unseen.length > 0
          ? "These have been recorded and somebody here will look at them. You are not suspended while they sit here, and you keep getting work."
          : "Everything you have changed has been looked at."}
      </p>

      <ul className="mt-4 divide-y divide-sand-deep border-t border-sand-deep">
        {changes.map((c) => (
          <li key={c.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2.5">
            <span className="text-[12.5px] font-semibold text-ink">
              {label(c.field)}
            </span>
            <span className="text-[12.5px] text-ink-soft">
              {value(c.old_value)} to {value(c.new_value)}
            </span>
            <span className="ml-auto flex items-center gap-2 text-[11.5px]">
              <span className="text-stone">{c.changed_at.slice(0, 10)}</span>
              {c.seen_at ? (
                <span className="text-[#2FA36B]">checked</span>
              ) : (
                <span className="text-gold-deep">waiting</span>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
