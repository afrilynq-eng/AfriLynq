import { redirect } from "next/navigation";
import CarrierShell, { Card, inputClass, buttonClass } from "@/components/carrier/Shell";
import { currentAgent, myRegistration } from "@/lib/delivery-agents";
import { threadMessages } from "@/lib/agent-messages";
import { sendReply } from "../actions";

export const dynamic = "force-dynamic";

/**
 * One conversation.
 *
 * Read through thread_messages, which is what replaces a message an
 * administrator has withheld with a notice, while still showing the sender
 * their own words. Hiding somebody's own message from them would be
 * baffling, and they already know what they wrote.
 */
export default async function CarrierThreadPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { id } = await params;
  const { error } = await searchParams;

  const agent = await currentAgent();
  if (!agent) redirect("/carrier/login");

  const registration = await myRegistration();
  if (!registration) redirect("/carrier/login");

  const messages = await threadMessages(id);

  return (
    <CarrierShell
      account={{
        carrierId: agent.carrierId,
        carrierName: registration.name,
        userId: agent.userId,
        email: agent.email,
        roleTitle: agent.roleTitle,
      }}
      title="Conversation"
      back={{ href: "/carrier/messages", label: "Back to messages" }}
    >
      {error === "refused" && (
        <p className="mt-6 rounded-lg border-l-4 border-[#C2453F] bg-[#C2453F]/5 px-4 py-3 text-[13px] text-ink">
          That reply did not send. If this conversation has been closed, it
          cannot be added to.
        </p>
      )}
      {error === "empty" && (
        <p className="mt-6 rounded-lg border-l-4 border-gold bg-gold/8 px-4 py-3 text-[13px] text-ink">
          Write something first.
        </p>
      )}

      <Card title="Messages">
        {messages.length === 0 ? (
          <p className="px-6 py-5 text-[13px] text-stone">
            Nothing to show. This conversation may not be one you are part of.
          </p>
        ) : (
          <ul className="divide-y divide-sand-deep">
            {messages.map((m) => (
              <li key={m.id} className="px-6 py-4">
                <div className="flex flex-wrap items-baseline gap-2">
                  <span className="text-[12px] font-extrabold uppercase tracking-[0.1em] text-stone">
                    {m.mine ? "You" : "Them"}
                  </span>
                  <span className="text-[11.5px] text-stone">
                    {m.created_at.slice(0, 16).replace("T", " ")}
                  </span>
                  {m.withheld && (
                    <span className="rounded-full bg-[#C2453F]/10 px-2 py-0.5 text-[11px] font-bold text-[#C2453F]">
                      withheld
                    </span>
                  )}
                </div>
                <p className="mt-1.5 text-[13.5px] leading-relaxed whitespace-pre-wrap text-ink">
                  {m.body}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card
        title="Reply"
        note="Keep it on AfriLynq. Moving a conversation to WhatsApp or email loses the record, and the record is what settles a dispute."
      >
        <form action={sendReply} className="px-6 py-5">
          <input type="hidden" name="thread_id" value={id} />
          <textarea
            name="body"
            rows={4}
            required
            maxLength={4000}
            placeholder="Your reply"
            className={inputClass}
          />
          <button type="submit" className={`${buttonClass} mt-3`}>
            Send
          </button>
        </form>
      </Card>
    </CarrierShell>
  );
}
