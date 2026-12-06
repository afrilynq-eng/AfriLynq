"use server";

import { randomUUID } from "crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sessionClient } from "@/lib/supabase-server";
import { serviceClient } from "@/lib/supabase";
import { currentAgent, isEditable, myRegistration } from "@/lib/delivery-agents";

/**
 * What an agent may do to its own registration.
 *
 * Every write here goes through the signed in user's session, so the column
 * grants and the row policies decide what lands. That matters more than it
 * looks: `verification` and `active` are not in the UPDATE grant, so an agent
 * sending a crafted form with verification=verified does not get an error
 * from this file, it gets a refusal from Postgres. A check written here could
 * be forgotten; a missing grant cannot.
 *
 * The editable check below is courtesy, not security. It stops an agent
 * quietly changing its insurer after we have approved it and before anybody
 * notices, which the database would otherwise allow.
 */

const DOCUMENT_BUCKET = "agent-documents";
const LOGO_BUCKET = "agent-public";

type Fail = { ok: false; message: string };

const NO_SESSION: Fail = { ok: false, message: "Sign in again to continue." };
const LOCKED: Fail = {
  ok: false,
  message: "This registration is with us for review and cannot be changed right now.",
};

function text(form: FormData, name: string): string | null {
  const value = String(form.get(name) ?? "").trim();
  return value === "" ? null : value;
}

function int(form: FormData, name: string): number | null {
  const raw = text(form, name);
  if (raw === null) return null;
  const n = Number(raw.replace(/[^0-9-]/g, ""));
  return Number.isFinite(n) ? n : null;
}

/** "25,000" or "25000.50" into minor units. */
function minor(form: FormData, name: string): number | null {
  const raw = text(form, name);
  if (raw === null) return null;
  const cleaned = raw.replace(/[^0-9.]/g, "");
  if (!cleaned) return null;
  const major = Number(cleaned);
  if (!Number.isFinite(major) || major < 0) return null;
  return Math.round(major * 100);
}

