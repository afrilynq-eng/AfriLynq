"use server";

import { redirect } from "next/navigation";
import { sessionClient, currentUser } from "@/lib/supabase-server";

/**
 * Starting a delivery agent registration.
 *
 * Thin on purpose. register_delivery_agent() creates the carrier row, links
 * the signed in account to it and refuses a second registration from the
 * same person. All this does is collect six fields and let the database
 * decide, because the checks that matter are the ones a crafted request
 * cannot go around.
 *
 * The row it creates is draft and inactive. Nothing is public, nothing can be
 * assigned work, and nobody here has spent any time on it yet.
 */
export async function startRegistration(formData: FormData): Promise<void> {
  /*
    Two pages post here: the public join page and the portal's own start
    page. The errors have to land back where the person actually is, so
    the form says where it came from. Validated against a fixed list
    rather than trusted, because an open redirect that only takes two
    values is still an open redirect.
  */
  const from = String(formData.get("from") || "");
  const back = from === "carrier" ? "/carrier/start" : "/delivery-agents/join";

  const user = await currentUser();
  if (!user) redirect(`/sign-in?next=${encodeURIComponent(back)}`);

  const name = String(formData.get("name") || "").trim();
  const legalName = String(formData.get("legal_name") || "").trim();
  const country = String(formData.get("country_code") || "").trim().toUpperCase();
  const registration = String(formData.get("registration_number") || "").trim();
  const contactName = String(formData.get("ops_contact_name") || "").trim();
  const contactPhone = String(formData.get("ops_contact_phone") || "").trim();

  if (!name || !legalName || country.length !== 2) {
    redirect(`${back}?error=incomplete`);
  }

  const supabase = await sessionClient();
  const { error } = await supabase.rpc("register_delivery_agent", {
    p_name: name,
    p_legal_name: legalName,
    p_country_code: country,
    p_registration_number: registration || null,
    p_ops_contact_name: contactName || null,
    p_ops_contact_phone: contactPhone || null,
  });

  if (error) {
    console.error("[delivery-agents] registration refused:", error.message);
    // The one case worth naming, because the person can act on it. Anything
    // else is ours to fix and saying more would only invite guessing.
    const code = /already linked/i.test(error.message) ? "already" : "failed";
    redirect(`${back}?error=${code}`);
  }

  redirect("/carrier/registration");
}
