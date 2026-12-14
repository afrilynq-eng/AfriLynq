/**
 * The delivery agent types, labels and pure functions.
 *
 * Separate from lib/delivery-agents.ts because that file reaches for
 * next/headers through the Supabase server client, and a client component
 * that wants nothing more than the list of document kinds would drag the
 * whole server module into the browser bundle. Next refuses to build it, and
 * it is right to: the two things belong apart.
 *
 * Nothing here touches the network or the session. Anything that does lives
 * in lib/delivery-agents.ts, which re-exports all of this so server code can
 * carry on importing from one place.
 */

/* ------------------------------------------------------------------
   What the public sees
   ------------------------------------------------------------------ */

export interface PublicAgent {
  id: string;
  slug: string | null;
  name: string;
  summary: string | null;
  logo_path: string | null;
  country_code: string | null;
  trading_since: number | null;
  modes: string[];
  chilled: boolean;
  will_not_carry: string | null;
  collection_notice_hours: number | null;
  transit_days_min: number | null;
  transit_days_max: number | null;
  origin_countries: string[] | null;
  destination_countries: string[] | null;
  trading_conditions: string | null;
  insurer: string | null;
  liability_limit_minor: number | null;
  goods_in_transit_minor: number | null;
  insurance_currency: string | null;
  has_freight_council: boolean;
  has_customs_licence: boolean;
  has_air_freight: boolean;
  trade_body: string | null;
  verified_at: string | null;
}

export interface PublicDepot {
  id: string;
  carrier_id: string;
  label: string | null;
  city: string | null;
  country_code: string | null;
  latitude: number | null;
  longitude: number | null;
}

export interface AgentRecord {
  carrier_id: string;
  jobs_delivered: number;
  jobs_live: number;
  delivered_on_time: number;
}

export interface AgentAccount {
  carrierId: string;
  userId: string;
  email: string | null;
  roleTitle: string | null;
}

/** Every field of a registration, as its own people see it. */
export interface AgentRegistration {
  id: string;
  slug: string | null;
  name: string;
  legal_name: string | null;
  country_code: string | null;
  registration_number: string | null;
  tax_id: string | null;
  trading_since: number | null;

  freight_council_number: string | null;
  customs_licence_number: string | null;
  air_freight_number: string | null;
  trade_body: string | null;

  insurer: string | null;
  insurance_policy_number: string | null;
  liability_limit_minor: number | null;
  goods_in_transit_minor: number | null;
  insurance_currency: string | null;
  insurance_expires_on: string | null;
  trading_conditions: string | null;

  modes: string[];
  chilled: boolean;
  will_not_carry: string | null;
  collection_notice_hours: number | null;
  transit_days_min: number | null;
  transit_days_max: number | null;

  ops_contact_name: string | null;
  ops_contact_phone: string | null;
  escalation_name: string | null;
  escalation_hours: string | null;

  summary: string | null;
  logo_path: string | null;
  website: string | null;
  contact_email: string | null;
  origin_countries: string[] | null;
  destination_countries: string[] | null;

  verification: string;
  submitted_at: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  active: boolean;
}

export interface Depot {
  id: string;
  carrier_id: string;
  label: string | null;
  address: string;
  city: string | null;
  country_code: string;
  latitude: number | null;
  longitude: number | null;
  active: boolean;
}

export interface AgentDocument {
  id: string;
  carrier_id: string;
  kind: string;
  storage_path: string;
  file_name: string | null;
  expires_on: string | null;
  uploaded_at: string;
}

/* ------------------------------------------------------------------
   Nearest first
   ------------------------------------------------------------------ */

/**
 * Great circle distance in kilometres.
 *
 * Straight line, not road distance, which is the honest thing to use for
 * ordering a list. Calling it "nearest" and quietly meaning "fewest
 * kilometres as the crow flies" is fine for choosing between agents in
 * different cities and would be wrong for quoting a price, which is why the
 * quote engine does not use it.
 */
export function distanceKm(
  aLat: number,
  aLng: number,
  bLat: number,
  bLng: number
): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const lat1 = toRad(aLat);
  const lat2 = toRad(bLat);

  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export interface AgentWithDistance {
  agent: PublicAgent;
  depot: PublicDepot | null;
  km: number | null;
}

/**
 * Agents ordered by their closest depot to a collection point.
 *
 * An agent with no coordinates on any depot is not dropped, it is sorted to
 * the end. Being unable to measure the distance is not evidence that an agent
 * is far away, and a verified agent should not disappear from the picker
 * because somebody left a latitude blank.
 */
