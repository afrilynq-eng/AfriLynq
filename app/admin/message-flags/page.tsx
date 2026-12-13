import { redirect } from "next/navigation";

import { requireAdmin } from "@/lib/supabase-server";
import { serviceClient } from "@/lib/supabase";
import AdminShell, { Panel } from "@/components/admin/Shell";
import { TableWrap, Th, Td, Empty } from "@/components/admin/Money";
import { decide } from "./actions";

export const dynamic = "force-dynamic";

/**
 * Messages somebody, or the system, thinks need looking at.
 *
 * The queue sorts by what is waiting rather than by date, and the system's
 * own flags sit alongside the ones traders raised. Most of the automatic
 * ones will be fine: a driver's number at a depot gate reads exactly like
 * a contact swap and is not one. Dismissing them is the normal case, not a
 * failure of the detector.
 *
 * What is worth acting on is a pattern: the same supplier handing out an
 * email on every enquiry. One message is rarely the story.
 */

const NOTICE: Record<string, { text: string; tone: string }> = {
  upheld: {
    text: "Upheld. If you withheld it, the other party now sees a note in its place and the sender still sees what they wrote.",
    tone: "border-[#2FA36B]/30 bg-[#2FA36B]/10 text-[#4CC98D]",
  },
  dismissed: {
    text: "Dismissed. Nothing changes in the thread.",
    tone: "border-gold/30 bg-gold/10 text-gold",
  },
  needreason: {
    text: "Upholding needs a note. It is the record of why a message was acted on.",
    tone: "border-[#C2453F]/30 bg-[#C2453F]/10 text-[#E58B85]",
  },
  unknown: {
    text: "That decision was not recognised.",
    tone: "border-[#C2453F]/30 bg-[#C2453F]/10 text-[#E58B85]",
  },
};

const REASON: Record<string, string> = {
  off_platform: "Taking it off AfriLynq",
  fraud: "Possible scam",
  abuse: "Abusive",
  spam: "Spam",
  other: "Something else",
};

const STATE: Record<string, { label: string; cls: string; rank: number }> = {
  open: { label: "Waiting on you", cls: "bg-gold/15 text-gold", rank: 0 },
  upheld: { label: "Upheld", cls: "bg-[#C2453F]/15 text-[#E58B85]", rank: 1 },
  dismissed: { label: "Dismissed", cls: "bg-white/10 text-white/60", rank: 2 },
};

interface Row {
  id: string;
  message_id: string;
  thread_id: string;
  raised_by_system: boolean;
  reason: string;
  note: string | null;
  status: string;
  withheld: boolean;
  decision_note: string | null;
  created_at: string;
  messages: { body: string; sender_id: string } | { body: string; sender_id: string }[] | null;
}

const one = <T,>(v: T | T[] | null): T | null =>
  Array.isArray(v) ? (v[0] ?? null) : v;

