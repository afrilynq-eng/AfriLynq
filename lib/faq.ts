/**
 * Everything AfriLynq answers in its own words, in one place.
 *
 * This used to live as three separate arrays inside the three landing
 * pages. It was moved here for a reason worth recording: the support agent
 * answers from this file, and a support agent with its own copy of the
 * policy is a support agent that will eventually contradict the site.
 *
 * One file, one answer. If a fee changes, it changes here and the pages and
 * the agent change with it.
 *
 * A correction made when this was gathered up: for-farmers used to say
 * "AfriLynq does not take a cut of your sale price", while lib/fees.ts has
 * charged 7 percent of each completed sale all along, deducted before
 * payout, and the payout maths depends on it. The code is what actually
 * runs, so the answer below matches the code. Collins should confirm which
 * of the two he means, because one of them has been on the public site.
 */

import { SERVICE_CHARGE_PERCENT } from "@/lib/fees";

export type Audience = "farmers" | "retailers" | "shoppers" | "agents" | "all";

export interface Faq {
  q: string;
  a: string;
  /** Which landing pages show it. The agent reads all of them. */
  on: Audience[];
  /** Extra words a person might use that are not in the question itself. */
  also?: string[];
  /** Where to send someone who needs more than the answer. */
  link?: { href: string; label: string };
}

