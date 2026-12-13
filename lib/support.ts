/**
 * The support agent's retrieval.
 *
 * The design decision worth stating: this answers from AfriLynq's own
 * written answers, word for word, and never composes a new one.
 *
 * A support agent for a marketplace is quoting policy on money, on
 * cancellations and on who is liable for a container of ginger. A model
 * that paraphrases "7 percent deducted from the payout" into "around 7
 * percent, usually" has created a commercial dispute. So the retrieval
 * picks which written answer applies; it does not write the answer.
 *
 * That also makes the first tier free and offline. No key, no quota, no
 * provider to go down on a Saturday, and nothing to pay for.
 *
 * An optional second tier (lib/support-llm.ts) rewords a retrieved answer
 * when a question is phrased oddly. It is strictly grounded in what was
 * retrieved and it is off unless a key is set, so nothing here depends on
 * it being configured before Christmas.
 */

import { FAQS, type Audience, type Faq } from "@/lib/faq";

/**
 * Words carrying no signal. Deliberately short: a stop list that strips
 * "how" and "much" would lose "how much does it cost", which is the most
 * asked question on the site.
 */
const NOISE = new Set([
  "a", "an", "the", "is", "are", "was", "were", "be", "been", "am",
  "i", "me", "my", "you", "your", "we", "our", "it", "its", "they",
  "to", "of", "in", "on", "at", "for", "with", "and", "or", "but",
  "do", "does", "did", "can", "could", "will", "would", "should",
  "this", "that", "these", "those", "there", "here", "if", "so",
  "please", "hi", "hello", "hey", "thanks", "thank",
  // These carry no subject at all, and "what" was the cause of "what is
  // the weather in Lagos" matching the delivery agent commission. Note
  // what is NOT here: "get" was tried and taken out again, because it is
  // load bearing in "when do I get paid".
  "what", "have", "has", "had",
]);

function tokens(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 1 && !NOISE.has(t));
}

/**
 * Light stemming, enough to join the forms a person actually types.
 * Not a real stemmer: a real one would need a dictionary, and the gain
 * over this on a 20 entry knowledge base is nothing.
 */
function stem(t: string): string {
  let w = t;

  if (w.length > 4 && w.endsWith("ies")) w = w.slice(0, -3) + "y";
  else if (w.length > 4 && w.endsWith("ing")) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith("ed")) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith("es")) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) w = w.slice(0, -1);

  // "getting" -> "gett" -> "get". Without this, "when do I get paid" and
  // "I am not getting paid" are two different words.
  if (w.length > 3 && /([bdfglmnprt])\1$/.test(w)) w = w.slice(0, -1);

  // "change" -> "chang", so it meets "changed" -> "chang".
  if (w.length > 3 && w.endsWith("e")) w = w.slice(0, -1);

  return w;
}

interface Indexed {
  faq: Faq;
  /** Question words, weighted second. */
  q: Set<string>;
  /** Single word hints, matched as words. */
  cues: Set<string>;
  /**
   * Multi word hints, each kept whole as the set of words it needs.
   *
   * Two mistakes are being avoided here at once. Shredding them into
   * single words put "what" into the highest weighted bucket, and "what is
   * the weather in Lagos" came back with the delivery agent commission.
   * Matching them as contiguous substrings instead went too far the other
   * way: "why am I not getting any jobs" no longer met "not getting jobs",
   * because of the "any" in the middle.
   *
   * Requiring every word, in any order, is specific enough to keep the
   * weather out and loose enough to survive how people type.
   */
  phrases: string[][];
  /** The answer body, weighted lowest. */
  a: Set<string>;
}

const INDEX: Indexed[] = FAQS.map((faq) => {
  const hints = faq.also ?? [];
  const single = hints.filter((h) => tokens(h).length === 1);
  const multi = hints.filter((h) => tokens(h).length > 1);

  return {
    faq,
    q: new Set(tokens(faq.q).map(stem)),
    cues: new Set(single.flatMap((h) => tokens(h)).map(stem)),
    phrases: multi.map((h) => [...new Set(tokens(h).map(stem))]),
    a: new Set(tokens(faq.a).map(stem)),
  };
});

export interface Match {
  faq: Faq;
  score: number;
}

/**
 * How well each written answer fits the question.
 *
 * Weights: a hint phrase the person actually said counts most, because
 * those were written for exactly this job. Single word cues and the
 * question's own wording next. The answer body last, and only slightly,
 * because a long answer would otherwise win on volume alone.
 *
 * `asking` is who is asking, when we know. A signed in delivery agent and
 * a signed in supplier asking "what is your commission" want two different
 * numbers, and the account already says which they are. Without it the
 * two tie and the caller is told to ask.
 */
export function rank(question: string, asking?: Audience): Match[] {
  const asked = [...new Set(tokens(question).map(stem))];
  if (asked.length === 0) return [];

  const said = new Set(asked);

  const scored = INDEX.map(({ faq, q, cues, phrases, a }) => {
    let score = 0;

    // Phrases first: the strongest signal there is, and they only count
    // when every word of the hint was genuinely said.
    for (const p of phrases) {
      if (p.every((w) => said.has(w))) score += 4;
    }

    for (const t of asked) {
      if (cues.has(t)) score += 3;
      else if (q.has(t)) score += 2;
      else if (a.has(t)) score += 0.5;
    }

    // Divided by the question's length so a long rambling message is not
    // scored higher than a short one just for containing more words.
    score = score / Math.sqrt(asked.length);

    // Who is asking breaks a tie rather than deciding the answer. A
    // supplier's question still reaches an agent's answer if that is the
    // only thing it matches; it just loses a tie against its own.
    if (asking && score > 0) {
      if (faq.on.includes(asking)) score *= 1.35;
      else if (!faq.on.includes("all")) score *= 0.75;
    }

    return { faq, score };
  });

  return scored.filter((m) => m.score > 0).sort((x, y) => y.score - x.score);
}

export const CONFIDENT = 1.4;

export type Reply =
  | { kind: "answer"; faq: Faq; others: Faq[] }
  | { kind: "unsure"; near: Faq[] }
  | { kind: "handoff" };

/**
 * What to say back.
 *
 * Three outcomes and no fourth. Either a written answer fits, or some are
 * close enough to offer as choices, or nobody here knows and it goes to a
 * person. There is no path on which this invents a policy.
 */
export function answer(question: string, asking?: Audience): Reply {
  const ranked = rank(question, asking);

  if (ranked.length === 0) return { kind: "handoff" };

  const best = ranked[0];
  const second = ranked[1];

  // Two answers fitting almost equally well is not a reason to pick one.
  // "What is your commission" matches both the supplier's 7 percent and
  // the delivery agent's 10 percent, and guessing between them quotes the
  // wrong number at somebody about money. Asking which costs one click.
  const tied = second && second.score >= best.score * 0.9;

  if (best.score >= CONFIDENT && !tied) {
    return {
      kind: "answer",
      faq: best.faq,
      // Offered underneath, but only when they are genuinely close. A
      // list of five vaguely related questions is worse than none.
      others: ranked
        .slice(1, 3)
        .filter((m) => m.score >= best.score * 0.6)
        .map((m) => m.faq),
    };
  }

  const near = ranked
    .slice(0, 3)
    .filter((m) => m.score >= best.score * 0.5)
    .map((m) => m.faq);

  return near.length > 0 ? { kind: "unsure", near } : { kind: "handoff" };
}

/** What a person is told when nothing here covers it. */
export const HANDOFF =
  "I do not have an answer for that one, and I would rather say so than " +
  "guess at it. Send it to the team and a person will come back to you.";
