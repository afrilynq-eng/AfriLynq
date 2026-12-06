import { saveSupplier, unsaveSupplier } from "@/app/(site)/account/saved/actions";

/**
 * The save button, wherever a supplier appears.
 *
 * A server component with a form rather than a client component with a fetch,
 * because it has no state of its own worth keeping in the browser: the row
 * either exists or it does not, and the page already knows which. That also
 * means it works with JavaScript off and cannot get out of step with the
 * database.
 *
 * It renders for a signed out visitor too, as "Save". The action sends them
 * to sign in and brings them back. Hiding it would be worse: somebody who
 * cannot see the feature never finds out it is there.
 */
export default function SaveSupplierButton({
  companyId,
  saved,
  returnTo,
  variant = "icon",
}: {
  companyId: string;
  saved: boolean;
  /** Where to come back to. Must be a path on this site. */
  returnTo: string;
  /** icon on a directory card, full on a supplier's own page. */
  variant?: "icon" | "full";
}) {
  const action = saved ? unsaveSupplier : saveSupplier;
  const label = saved ? "Saved" : "Save";
  const title = saved
    ? "Remove from your saved suppliers"
    : "Add to your saved suppliers";

  return (
    <form action={action} className="inline-flex">
      <input type="hidden" name="company_id" value={companyId} />
      <input type="hidden" name="return_to" value={returnTo} />
      <button
        type="submit"
        title={title}
        aria-label={title}
        aria-pressed={saved}
        className={
          variant === "full"
            ? "btn-lift btn-ghost inline-flex items-center gap-2"
            : "inline-flex items-center gap-1.5 rounded-full border border-sand-deep bg-paper px-2.5 py-1 text-[0.72rem] font-semibold text-ink-soft transition-colors hover:border-forest hover:text-forest"
        }
      >
        <svg
          width={variant === "full" ? 16 : 13}
          height={variant === "full" ? 16 : 13}
          viewBox="0 0 24 24"
          fill={saved ? "currentColor" : "none"}
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
        </svg>
        {label}
      </button>
    </form>
  );
}