function decimal(form: FormData, name: string): number | null {
  const raw = text(form, name);
  if (raw === null) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

/** A comma or space separated list of country codes, uppercased. */
function codes(form: FormData, name: string): string[] | null {
  const raw = text(form, name);
  if (raw === null) return null;
  const list = raw
    .split(/[,\s]+/)
    .map((c) => c.trim().toUpperCase())
    .filter((c) => /^[A-Z]{2}$/.test(c));
  return list.length > 0 ? [...new Set(list)] : [];
}

/**
 * The registration this account owns, if it may still be edited.
 *
 * Returns the id, or redirects. Used by every section below so that no
 * section has to remember the two checks.
 */
async function editableAgent(): Promise<string> {
  const agent = await currentAgent();
  if (!agent) redirect("/carrier/login");

  const registration = await myRegistration();
  if (!registration) redirect("/carrier/login");
  if (!isEditable(registration.verification)) {
    redirect("/carrier/registration?error=locked");
  }
  return agent.carrierId;
}

async function save(
  carrierId: string,
  patch: Record<string, unknown>,
  section: string
): Promise<void> {
  const supabase = await sessionClient();
  const { error } = await supabase
    .from("carriers")
    .update(patch)
    .eq("id", carrierId);

  if (error) {
    console.error(`[agent-registration] ${section} refused:`, error.message);
    redirect(`/carrier/registration?error=save#${section}`);
  }

  revalidatePath("/carrier/registration");
  redirect(`/carrier/registration?saved=${section}#${section}`);
}

/* ------------------------------------------------------------------
   The sections
   ------------------------------------------------------------------ */

export async function saveCompany(formData: FormData): Promise<void> {
  const id = await editableAgent();
  await save(
    id,
    {
      name: text(formData, "name"),
      legal_name: text(formData, "legal_name"),
      country_code: text(formData, "country_code"),
      registration_number: text(formData, "registration_number"),
      tax_id: text(formData, "tax_id"),
      trading_since: int(formData, "trading_since"),
    },
    "company"
  );
}

export async function saveLicences(formData: FormData): Promise<void> {
  const id = await editableAgent();
  await save(
    id,
    {
      freight_council_number: text(formData, "freight_council_number"),
      customs_licence_number: text(formData, "customs_licence_number"),
      air_freight_number: text(formData, "air_freight_number"),
      trade_body: text(formData, "trade_body"),
    },
    "licences"
  );
}

export async function saveInsurance(formData: FormData): Promise<void> {
  const id = await editableAgent();
  await save(
    id,
    {
      insurer: text(formData, "insurer"),
      insurance_policy_number: text(formData, "insurance_policy_number"),
      liability_limit_minor: minor(formData, "liability_limit"),
      goods_in_transit_minor: minor(formData, "goods_in_transit"),
      insurance_currency: text(formData, "insurance_currency"),
      insurance_expires_on: text(formData, "insurance_expires_on"),
      trading_conditions: text(formData, "trading_conditions"),
    },
    "insurance"
  );
}

export async function saveCapability(formData: FormData): Promise<void> {
  const id = await editableAgent();

  // Checkboxes send nothing when unticked, so an empty array is the correct
  // reading of "none selected" rather than a reason to leave the old value.
  const modes = formData
    .getAll("modes")
    .map((m) => String(m))
    .filter((m) => ["air", "sea", "road"].includes(m));

  await save(
    id,
    {
      modes,
      chilled: formData.get("chilled") === "on",
      will_not_carry: text(formData, "will_not_carry"),
      collection_notice_hours: int(formData, "collection_notice_hours"),
      transit_days_min: int(formData, "transit_days_min"),
      transit_days_max: int(formData, "transit_days_max"),
      origin_countries: codes(formData, "origin_countries") ?? [],
      destination_countries: codes(formData, "destination_countries") ?? [],
    },
    "capability"
  );
}

export async function saveContacts(formData: FormData): Promise<void> {
  const id = await editableAgent();
  await save(
    id,
    {
      ops_contact_name: text(formData, "ops_contact_name"),
      ops_contact_phone: text(formData, "ops_contact_phone"),
      escalation_name: text(formData, "escalation_name"),
      escalation_hours: text(formData, "escalation_hours"),
      contact_email: text(formData, "contact_email"),
      website: text(formData, "website"),
    },
    "contacts"
  );
}

export async function saveProfile(formData: FormData): Promise<void> {
  const id = await editableAgent();
  await save(id, { summary: text(formData, "summary") }, "profile");
}

/* ------------------------------------------------------------------
   Depots
   ------------------------------------------------------------------ */

export async function addDepot(formData: FormData): Promise<void> {
  const id = await editableAgent();

  const address = text(formData, "address");
  const country = text(formData, "country_code");
  if (!address || !country) {
    redirect("/carrier/registration?error=depot#depots");
  }

  const lat = decimal(formData, "latitude");
  const lng = decimal(formData, "longitude");

  const supabase = await sessionClient();
  const { error } = await supabase.from("carrier_depots").insert({
    carrier_id: id,
    label: text(formData, "label"),
    address,
    city: text(formData, "city"),
    country_code: country,
    // Out of range values are dropped rather than refused, so a mistyped
    // coordinate costs the depot its place in the nearest-first sort and
    // nothing else.
    latitude: lat != null && lat >= -90 && lat <= 90 ? lat : null,
    longitude: lng != null && lng >= -180 && lng <= 180 ? lng : null,
  });

  if (error) {
    console.error("[agent-registration] depot refused:", error.message);
    redirect("/carrier/registration?error=depot#depots");
  }

  revalidatePath("/carrier/registration");
  redirect("/carrier/registration?saved=depots#depots");
}

export async function removeDepot(formData: FormData): Promise<void> {
  const id = await editableAgent();
  const depotId = String(formData.get("depot_id") ?? "");
  if (!depotId) redirect("/carrier/registration#depots");

  const supabase = await sessionClient();
  // eq on carrier_id as well as id. The policy would refuse another agent's
  // depot anyway; this makes the intent plain to the next person reading it.
  await supabase
    .from("carrier_depots")
    .delete()
    .eq("id", depotId)
    .eq("carrier_id", id);

  revalidatePath("/carrier/registration");
  redirect("/carrier/registration?saved=depots#depots");
}

/* ------------------------------------------------------------------
   Documents
   ------------------------------------------------------------------ */

function safeName(name: string): string {
  return (
    name
      .normalize("NFKD")
      .replace(/[^\w.\- ]/g, "")
      .replace(/\s+/g, "-")
      .replace(/-+/g, "-")
      .slice(-80) || "document"
  );
}

export type PrepareResult = { ok: true; path: string; token: string } | Fail;

/**
 * A signed URL so the browser can send the file straight to storage.
 *
 * The file never passes through the app, which is what keeps a 9MB scan of a
 * certificate from hitting the serverless request body limit. The path is
 * built here from the agent id we looked up, never from anything the browser
 * sent, so a crafted request cannot write into another agent's folder. The
 * storage policy checks the same thing again.
 */
export async function prepareDocument(fileName: string): Promise<PrepareResult> {
  const agent = await currentAgent();
  if (!agent) return NO_SESSION;

  const registration = await myRegistration();
  if (!registration) return NO_SESSION;
  if (!isEditable(registration.verification)) return LOCKED;

  const path = `${agent.carrierId}/${randomUUID()}-${safeName(fileName)}`;

  const { data, error } = await serviceClient()
    .storage.from(DOCUMENT_BUCKET)
    .createSignedUploadUrl(path);

  if (error || !data) {
    return { ok: false, message: error?.message ?? "Could not start the upload." };
  }
  return { ok: true, path: data.path, token: data.token };
}

export type RecordResult = { ok: true } | Fail;

export async function recordDocument(input: {
  path: string;
  kind: string;
  fileName: string;
  expiresOn: string;
}): Promise<RecordResult> {
  const agent = await currentAgent();
  if (!agent) return NO_SESSION;

  const registration = await myRegistration();
  if (!registration) return NO_SESSION;
  if (!isEditable(registration.verification)) return LOCKED;

  // The path is checked against this agent rather than trusted, so a
  // tampered value cannot attach somebody else's file to this registration.
  if (!input.path.startsWith(`${agent.carrierId}/`)) {
    return { ok: false, message: "That file does not belong to this registration." };
  }

  const kinds = ["incorporation", "insurance", "regulator", "tax_clearance", "other"];
  if (!kinds.includes(input.kind)) {
    return { ok: false, message: "Choose what kind of document this is." };
  }

  const supabase = await sessionClient();
  const { error } = await supabase.from("carrier_documents").insert({
    carrier_id: agent.carrierId,
    kind: input.kind,
    storage_path: input.path,
    file_name: input.fileName.slice(0, 160),
    expires_on: input.expiresOn || null,
    uploaded_by: agent.userId,
  });

  if (error) {
    console.error("[agent-registration] document refused:", error.message);
    return { ok: false, message: "The document could not be saved." };
  }

  revalidatePath("/carrier/registration");
  return { ok: true };
}

export async function removeDocument(formData: FormData): Promise<void> {
  const id = await editableAgent();
  const documentId = String(formData.get("document_id") ?? "");
  const path = String(formData.get("storage_path") ?? "");
  if (!documentId) redirect("/carrier/registration#documents");

  const supabase = await sessionClient();
  await supabase
    .from("carrier_documents")
    .delete()
    .eq("id", documentId)
    .eq("carrier_id", id);

  // The row is what the review reads, so it goes first. If the file itself
  // is left behind, an orphan in a private bucket is a tidiness problem; a
  // row pointing at a file that is gone would be a broken review screen.
  if (path.startsWith(`${id}/`)) {
    await serviceClient().storage.from(DOCUMENT_BUCKET).remove([path]);
  }

  revalidatePath("/carrier/registration");
  redirect("/carrier/registration?saved=documents#documents");
}

/* ------------------------------------------------------------------
   Logo
   ------------------------------------------------------------------ */

export async function prepareLogo(fileName: string): Promise<PrepareResult> {
  const agent = await currentAgent();
  if (!agent) return NO_SESSION;

  const path = `${agent.carrierId}/logo-${randomUUID()}-${safeName(fileName)}`;
  const { data, error } = await serviceClient()
    .storage.from(LOGO_BUCKET)
    .createSignedUploadUrl(path);

  if (error || !data) {
    return { ok: false, message: error?.message ?? "Could not start the upload." };
  }
  return { ok: true, path: data.path, token: data.token };
}

export async function recordLogo(path: string): Promise<RecordResult> {
  const agent = await currentAgent();
  if (!agent) return NO_SESSION;
  if (!path.startsWith(`${agent.carrierId}/`)) {
    return { ok: false, message: "That file does not belong to this registration." };
  }

  const supabase = await sessionClient();
  const { error } = await supabase
    .from("carriers")
    .update({ logo_path: path })
    .eq("id", agent.carrierId);

  if (error) return { ok: false, message: "The logo could not be saved." };

  revalidatePath("/carrier/registration");
  return { ok: true };
}

/* ------------------------------------------------------------------
   Sending it to us
   ------------------------------------------------------------------ */

/**
 * Hand the registration over for review.
 *
 * submit_delivery_agent() does the checking. Repeating those checks here
 * would give two places for the rules to live and one of them would fall
 * behind, so this passes the database's own message back to the person. The
 * messages were written to be read by an agent, not by us.
 */
export async function submitRegistration(): Promise<void> {
  const agent = await currentAgent();
  if (!agent) redirect("/carrier/login");

  const supabase = await sessionClient();
  const { error } = await supabase.rpc("submit_delivery_agent");

  if (error) {
    console.error("[agent-registration] submission refused:", error.message);
    redirect(
      `/carrier/registration?refused=${encodeURIComponent(error.message.slice(0, 160))}`
    );
  }

  revalidatePath("/carrier/registration");
  redirect("/carrier/registration?saved=submitted");
}
