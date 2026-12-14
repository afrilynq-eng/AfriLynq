import { Card, buttonClass } from "@/components/carrier/Shell";
import type { Gap } from "@/lib/delivery-agents-shared";

/**
 * Send it, or say what is stopping you.
 *
 * Rendered twice on the registration page, at the top and at the bottom,
 * and that is the whole point of it existing as a component.
 *
 * The bug it fixes: the send block was at the top of an eight section form
 * and only appeared once nothing was outstanding. Anybody filling the form
 * works down it and looks for the button at the end, finds nothing there,
 * and concludes there is no submit button, which is exactly what happened
 * when this was tested. The explanation was sitting at the top of a page
 * they had long scrolled past.
 *
 * Each gap links to the section that fixes it, because "your insurance
 * certificate" is not useful if finding section 8 is the reader's problem.
 */
export default function SendBlock({
  missing,
  action,
  where,
}: {
  missing: Gap[];
  action: (formData: FormData) => void | Promise<void>;
  /** "top" or "bottom". Only changes the wording, never the behaviour. */
  where: "top" | "bottom";
}) {
  const ready = missing.length === 0;

  return (
    <Card
      title={ready ? "Ready to send" : "Still needed"}
      count={ready ? undefined : String(missing.length)}
    >
      {ready ? (
        <div className="px-6 py-5">
          <p className="text-[13px] leading-relaxed text-ink-soft">
            Everything we must have is here. Send it and a person will check
            your documents. You will not be given work until that is done.
          </p>
          <form action={action} className="mt-4">
            <button type="submit" className={buttonClass}>
              Send it to AfriLynq
            </button>
          </form>
        </div>
      ) : (
        <div className="px-6 py-5">
          <p className="text-[13px] leading-relaxed text-ink-soft">
            {where === "bottom"
              ? "You cannot send it yet. These are the only things missing, and each one links to the section that fixes it."
              : "These are the only things we must have before you can send it. Each one links to its section."}
          </p>
          <ul className="mt-3 list-disc space-y-1.5 pl-5 text-[13px] text-ink-soft">
            {missing.map((m) => (
              <li key={m.text}>
                <a
                  href={`#${m.section}`}
                  className="font-semibold text-forest underline underline-offset-2 hover:text-forest-soft"
                >
                  {m.text}
                </a>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-[12px] text-stone">
            Everything else on this page is optional, but the more we can see,
            the quicker the check goes.
          </p>
        </div>
      )}
    </Card>
  );
}