export function nearestFirst(
  agents: PublicAgent[],
  depots: PublicDepot[],
  point: { lat: number; lng: number } | null
): AgentWithDistance[] {
  const byCarrier = new Map<string, PublicDepot[]>();
  for (const d of depots) {
    const list = byCarrier.get(d.carrier_id) ?? [];
    list.push(d);
    byCarrier.set(d.carrier_id, list);
  }

  const rows: AgentWithDistance[] = agents.map((agent) => {
    const list = byCarrier.get(agent.id) ?? [];
    if (!point) return { agent, depot: list[0] ?? null, km: null };

    let best: PublicDepot | null = null;
    let bestKm: number | null = null;
    for (const d of list) {
      if (d.latitude == null || d.longitude == null) continue;
      const km = distanceKm(
        point.lat,
        point.lng,
        Number(d.latitude),
        Number(d.longitude)
      );
      if (bestKm === null || km < bestKm) {
        bestKm = km;
        best = d;
      }
    }
    return { agent, depot: best ?? list[0] ?? null, km: bestKm };
  });

  return rows.sort((a, b) => {
    if (a.km === null && b.km === null)
      return a.agent.name.localeCompare(b.agent.name);
    if (a.km === null) return 1;
    if (b.km === null) return -1;
    return a.km - b.km;
  });
}

/* ------------------------------------------------------------------
   Labels and small decisions about wording
   ------------------------------------------------------------------ */

export const MODES: { value: string; label: string; hint: string }[] = [
  { value: "road", label: "Road", hint: "Trucks and vans, domestic or cross border" },
  { value: "air", label: "Air", hint: "Airport to airport, usually through a consolidator" },
  { value: "sea", label: "Sea", hint: "Containers and groupage, port to port" },
];

export const DOCUMENT_KINDS: {
  value: string;
  label: string;
  hint: string;
  required: boolean;
}[] = [
  {
    value: "insurance",
    label: "Insurance certificate",
    hint: "The current policy, showing the limit and the expiry date",
    required: true,
  },
  {
    value: "incorporation",
    label: "Certificate of incorporation",
    hint: "Or the equivalent registration document in your country",
    required: false,
  },
  {
    value: "regulator",
    label: "Regulator licence",
    hint: "Freight forwarding council, customs agency or civil aviation, whichever applies",
    required: false,
  },
  {
    value: "tax_clearance",
    label: "Tax clearance",
    hint: "If your country issues one",
    required: false,
  },
  {
    value: "other",
    label: "Something else",
    hint: "Anything else you want us to see",
    required: false,
  },
];

export const VERIFICATION: Record<
  string,
  { label: string; tone: "draft" | "wait" | "ok" | "bad"; note: string }
> = {
  draft: {
    label: "Not submitted",
    tone: "draft",
    note: "Only you can see this. Fill in the sections below and send it to us when you are ready.",
  },
  submitted: {
    label: "With us",
    tone: "wait",
    note: "We are checking your documents, so this is locked while somebody reads it. If something needs changing, tell us and we will send it back rather than have it move while it is being looked at.",
  },
  verified: {
    label: "Verified",
    tone: "ok",
    note: "You are listed publicly and can be assigned jobs. Keep this page up to date: changes to your depots, modes and summary go live straight away, and a change to your insurance or a licence is checked by us again.",
  },
  rejected: {
    label: "Not accepted",
    tone: "bad",
    note: "Read the note below, put it right, and send it to us again.",
  },
  suspended: {
    label: "Suspended",
    tone: "bad",
    note: "You are off the directory and will not be assigned work. Put right whatever is noted below and send it to us again.",
  },
};

/**
 * Whether a registration is in a state its owner can still edit.
 *
 * Verified is included, and that is the fix for a real bug: approval used
 * to freeze everything, so the one state where an agent is actually working
 * for us was the one state where they could not renew a certificate, add a
 * depot or correct a phone number. The first they knew their cover had
 * lapsed was the work drying up.
 *
 * Only "submitted" locks the form, and only because it is sitting in front
 * of somebody: a registration changing while it is being read is how a
 * reviewer approves something other than what they looked at.
 *
 * Changes to insurance and licences after approval are written to
 * carrier_changes for an administrator to see. Those are the fields
 * verification actually turned on, so they are not changed quietly.
 */
export function isEditable(verification: string): boolean {
  return verification !== "submitted";
}

/** Fields whose change after approval an administrator is told about. */
/**
 * How each watched field reads to a person.
 *
 * The log stores column names, because that is what the trigger has. An
 * agent reading "liability_limit_minor changed" learns nothing, and an
 * administrator reading it has to translate. Both read the same labels.
 */
export const FIELD_LABELS: Record<string, string> = {
  insurer: "Insurer",
  insurance_policy_number: "Policy number",
  liability_limit_minor: "Liability limit",
  goods_in_transit_minor: "Goods in transit cover",
  insurance_currency: "Insurance currency",
  insurance_expires_on: "Insurance expiry",
  freight_council_number: "Freight council number",
  customs_licence_number: "Customs licence",
  air_freight_number: "Air freight licence",
  legal_name: "Registered name",
  registration_number: "Company number",
};

