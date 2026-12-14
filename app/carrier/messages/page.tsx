import Link from "next/link";
import { redirect } from "next/navigation";
import CarrierShell, { Card } from "@/components/carrier/Shell";
import { currentAgent, myRegistration } from "@/lib/delivery-agents";
import { myAgentThreads } from "@/lib/agent-messages";

export const dynamic = "force-dynamic";

/**
 * An agent's inbox.
 *
 * Buyers and shoppers can now ask an agent a question directly, which was
 * promised at the November meeting and had no implementation at all. This
 * is the agent's end of it.
 */
export default async function CarrierMessagesPage() {
  const agent = await currentAgent();
  if (!agent) redirect("/carrier/login");

  const registration = await myRegistration();
  if (!registration) redirect("/carrier/login");

  const threads = await myAgentThreads();

  return (
    <CarrierShell
      account={{
        carrierId: agent.carrierId,
        carrierName: registration.name,
        userId: agent.userId,
        email: agent.email,
        roleTitle: agent.roleTitle,
      }}
      title="Messages"
      intro="Questions from buyers and shoppers about collections and routes. Anything about a job already assigned to you stays on the job."
      back={{ href: "/carrier", label: "Back to your jobs" }}
    >
      {threads.length === 0 ? (
        <Card title="Nothing yet">
          <p className="px-6 py-5 text-[13px] leading-relaxed text-ink-soft">
            Nobody has asked you anything yet. Enquiries arrive here when
            somebody reads your public profile and asks a question. You appear
            on the public directory while your registration is approved and
            your insurance is current.
          </p>
        </Card>
      ) : (
        <Card title="Conversations" count={String(threads.length)}>
          <ul className="divide-y divide-sand-deep">
            {threads.map((t) => (
              <li key={t.id}>
                <Link
                  href={`/carrier/messages/${t.id}`}
                  className="flex flex-wrap items-center gap-x-4 gap-y-1 px-6 py-4 transition hover:bg-sand"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-[13.5px] font-bold text-ink">
                      {t.asker}
                      {t.unread > 0 && (
                        <span className="ml-2 rounded-full bg-gold/20 px-2 py-0.5 text-[11px] font-extrabold text-gold-deep">
                          {t.unread} new
                        </span>
                      )}
                    </p>
                    <p className="mt-0.5 truncate text-[12.5px] text-stone">
                      {t.subject ?? "No subject"}
                    </p>
                  </div>
                  <span className="text-[11.5px] text-stone">
                    {t.last_message_at ? t.last_message_at.slice(0, 10) : ""}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </CarrierShell>
  );
}
