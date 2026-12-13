/**
 * The optional second tier: a free model used as a classifier.
 *
 * The important design decision, and the reason this is safe to switch on:
 *
 *   The model never writes an answer. It is shown the list of questions
 *   AfriLynq has written answers for and asked which one the person means,
 *   or "none". It returns a number. The text that reaches the person is
 *   still AfriLynq's own answer, word for word.
 *
 * So there is no hallucination surface. The worst a bad model can do is
 * pick the wrong entry or say none, which is the same failure the keyword
 * retrieval already has, not a new category of failure. A model asked to
 * write the answer could invent a refund policy; this one cannot.
 *
 * What it buys: the keyword retrieval is good but literal. It handles
 * "whats your commission" and "when do I get paid". It is weaker on
 * "I sold a bag of ginger last week and nothing has landed in my account",
 * which is the same question with none of the same words.
 *
 * Which provider, and why Groq:
 *
 *   Groq      free tier, no card required, and it does not train on the
 *             data sent to it. For customer support traffic, which carries
 *             real people's orders and complaints, that last point decides
 *             it.
 *   Gemini    also free with no card, but the free tier trains on the data
 *             for users outside the EEA, Switzerland and the UK. AfriLynq's
 *             suppliers are in Africa, so that is most of the traffic.
 *             Ruled out for support, whatever the quality.
 *   Cloudflare Workers AI, free allowance, a reasonable third option.
 *
 * This is OFF unless SUPPORT_LLM_KEY is set. Nothing in the support agent
 * depends on it: with no key, tier one answers on its own, which is how it
 * ships. Turning it on is a key in Vercel and a redeploy, no code change.
 */

import { FAQS } from "@/lib/faq";

const ENDPOINT =
  process.env.SUPPORT_LLM_URL ?? "https://api.groq.com/openai/v1/chat/completions";
const MODEL = process.env.SUPPORT_LLM_MODEL ?? "llama-3.3-70b-versatile";

export function llmConfigured(): boolean {
  return Boolean(process.env.SUPPORT_LLM_KEY);
}

/**
 * The numbered list of questions, built once. Only the questions go in,
 * not the answers: the model is choosing, not reading them out, and a
 * shorter prompt is a faster and cheaper one.
 */
const MENU = FAQS.map((f, i) => `${i}. ${f.q}`).join("\n");

const SYSTEM = [
  "You match a customer's question to one entry in a fixed list.",
  "Reply with the number of the single best entry, and nothing else.",
  "Reply with -1 if no entry covers what they asked.",
  "Do not answer the question. Do not explain. Do not add any words.",
  "Prefer -1 over a weak match: a wrong entry is worse than none.",
].join(" ");

/**
 * Which entry the model thinks is meant, or null.
 *
 * Null covers every failure: no key, provider down, rate limited, a reply
 * that is not a number, a number out of range. All of them mean the same
 * thing here, which is that tier one's answer stands.
 */
export async function classify(question: string): Promise<number | null> {
  const key = process.env.SUPPORT_LLM_KEY;
  if (!key) return null;

  try {
    // A support box must not hang on somebody else's outage.
    const stop = AbortSignal.timeout(4000);

    const res = await fetch(ENDPOINT, {
      method: "POST",
      signal: stop,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model: MODEL,
        temperature: 0,
        max_tokens: 6,
        messages: [
          { role: "system", content: SYSTEM },
          {
            role: "user",
            content: `List:\n${MENU}\n\nCustomer asked: ${question}\n\nNumber:`,
          },
        ],
      }),
    });

    if (!res.ok) {
      console.error("[support-llm] provider returned", res.status);
      return null;
    }

    const data = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };

    const raw = data.choices?.[0]?.message?.content ?? "";

    // Parsed strictly. Anything that is not a plain number in range is
    // treated as no answer, which is the safe direction.
    const n = Number.parseInt(raw.trim().match(/-?\d+/)?.[0] ?? "", 10);

    if (!Number.isInteger(n)) return null;
    if (n < 0 || n >= FAQS.length) return null;

    return n;
  } catch (e) {
    console.error("[support-llm] call failed:", e);
    return null;
  }
}