/** What an agent changed, and whether anybody here has looked at it. */
export interface AgentChange {
  id: string;
  field: string;
  old_value: string | null;
  new_value: string | null;
  changed_at: string;
  seen_at: string | null;
}

export const WATCHED_FIELDS = [
  "insurer",
  "insurance_policy_number",
  "liability_limit_minor",
  "goods_in_transit_minor",
  "insurance_currency",
  "insurance_expires_on",
  "freight_council_number",
  "customs_licence_number",
  "air_freight_number",
  "legal_name",
  "registration_number",
];

export interface AgentStanding {
  carrier_id: string;
  verification: string;
  listed: boolean;
  insurance_expires_on: string | null;
  days_left: number | null;
  unseen_changes: number;
}

/**
 * How loudly to warn about insurance running out.
 *
 * Thirty days is roughly when a broker wants to hear from you, and the
 * wording gets blunter as it closes because the consequence is not obvious:
 * nothing breaks, the agent simply stops being offered work.
 */
export function insuranceWarning(
  daysLeft: number | null
): { tone: "ok" | "warn" | "bad"; text: string } | null {
  if (daysLeft === null) return null;

  if (daysLeft < 0)
    return {
      tone: "bad",
      text: "Your insurance has expired. You are off the public directory and will not be assigned work until a current certificate is on file.",
    };
  if (daysLeft === 0)
    return {
      tone: "bad",
      text: "Your insurance expires today. Upload the renewal now or you come off the directory tonight.",
    };
  if (daysLeft <= 14)
    return {
      tone: "bad",
      text: `Your insurance expires in ${daysLeft} day${daysLeft === 1 ? "" : "s"}. On that day you come off the directory and out of the job picker until a new certificate is on file.`,
    };
  if (daysLeft <= 30)
    return {
      tone: "warn",
      text: `Your insurance expires in ${daysLeft} days. Worth starting the renewal now: the day it lapses you stop being offered work.`,
    };
  return null;
}

/**
 * What is still missing before this can be submitted.
 *
 * Mirrors submit_delivery_agent() so somebody sees the list rather than
 * hitting one error at a time. The database is still the authority; this is
 * courtesy, not a check.
 */
/**
 * What is still needed before a registration can be sent.
 *
 * Each gap carries the section it belongs to, so the list can link to the
 * place that fixes it. Telling somebody "your insurance certificate" at the
 * top of an eight section form and leaving them to find section 8 is how a
 * form gets abandoned.
 */
export interface Gap {
  text: string;
  /** Section id on the registration page, for an anchor link. */
  section: string;
}

export function outstanding(
  reg: AgentRegistration,
  depots: Depot[],
  documents: AgentDocument[]
): Gap[] {
  const missing: Gap[] = [];

  if (!reg.legal_name || !reg.country_code)
    missing.push({
      text: "Your registered company name and country",
      section: "company",
    });
  if (!reg.insurer || reg.liability_limit_minor == null || !reg.insurance_expires_on)
    missing.push({
      text: "Insurer, liability limit and policy expiry date",
      section: "insurance",
    });
  if (
    reg.insurance_expires_on &&
    reg.insurance_expires_on < new Date().toISOString().slice(0, 10)
  )
    missing.push({
      text: "A policy that has not already expired",
      section: "insurance",
    });
  if ((reg.modes ?? []).length === 0)
    missing.push({ text: "At least one mode you run", section: "capability" });
  if (!depots.some((d) => d.active))
    missing.push({ text: "At least one depot address", section: "depots" });
  if (!documents.some((d) => d.kind === "insurance"))
    missing.push({ text: "Your insurance certificate", section: "documents" });

  return missing;
}

/** Money for display, from minor units, without inventing a symbol. */
export function limit(minor: number | null, currency: string | null): string {
  if (minor == null) return "Not stated";
  return `${currency ?? ""} ${(minor / 100).toLocaleString("en-GB", {
    maximumFractionDigits: 0,
  })}`.trim();
}

export function transitLabel(min: number | null, max: number | null): string {
  if (min == null && max == null) return "Not stated";
  if (min != null && max != null)
    return min === max ? `${min} day${min === 1 ? "" : "s"}` : `${min} to ${max} days`;
  const only = min ?? max;
  return `About ${only} day${only === 1 ? "" : "s"}`;
}

/** Public URL for an agent logo. The bucket is public, so no signing. */
export function logoUrl(path: string | null): string | null {
  if (!path) return null;
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!base) return null;
  return `${base}/storage/v1/object/public/agent-public/${path}`;
}
