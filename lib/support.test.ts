import { answer, rank, CONFIDENT } from "@/lib/support";
import type { Audience } from "@/lib/faq";

let pass = 0, fail = 0;
function chk(what: string, ok: boolean, extra = "") {
  if (ok) { pass++; console.log("  ok    " + what); }
  else { fail++; console.log("  FAIL  " + what + (extra ? "  <- " + extra : "")); }
}

// Does the question reach the answer it should, and is it confident?
function expectAnswer(q: string, mustContain: string) {
  const r = answer(q);
  const got = r.kind === "answer" ? r.faq.a : `(${r.kind})`;
  chk(`"${q}"`, r.kind === "answer" && r.faq.a.includes(mustContain),
    got.slice(0, 70));
}

function expectAnswerAs(q: string, who: Audience, mustContain: string) {
  const r = answer(q, who);
  const got = r.kind === "answer" ? r.faq.a : `(${r.kind})`;
  chk(`"${q}" asked by ${who}`, r.kind === "answer" && r.faq.a.includes(mustContain),
    got.slice(0, 70));
}

function expectNotConfident(q: string) {
  const r = answer(q);
  chk(`"${q}" is not answered confidently`, r.kind !== "answer",
    r.kind === "answer" ? r.faq.q : "");
}

console.log("\n1. The questions people actually ask, in their own words");
// Not the FAQ wording. If it only works on the exact question text it is
// a lookup table with extra steps.
expectAnswer("how much do you charge me when I sell something", "7 percent");
{
  // Ambiguous on purpose: both the supplier 7 percent and the agent 10
  // percent fit. Guessing would quote the wrong number at somebody.
  const r = answer("whats your commission");
  chk("bare \"commission\" asks which rather than guessing", r.kind === "unsure", r.kind);
  expectAnswerAs("whats your commission", "farmers", "7 percent");
  expectAnswerAs("whats your commission", "agents", "10 percent");
}
expectAnswer("do you take a cut of my sales", "7 percent");
expectAnswer("is it free to sign up", "Nothing");
expectAnswer("any subscription fee", "Nothing");
expectAnswer("when will I receive my money", "cleared");
expectAnswer("how do I become a driver for you", "Delivery agent");
expectAnswer("I want to register as a haulier", "Delivery agent");
expectAnswer("my insurance certificate expired", "new certificate");
expectAnswer("why am I not getting any jobs", "new certificate");
expectAnswer("can I cancel my order", "accepted");
expectAnswer("I changed my mind about an order", "accepted");
expectAnswer("someone wants to pay me on whatsapp", "Report");
expectAnswer("buyer is asking for my number to deal direct", "Report");
expectAnswer("how do I get to the top of the page", "placements");
expectAnswer("too many emails from you", "notification settings");
expectAnswer("do you charge vat", "VAT applies");
expectAnswer("what documents do I need to be verified", "registration documents");
expectAnswer("what is the minimum order", "varies by product");

console.log("\n2. Off topic gets a person, not a guess");
// The important half. A support agent that answers everything is a
// support agent that answers wrongly.
expectNotConfident("what is the weather in Lagos");
expectNotConfident("who won the match last night");
expectNotConfident("write me a poem");
expectNotConfident("asdfgh");
expectNotConfident("");

console.log("\n3. Questions about us that we have not written an answer for");
// These must not be answered by stretching a nearby entry. Being wrong
// about a legal question is worse than being silent about it.
expectNotConfident("what is your company registration number");
expectNotConfident("can you sponsor my visa");
expectNotConfident("do you have an office in Kenya");

console.log("\n4. Nothing is ever invented");
// The structural guarantee, checked rather than asserted: every answer
// this can return is a string that exists in the knowledge base.
import { FAQS } from "@/lib/faq";
const known = new Set(FAQS.map((f) => f.a));
const probes = [
  "commission", "vat", "cancel", "insurance", "payout", "minimum",
  "promote", "notifications", "verification", "shipping", "scam",
  "how much", "is it free", "who do I buy from", "where is it from",
];
let invented = 0;
for (const p of probes) {
  const r = answer(p);
  if (r.kind === "answer" && !known.has(r.faq.a)) invented++;
}
chk("every answer returned is one AfriLynq wrote", invented === 0);

console.log("\n5. The threshold sits between the two groups");
const real = ["whats your commission", "can I cancel my order", "do you charge vat"]
  .map((q) => rank(q)[0]?.score ?? 0);
const noise = ["what is the weather in Lagos", "who won the match last night"]
  .map((q) => rank(q)[0]?.score ?? 0);
chk("real questions clear it", Math.min(...real) >= CONFIDENT,
  `lowest real = ${Math.min(...real).toFixed(2)}`);
chk("noise does not", Math.max(...noise) < CONFIDENT,
  `highest noise = ${Math.max(...noise).toFixed(2)}`);

// How much room is actually left between a real question and noise.
const allNoise = ["what is the weather in Lagos", "who won the match last night",
  "write me a poem", "what is your company registration number",
  "do you have an office in Kenya", "can you sponsor my visa",
  "what time do you close", "is Collins in the office"]
  .map((q) => rank(q)[0]?.score ?? 0);
console.log(`\n   headroom: noise tops out at ${Math.max(...allNoise).toFixed(2)}, threshold is ${CONFIDENT}`);

console.log(`\npass: ${pass}  fail: ${fail}\n`);
process.exit(fail > 0 ? 1 : 0);