export const FAQS: Faq[] = [
  // --- Cost, on every audience, because it is the first thing asked ---
  {
    q: "What does it cost to register?",
    a: "Nothing. Registering, being listed and asking for a price are all free.",
    on: ["farmers", "retailers", "shoppers"],
    also: ["free", "sign up fee", "subscription", "membership", "price to join"],
  },
  {
    q: "Do you take a commission?",
    a: `AfriLynq charges a ${SERVICE_CHARGE_PERCENT} percent service charge on each completed sale, deducted from the payout rather than added to the buyer's price. Nothing is charged on enquiries, listings or quotations, and nothing is charged if a sale does not complete.`,
    on: ["farmers"],
    // Note what is absent: a bare "fee". It pulled "any subscription fee"
    // away from the free-to-register answer, which is the one that question
    // is actually about.
    also: ["cut", "percentage", "charge", "take", "commission",
      "how do you make money", "how much do you charge", "how much is the fee"],
  },

  // --- Verification ---
  {
    q: "What do I need for verification?",
    a: "Company registration documents from your country, evidence of a previous export shipment or the licences to make one, copies of any certificates you claim, and one named contact reachable by phone.",
    on: ["farmers"],
    also: ["documents", "paperwork", "verify", "approved", "requirements"],
  },
  {
    q: "How long does verification take?",
    a: "It depends on how quickly you can send the documents. We will tell you what is outstanding rather than leave you waiting.",
    on: ["farmers"],
    also: ["how long", "waiting", "pending", "still not verified"],
  },
  {
    q: "I have never exported before. Can I still list?",
    a: "Yes. Tell us on the form. We will be honest with you about what a first shipment involves before you commit to anything.",
    on: ["farmers"],
    also: ["first time", "new exporter", "no experience"],
  },

  // --- Buying ---
  {
    q: "How small an order can you handle?",
    a: "It varies by product. Dried spice starts around two tonnes, grain usually needs a full container. Each product page states its typical minimum.",
    on: ["retailers"],
    also: ["minimum order", "moq", "smallest", "how much do I have to buy"],
  },
  {
    q: "Is there really no minimum?",
    a: "There is no minimum set by AfriLynq. Each supplier decides what they are willing to sell, and some only trade by the container. We take your request to the ones who do not.",
    on: ["shoppers"],
    also: ["minimum", "small quantity", "one bag"],
  },
  {
    q: "Who am I actually buying from?",
    a: "The supplier. AfriLynq introduces you and holds the specification, but the contract of sale is between you and them, and we tell you exactly who they are.",
    on: ["retailers"],
    also: ["who is the seller", "contract", "middleman", "are you the seller"],
  },
  {
    q: "Can I buy for my restaurant or shop?",
    a: "Yes. Restaurants, takeaways, corner shops, market stalls and caterers all fit here. If you are buying to resell at volume, the retailer route may suit you better.",
    on: ["shoppers"],
    also: ["restaurant", "takeaway", "cafe", "shop", "catering"],
  },
  {
    q: "Where does the produce come from?",
    a: "Twenty seven African origins so far, and the list grows as suppliers are verified. Every product states which countries it can be sourced from.",
    on: ["shoppers"],
    also: ["origin", "which country", "sourced"],
  },
  {
    q: "How long does it take?",
    a: "It depends on the product and the season. We tell you the honest answer when we come back to you, including when the answer is that it is out of season.",
    on: ["shoppers"],
    also: ["how long", "lead time", "delivery time", "when will I get"],
  },
  {
    q: "How many suppliers will I hear from?",
    a: "We are early, and building the directory one verified company at a time. For some products that means two suppliers rather than twenty. We will tell you which, rather than stall.",
    on: ["retailers"],
    also: ["how many quotes", "responses"],
  },

  // --- Shipping ---
  {
    q: "Do you handle shipping?",
    a: "We work with established freight partners and can arrange it, or you can use your own. The incoterm is agreed as part of the quotation.",
    on: ["retailers"],
    also: ["freight", "shipping", "logistics", "incoterm", "who ships"],
  },

  // --- Delivery agents ---
  {
    q: "How do I register as a delivery agent?",
    a: "Sign up and choose Delivery agent as your account type, then fill in the carrier form: your company details, the depots you cover, and your insurance and licence documents. We check the documents before you appear to buyers.",
    on: ["agents"],
    also: ["carrier", "driver", "haulier", "transporter", "become an agent", "register as agent"],
    link: { href: "/delivery-agents", label: "Delivery agents" },
  },
  {
    q: "What does AfriLynq charge a delivery agent?",
    a: "10 percent commission on freight booked through the platform, deducted from the payout. There is no charge to register or to be listed.",
    on: ["agents"],
    also: ["commission", "agent commission", "carrier fee", "freight percentage"],
  },
  {
    q: "My insurance has expired. What happens?",
    a: "You stop being offered new freight until the new certificate is uploaded. Existing jobs are unaffected. Upload the renewal from your agent portal and we will look at it the same day where we can.",
    on: ["agents"],
    also: ["insurance", "expired", "certificate", "not getting jobs", "why am I hidden"],
  },

  // --- Money ---
  {
    q: "When do I get paid?",
    a: "After the buyer's payment has cleared and the order is marked delivered. The service charge is deducted before the payout, and the payout statement shows the gross, the charge and the net.",
    on: ["farmers"],
    also: ["payout", "payment", "paid", "receive", "remittance",
      "when do I get my money", "when money", "how soon paid"],
    link: { href: "/account/payouts", label: "Your payouts" },
  },
  {
    q: "Does AfriLynq charge VAT?",
    a: "VAT applies to AfriLynq's own fees, not to the goods. A customer in the United Kingdom is charged UK VAT on the fee. A business outside the United Kingdom is outside the scope of UK VAT, so no UK VAT is charged on their fee.",
    on: ["all"],
    also: ["vat", "tax", "invoice", "20 percent"],
  },

  // --- Cancelling ---
  {
    q: "Can I cancel an order?",
    a: "It depends how far along it is. Before a supplier has accepted, you can cancel outright. Once it has been accepted or paid, the request goes to us and the supplier. Once it has shipped, cancelling is not possible and it becomes a return or a dispute.",
    on: ["all"],
    also: ["cancel", "refund", "change my mind", "cancel order"],
    link: { href: "/refunds", label: "Cancellations and refunds" },
  },

  // --- Trust and safety ---
  {
    q: "Someone is asking me to deal outside the platform. What should I do?",
    a: "Report the message. Use the report link on the message itself. Deals taken off the platform lose the verification, the payment protection and any route to a dispute, and we would rather hear about it than not.",
    on: ["all"],
    also: ["whatsapp", "off platform", "scam", "report", "suspicious", "fraud"],
  },

  // --- Promotion ---
  {
    q: "How do I get my listing seen more?",
    a: "Paid placements put one listing at the top of the marketplace or a category for a set number of days. They are labelled as paid placements on the page. A placement moves a listing up; it does not make anyone buy.",
    on: ["farmers"],
    also: ["promote", "advertise", "featured", "boost", "top of the page", "placement"],
    link: { href: "/account/promote", label: "Promote a listing" },
  },

  // --- Notifications ---
  {
    q: "Can I turn notifications off?",
    a: "Yes. Your notification settings let you switch each kind on or off, pause everything for a period, and turn browser alerts on or off per device.",
    on: ["all"],
    also: ["notifications", "alerts", "emails", "stop emails", "too many emails", "push"],
    link: { href: "/account/notifications", label: "Notification settings" },
  },
];

/** The entries a landing page shows, in the shape its component expects. */
export function faqsFor(audience: Audience): { q: string; a: string }[] {
  return FAQS.filter((f) => f.on.includes(audience)).map((f) => ({
    q: f.q,
    a: f.a,
  }));
}
