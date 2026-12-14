import Link from "next/link";
import { askAgent } from "@/app/(site)/delivery-agents/[slug]/actions";

/**
 * Ask an agent a question, from their public profile.
 *
 * This replaces a paragraph that told people to mention the agent on an
 * enquiry instead, which was a workaround for the feature not existing.
 *
 * Signed out visitors get the sign-in route rather than a form that fails
 * when they press send. The agent's own staff get nothing: an agent
 * messaging itself is not what this is for, and the database refuses it.
 */
export default function AskAgent({
  carrierId,
  slug,
  name,
  signedIn,
  isSelf,
  taking,
}: {
  carrierId: string;
  slug: string;
  name: string;
  signedIn: boolean;
  isSelf: boolean;
  taking: boolean;
}) {
  if (isSelf) return null;

  if (!taking) {
    return (
      <div className="rounded-xl border border-sand-deep bg-sand p-6">
        <h2 className="text-lg">Not taking enquiries</h2>
        <p className="mt-2 text-sm leading-relaxed text-ink-soft">
          This agent is not currently open for new enquiries. That is usually
          a certificate waiting to be renewed rather than anything wrong.
        </p>
      </div>
    );
  }

  if (!signedIn) {
    return (
      <div className="rounded-xl border border-gold/40 bg-gold/5 p-6">
        <h2 className="text-lg">Ask {name} a question</h2>
        <p className="mt-2 text-sm leading-relaxed text-ink-soft">
          Sign in and you can ask about routes, collection times or what they
          will carry. The conversation stays on AfriLynq, which is what gives
          you something to point at if anything goes wrong.
        </p>
        <Link
          href={`/sign-in?next=/delivery-agents/${slug}`}
          className="btn-lift btn-primary mt-4 inline-block"
        >
          Sign in to ask
        </Link>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-gold/40 bg-gold/5 p-6">
      <h2 className="text-lg">Ask {name} a question</h2>
      <p className="mt-2 text-sm leading-relaxed text-ink-soft">
        About routes, collection times, or what they will and will not carry.
        You do not book an agent here: AfriLynq assigns one for an order and
        the cost appears on your quotation before you pay. If you want this
        one, say so on your enquiry.
      </p>

      <form action={askAgent} className="mt-5 space-y-3">
        <input type="hidden" name="carrier_id" value={carrierId} />
        <input type="hidden" name="slug" value={slug} />
        <input
          name="subject"
          maxLength={160}
          placeholder="What it is about, briefly"
          className="w-full rounded-lg border border-sand-deep bg-paper px-3.5 py-2.5 text-sm text-ink outline-none focus:border-forest"
        />
        <textarea
          name="body"
          rows={4}
          required
          maxLength={4000}
          placeholder="Your question"
          className="w-full rounded-lg border border-sand-deep bg-paper px-3.5 py-2.5 text-sm text-ink outline-none focus:border-forest"
        />
        <button type="submit" className="btn-lift btn-primary">
          Send it
        </button>
      </form>

      <p className="mt-3 text-xs leading-relaxed text-stone">
        Keep it on AfriLynq. Messages that move the conversation to WhatsApp
        or email are flagged for us to read, because that is where most
        marketplace fraud starts.
      </p>
    </div>
  );
}
