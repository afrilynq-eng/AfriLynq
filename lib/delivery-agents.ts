/**
 * The delivery agent channel, server side.
 *
 * Two audiences read from here and they are given different things.
 *
 * A buyer or supplier choosing who carries their goods reads
 * delivery_agents_public, which holds what you need to choose an agent and
 * nothing else: no policy number, no tax id, no contact phone, no commission
 * rate. The licence numbers are reduced to yes or no, because "they hold a
 * customs licence" is the useful fact and the number itself is not ours to
 * publish.
 *
 * An agent working on its own registration reads the carriers table
 * directly, and gets its own row because a policy says so rather than
 * because this file filters it. Everything here goes through the signed in
 * user's session, so a query that should return nothing returns nothing.
 *
 * Note the two different ideas of "which agent am I":
 *   currentCarrier() in lib/carrier.ts  -- may this account work jobs
 *   currentAgent() below                -- whose registration is this
 * A registration is inactive until it is approved, so the portal's version
 * cannot see it. Keeping them apart is what lets a suspended agent fix its
 * paperwork without getting back into the job list.
 *
 * Types, labels and pure helpers live in lib/delivery-agents-shared.ts and
 * are re-exported below, so a client component can import them without
 * pulling the Supabase server client into the browser bundle.
 */

import { sessionClient, isConfigured } from "@/lib/supabase-server";
import type {
  PublicAgent,
  PublicDepot,
  AgentRecord,
  AgentAccount,
  AgentRegistration,
  Depot,
  AgentDocument,
  AgentStanding,
} from "@/lib/delivery-agents-shared";

export * from "@/lib/delivery-agents-shared";

/* ------------------------------------------------------------------
   What the public sees
   ------------------------------------------------------------------ */

const PUBLIC_COLUMNS =
  "id, slug, name, summary, logo_path, country_code, trading_since, modes, " +
  "chilled, will_not_carry, collection_notice_hours, transit_days_min, " +
  "transit_days_max, origin_countries, destination_countries, " +
  "trading_conditions, insurer, liability_limit_minor, goods_in_transit_minor, " +
  "insurance_currency, has_freight_council, has_customs_licence, " +
  "has_air_freight, trade_body, verified_at";

/**
 * The directory.
 *
 * Filtering on origin and destination happens here rather than in SQL
 * because both are arrays and the list is small enough that a round trip per
 * filter combination would cost more than it saves. If this ever runs to
 * hundreds of agents it moves into the view.
 */
export async function listAgents(
  filter: { q?: string; country?: string; mode?: string; serves?: string } = {}
): Promise<PublicAgent[]> {
  if (!isConfigured()) return [];
  const supabase = await sessionClient();

  let query = supabase
    .from("delivery_agents_public")
    .select(PUBLIC_COLUMNS)
    .order("name", { ascending: true });

  if (filter.country) query = query.eq("country_code", filter.country);
  if (filter.mode) query = query.contains("modes", [filter.mode]);

  const { data } = await query;
  let agents = (data as unknown as PublicAgent[]) ?? [];

  const q = filter.q?.trim().toLowerCase();
  if (q) {
    agents = agents.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        (a.summary ?? "").toLowerCase().includes(q)
    );
  }

  if (filter.serves) {
    const code = filter.serves.toUpperCase();
    agents = agents.filter(
      (a) =>
        (a.origin_countries ?? []).some((c) => c.trim() === code) ||
        (a.destination_countries ?? []).some((c) => c.trim() === code)
    );
  }

  return agents;
}

export async function agentBySlug(slug: string): Promise<PublicAgent | null> {
  if (!isConfigured()) return null;
  const supabase = await sessionClient();

  const { data } = await supabase
    .from("delivery_agents_public")
    .select(PUBLIC_COLUMNS)
    .eq("slug", slug)
    .maybeSingle();

  return (data as unknown as PublicAgent | null) ?? null;
}

export async function depotsFor(carrierIds: string[]): Promise<PublicDepot[]> {
  if (!isConfigured() || carrierIds.length === 0) return [];
  const supabase = await sessionClient();

  const { data } = await supabase
    .from("delivery_agent_depots_public")
    .select("id, carrier_id, label, city, country_code, latitude, longitude")
    .in("carrier_id", carrierIds);

  return (data as unknown as PublicDepot[]) ?? [];
}

