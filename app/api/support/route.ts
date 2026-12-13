import { NextResponse } from "next/server";
import { sessionClient, isConfigured } from "@/lib/supabase-server";
import { answer, rank, HANDOFF } from "@/lib/support";
import { FAQS, type Audience } from "@/lib/faq";
import { classify, llmConfigured } from "@/lib/support-llm";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The support agent.
 *
 * Retrieval runs here rather than in the browser for two reasons. The
 * knowledge base stays server side, so the answers can be changed without
 * shipping a new bundle. And the questions it cannot answer get recorded,
 * which is the part that actually improves the thing: the FAQ gets written
 * from what people ask rather than from what somebody imagined they would.
 *
 * No external call, no API key, no quota, nothing to pay for. A question
 * is matched against AfriLynq's own written answers and one of them is
 * returned word for word, or nobody here knows and it goes to a person.
 */

/** Per instance, per minute. Crude, and enough for a text box. */
const seen = new Map<string, { n: number; until: number }>();
const LIMIT = 20;

function tooMany(key: string): boolean {
  const now = Date.now();
  const hit = seen.get(key);

  if (!hit || hit.until < now) {
    seen.set(key, { n: 1, until: now + 60_000 });
    // Swept here rather than on a timer, so nothing is holding the process
    // open and the map cannot grow without bound.
    if (seen.size > 5000) {
      for (const [k, v] of seen) if (v.until < now) seen.delete(k);
    }
    return false;
  }

  hit.n += 1;
  return hit.n > LIMIT;
}

/**
 * Which kind of account is asking.
 *
 * It decides a tie rather than the answer. A delivery agent and a supplier
 * asking "what is your commission" want two different numbers, and the
 * account already says which they are, so there is no reason to guess.
 */
async function askingAs(): Promise<Audience | undefined> {
  if (!isConfigured()) return undefined;

  try {
    const supabase = await sessionClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return undefined;

    const { data } = await supabase
      .from("profiles")
      .select("account_type")
      .eq("id", user.id)
      .maybeSingle();

    const t = (data as { account_type?: string } | null)?.account_type;
    if (t === "carrier") return "agents";
    if (t === "supplier") return "farmers";
    if (t === "buyer") return "retailers";
    if (t === "shopper") return "shoppers";
    return undefined;
  } catch {
    return undefined;
  }
}

export async function POST(request: Request) {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";

  if (tooMany(ip)) {
    return NextResponse.json(
      { error: "Too many questions at once. Give it a minute." },
      { status: 429 }
    );
  }

  let question = "";
  try {
    const body = (await request.json()) as { question?: unknown };
    question = typeof body.question === "string" ? body.question.trim() : "";
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }

  if (!question) {
    return NextResponse.json({ error: "Ask something" }, { status: 400 });
  }

  if (question.length > 2000) {
    question = question.slice(0, 2000);
  }

  const who = await askingAs();
  let reply = answer(question, who);
  const best = rank(question, who)[0]?.score ?? 0;

  /*
    Tier two, only when tier one did not find a confident answer, and only
    when a key is set. It is a classifier: it returns the number of one of
    AfriLynq's own entries, so the text a person reads is still AfriLynq's
    own words. It can turn a miss into an answer; it cannot invent one.

    Tier one's confident answers are left alone deliberately. They are
    right, they are free, and they are instant, so there is nothing to gain
    from asking a model to second guess them.
  */
  if (reply.kind !== "answer" && llmConfigured()) {
    const picked = await classify(question);
    if (picked !== null) {
      reply = { kind: "answer", faq: FAQS[picked], others: [] };
    }
  }

  // Recorded so the gaps can be filled. Only the ones it could not answer:
  // logging every question would bury the signal under a hundred rows of
  // a question that is already answered.
  if (reply.kind !== "answer" && isConfigured()) {
    try {
      const supabase = await sessionClient();
      await supabase.rpc("log_support_question", {
        p_question: question,
        p_outcome: reply.kind,
        p_near: reply.kind === "unsure" ? reply.near.map((f) => f.q) : [],
        p_best_score: Number(best.toFixed(3)),
        p_asking_as: who ?? null,
      });
    } catch (e) {
      // Never the reason a person gets no reply.
      console.error("[support] could not record the question:", e);
    }
  }

  if (reply.kind === "answer") {
    return NextResponse.json({
      kind: "answer",
      question: reply.faq.q,
      answer: reply.faq.a,
      link: reply.faq.link ?? null,
      others: reply.others.map((f) => f.q),
    });
  }

  if (reply.kind === "unsure") {
    return NextResponse.json({
      kind: "unsure",
      text: "I am not certain which of these you mean. Pick the closest one, or send it to the team.",
      options: reply.near.map((f) => ({ q: f.q, a: f.a, link: f.link ?? null })),
    });
  }

  return NextResponse.json({ kind: "handoff", text: HANDOFF });
}
