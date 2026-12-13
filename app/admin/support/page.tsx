import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/supabase-server";
import { serviceClient } from "@/lib/supabase";
import AdminShell, { Panel } from "@/components/admin/Shell";
import { TableWrap, Th, Td, Empty } from "@/components/admin/Money";
import { clearQuestion } from "./actions";

export const dynamic = "force-dynamic";

/**
 * Questions the support agent could not answer.
 *
 * This is the queue that makes the support agent get better. Each row is
 * somebody who asked something AfriLynq has not written an answer for, in
 * their own words. Write the answer into lib/faq.ts and clear the row.
 *
 * It deliberately holds only the failures. A log of every question would
 * be a hundred rows of "what is your commission", which is answered, and
 * the three that matter would be lost in it.
 */

export default async function AdminSupportPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; refused?: string; show?: string }>;
}) {
  const admin = await requireAdmin();
  if (!admin) redirect("/admin/login");

  const sp = await searchParams;
  const showCleared = sp.show === "cleared";

  const supabase = serviceClient();

  let query = supabase
    .from("support_questions")
    .select("id, question, outcome, near, best_score, asking_as, created_at, handled_at, handled_note")
    .order("created_at", { ascending: false })
    .limit(200);

  query = showCleared
    ? query.not("handled_at", "is", null)
    : query.is("handled_at", null);

  const { data } = await query;
  const rows = (data as Record<string, unknown>[] | null) ?? [];

  // Repeats are the signal. One person asking about Irish shipping is a
  // one-off; nine people asking is a missing FAQ entry.
  const counts = new Map<string, number>();
  for (const r of rows) {
    const k = String(r.question).toLowerCase().trim();
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }

  return (
    <AdminShell
      admin={admin}
      title="Support questions"
      subtitle="What people asked that we have no answer for"
    >
      {sp.notice === "cleared" ? (
        <div className="mb-5 rounded-xl border border-[#2FA36B]/30 bg-[#2FA36B]/10 px-4 py-3 text-sm text-[#4CC98D]">
          Cleared.
        </div>
      ) : null}

      {sp.refused ? (
        <div className="mb-5 rounded-xl border border-[#C2453F]/30 bg-[#C2453F]/10 px-4 py-3 text-sm text-[#E58B85]">
          Refused: {sp.refused}
        </div>
      ) : null}

      <div className="mb-5 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm leading-relaxed text-white/60">
        The support agent answers from the written answers in the help pages
        and says plainly when none of them fit. These are the ones that did
        not fit. Writing an answer for a question here is what makes the
        agent better; nothing else does.{" "}
        <span className="text-white/80">
          &quot;Nearly said&quot; shows what it almost answered, which is
          worth reading before you write anything: if it was close, the
          entry may just need another phrasing added rather than a new
          answer.
        </span>
      </div>

      <div className="mb-5 flex gap-2">
        <a
          href="/admin/support"
          className={`rounded-lg px-3 py-1.5 text-sm transition ${
            showCleared
              ? "border border-white/15 text-white/60 hover:text-white"
              : "bg-gold text-[#1a1203]"
          }`}
        >
          Open
        </a>
        <a
          href="/admin/support?show=cleared"
          className={`rounded-lg px-3 py-1.5 text-sm transition ${
            showCleared
              ? "bg-gold text-[#1a1203]"
              : "border border-white/15 text-white/60 hover:text-white"
          }`}
        >
          Cleared
        </a>
      </div>

      <Panel title={showCleared ? "Cleared" : `Open (${rows.length})`}>
        {rows.length === 0 ? (
          <Empty>
            {showCleared
              ? "Nothing has been cleared yet."
              : "Nothing waiting. Every question asked so far had an answer."}
          </Empty>
        ) : (
          <TableWrap>
            <thead>
              <tr>
                <Th>Asked</Th>
                <Th>Nearly said</Th>
                <Th>Who</Th>
                <Th>When</Th>
                {!showCleared ? <Th>{""}</Th> : <Th>Note</Th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const repeats = counts.get(String(r.question).toLowerCase().trim()) ?? 1;
                const near = (r.near as string[] | null) ?? [];

                return (
                  <tr key={String(r.id)}>
                    <Td>
                      <span className="text-white">{String(r.question)}</span>
                      {repeats > 1 ? (
                        <span className="ml-2 rounded-full bg-gold/15 px-2 py-0.5 text-[0.7rem] text-gold">
                          asked {repeats} times
                        </span>
                      ) : null}
                      {r.outcome === "handoff" ? (
                        <span className="ml-2 text-[0.7rem] text-white/40">
                          nothing close
                        </span>
                      ) : null}
                    </Td>
                    <Td muted>
                      {near.length > 0 ? (
                        <>
                          {near.join(" / ")}
                          {r.best_score ? (
                            <span className="ml-1 text-white/30">
                              ({Number(r.best_score).toFixed(2)})
                            </span>
                          ) : null}
                        </>
                      ) : (
                        "-"
                      )}
                    </Td>
                    <Td muted>{r.asking_as ? String(r.asking_as) : "signed out"}</Td>
                    <Td muted>{String(r.created_at).slice(0, 10)}</Td>
                    <Td>
                      {showCleared ? (
                        <span className="text-white/50">
                          {r.handled_note ? String(r.handled_note) : "-"}
                        </span>
                      ) : (
                        <form action={clearQuestion}>
                          <input type="hidden" name="question_id" value={String(r.id)} />
                          <input
                            name="note"
                            placeholder="What you did about it"
                            className="mr-2 w-44 rounded-lg border border-white/15 bg-[#0a1410] px-2 py-1 text-xs text-white placeholder:text-white/25"
                          />
                          <button
                            type="submit"
                            className="rounded-lg border border-white/15 px-2.5 py-1 text-xs text-white/70 transition hover:border-gold hover:text-gold"
                          >
                            Clear
                          </button>
                        </form>
                      )}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </TableWrap>
        )}
      </Panel>
    </AdminShell>
  );
}