export async function recordsFor(
  carrierIds: string[]
): Promise<Record<string, AgentRecord>> {
  const out: Record<string, AgentRecord> = {};
  if (!isConfigured() || carrierIds.length === 0) return out;

  const supabase = await sessionClient();
  const { data } = await supabase
    .from("delivery_agent_record")
    .select("carrier_id, jobs_delivered, jobs_live, delivered_on_time")
    .in("carrier_id", carrierIds);

  for (const row of (data as unknown as AgentRecord[]) ?? []) {
    out[row.carrier_id] = row;
  }
  return out;
}

/* ------------------------------------------------------------------
   The agent's own registration
   ------------------------------------------------------------------ */

/**
 * The registration this account administers, whatever state it is in.
 *
 * Deliberately not currentCarrier(): that one requires the agent to be
 * active, which no registration is until it has been approved.
 */
export async function currentAgent(): Promise<AgentAccount | null> {
  if (!isConfigured()) return null;
  const supabase = await sessionClient();

  const {
    data: { user },
  } = await supabase.auth.getUser().catch(() => ({ data: { user: null } }));
  if (!user) return null;

  const { data } = await supabase
    .from("carrier_users")
    .select("carrier_id, role_title")
    .eq("user_id", user.id)
    .eq("active", true)
    .maybeSingle();

  if (!data) return null;
  const row = data as { carrier_id: string; role_title: string | null };

  return {
    carrierId: row.carrier_id,
    userId: user.id,
    email: user.email ?? null,
    roleTitle: row.role_title,
  };
}

const REGISTRATION_COLUMNS =
  "id, slug, name, legal_name, country_code, registration_number, tax_id, " +
  "trading_since, freight_council_number, customs_licence_number, " +
  "air_freight_number, trade_body, insurer, insurance_policy_number, " +
  "liability_limit_minor, goods_in_transit_minor, insurance_currency, " +
  "insurance_expires_on, trading_conditions, modes, chilled, will_not_carry, " +
  "collection_notice_hours, transit_days_min, transit_days_max, " +
  "ops_contact_name, ops_contact_phone, escalation_name, escalation_hours, " +
  "summary, logo_path, website, contact_email, origin_countries, " +
  "destination_countries, verification, submitted_at, reviewed_at, " +
  "review_note, active";

export async function myRegistration(): Promise<AgentRegistration | null> {
  if (!isConfigured()) return null;
  const agent = await currentAgent();
  if (!agent) return null;

  const supabase = await sessionClient();
  const { data } = await supabase
    .from("carriers")
    .select(REGISTRATION_COLUMNS)
    .eq("id", agent.carrierId)
    .maybeSingle();

  return (data as unknown as AgentRegistration | null) ?? null;
}

export async function myDepots(carrierId: string): Promise<Depot[]> {
  if (!isConfigured()) return [];
  const supabase = await sessionClient();

  const { data } = await supabase
    .from("carrier_depots")
    .select(
      "id, carrier_id, label, address, city, country_code, latitude, longitude, active"
    )
    .eq("carrier_id", carrierId)
    .order("created_at", { ascending: true });

  return (data as unknown as Depot[]) ?? [];
}

/**
 * Where this agent stands: listed or not, and how long the cover has left.
 *
 * Its own function rather than a read of the carriers row, because
 * "listable" is derived from three columns and a date and nobody should be
 * recomputing that in two places.
 */
export async function myStanding(): Promise<AgentStanding | null> {
  if (!isConfigured()) return null;
  const supabase = await sessionClient();

  const { data } = await supabase.rpc("my_agent_standing");
  const rows = (data as unknown as AgentStanding[]) ?? [];
  return rows[0] ?? null;
}

export interface AgentChange {
  id: string;
  field: string;
  old_value: string | null;
  new_value: string | null;
  changed_at: string;
  seen_at: string | null;
}

/** What this agent has changed since approval, and whether we have looked. */
export async function myChanges(carrierId: string): Promise<AgentChange[]> {
  if (!isConfigured()) return [];
  const supabase = await sessionClient();

  const { data } = await supabase
    .from("carrier_changes")
    .select("id, field, old_value, new_value, changed_at, seen_at")
    .eq("carrier_id", carrierId)
    .order("changed_at", { ascending: false })
    .limit(20);

  return (data as unknown as AgentChange[]) ?? [];
}

export async function myDocuments(carrierId: string): Promise<AgentDocument[]> {
  if (!isConfigured()) return [];
  const supabase = await sessionClient();

  const { data } = await supabase
    .from("carrier_documents")
    .select("id, carrier_id, kind, storage_path, file_name, expires_on, uploaded_at")
    .eq("carrier_id", carrierId)
    .order("uploaded_at", { ascending: false });

  return (data as unknown as AgentDocument[]) ?? [];
}