export default async function AdminMessageFlagsPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; refused?: string }>;
}) {
  const admin = await requireAdmin();
  if (!admin) redirect("/admin/login");

  const { notice, refused } = await searchParams;
  const svc = serviceClient();

  const { data } = await svc
    .from("message_flags")
    .select(
      "id, message_id, thread_id, raised_by_system, reason, note, status, " +
        "withheld, decision_note, created_at, messages ( body, sender_id )"
    )
    .order("created_at", { ascending: false })
    .limit(200);

  const rows = ((data as unknown as Row[]) ?? [])
    .slice()
    .sort(
      (a, b) =>
        (STATE[a.status]?.rank ?? 9) - (STATE[b.status]?.rank ?? 9) ||
        b.created_at.localeCompare(a.created_at)
    );

  const waiting = rows.filter((r) => r.status === "open").length;
  const auto = rows.filter((r) => r.status === "open" && r.raised_by_system).length;
  const message = notice ? NOTICE[notice] : undefined;

  return (
    <AdminShell
      admin={admin}
      title="Reported messages"
      subtitle="What traders reported, and what the system spotted"
    >
      {message && (
        <p className={`mb-5 rounded-lg border px-4 py-3 text-sm ${message.tone}`}>
          {message.text}
        </p>
      )}
      {refused && (
        <p className="mb-5 rounded-lg border border-[#C2453F]/30 bg-[#C2453F]/10 px-4 py-3 text-sm text-[#E58B85]">
          {refused}
        </p>
      )}

      {auto > 0 && (
        <p className="mb-5 rounded-lg border border-white/10 bg-white/[0.03] px-4 py-3 text-sm leading-relaxed text-white/60">
          {auto} of the {waiting} waiting {auto === 1 ? "was" : "were"} raised
          automatically because the message looks like contact details being
          handed over. Most will be fine: a driver&rsquo;s number at a depot
          gate reads the same way. Worth acting on is the pattern, not the
          single message.
        </p>
      )}

      <Panel
        title={waiting === 0 ? "Reports" : `Reports . ${waiting} waiting on you`}
      >
        {rows.length === 0 ? (
          <Empty>
            Nothing reported. Traders report a message from the thread, and
            the system raises one when a message looks like contact details
            being passed.
          </Empty>
        ) : (
          <TableWrap>
            <thead>
              <tr>
                <Th>Raised by</Th>
                <Th>Why</Th>
                <Th>The message</Th>
                <Th>State</Th>
                <Th>Decide</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const msg = one(r.messages);
                const state = STATE[r.status] ?? STATE.dismissed;
                const open = r.status === "open";

                return (
                  <tr key={r.id}>
                    <Td>
                      {r.raised_by_system ? (
                        <span className="text-white/60">Automatic</span>
                      ) : (
                        <span className="text-white">A trader</span>
                      )}
                      {/* No admin thread viewer exists yet, so the body
                          below is the context. A link to a page that is
                          not there is worse than no link. */}
                      <span className="block font-mono text-[0.68rem] text-white/30">
                        {r.thread_id.slice(0, 8)}
                      </span>
                    </Td>
                    <Td>
                      {REASON[r.reason] ?? r.reason}
                      {r.note && (
                        <span className="mt-1 block max-w-[14rem] text-[0.72rem] text-white/40">
                          {r.note}
                        </span>
                      )}
                    </Td>
                    <Td>
                      <span className="block max-w-[22rem] text-white/80">
                        {msg?.body ?? "The message is no longer there."}
                      </span>
                    </Td>
                    <Td>
                      <span
                        className={`inline-block rounded-full px-2.5 py-1 text-[0.68rem] font-semibold ${state.cls}`}
                      >
                        {state.label}
                      </span>
                      {r.withheld && (
                        <span className="mt-1 block text-[0.72rem] text-[#E58B85]">
                          Withheld from the other party
                        </span>
                      )}
                      {r.decision_note && (
                        <span className="mt-1 block max-w-[14rem] text-[0.7rem] text-white/40">
                          {r.decision_note}
                        </span>
                      )}
                    </Td>
                    <Td>
                      {open ? (
                        <form action={decide} className="space-y-2">
                          <input type="hidden" name="flag_id" value={r.id} />

                          <input
                            name="note"
                            placeholder="Why, for the record"
                            aria-label="Why, for the record"
                            className="w-full rounded border border-white/10 bg-white/[0.04] px-2 py-1.5 text-[0.75rem] text-white outline-none focus:border-gold"
                          />

                          <label className="flex cursor-pointer items-center gap-2 text-[0.72rem] text-white/70">
                            <input
                              type="checkbox"
                              name="withhold"
                              className="h-3.5 w-3.5 accent-[#C2453F]"
                            />
                            Withhold it from the other party
                          </label>

                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="submit"
                              name="decision"
                              value="upheld"
                              className="rounded border border-[#C2453F]/40 px-2.5 py-1.5 text-[0.72rem] font-bold text-[#E58B85] hover:bg-[#C2453F]/10"
                            >
                              Uphold
                            </button>
                            <button
                              type="submit"
                              name="decision"
                              value="dismissed"
                              className="rounded border border-white/15 px-2.5 py-1.5 text-[0.72rem] font-bold text-white/80 hover:bg-white/5"
                            >
                              Nothing wrong with it
                            </button>
                          </div>
                        </form>
                      ) : (
                        <span className="text-[0.72rem] text-white/35">
                          Decided
                        </span>
                      )}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </TableWrap>
        )}
      </Panel>

      <p className="mt-5 text-[0.78rem] leading-relaxed text-white/40">
        Withholding replaces the message for the other party and leaves it
        intact for whoever wrote it. The message itself is never altered or
        deleted, by anybody, including from here: that is what makes the
        thread worth anything the first time somebody says they never wrote
        something.
      </p>
    </AdminShell>
  );
}
