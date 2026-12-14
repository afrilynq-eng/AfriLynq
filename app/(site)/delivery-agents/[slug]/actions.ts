"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sessionClient } from "@/lib/supabase-server";

/**
 * Asking a delivery agent a question from their public profile.
 *
 * Everything that decides whether this is allowed lives in the database:
 * whether the agent is taking enquiries, whether the caller is signed in,
 * whether they already have an open thread with this agent. Repeating
 * those checks here would be two sources of truth and one of them would
 * drift.
 */
export async function askAgent(formData: FormData): Promise<void> {
  const carrierId = String(formData.get("carrier_id") ?? "");
  const slug = String(formData.get("slug") ?? "");
  const subject = String(formData.get("subject") ?? "").trim();
  const body = String(formData.get("body") ?? "").trim();

  if (!carrierId || !slug) redirect("/delivery-agents");

  if (!body) {
    redirect(`/delivery-agents/${slug}?asked=empty`);
  }

  const supabase = await sessionClient();
  const { data, error } = await supabase.rpc("start_agent_thread", {
    p_carrier_id: carrierId,
    p_subject: subject || null,
    p_body: body,
  });

  if (error) {
    console.error("[agents] enquiry refused:", error.message);
    // The database's own words, which say whether the agent is not taking
    // enquiries or the caller is signed out. More useful than a generic
    // apology, and short enough for a query string.
    redirect(
      `/delivery-agents/${slug}?asked=refused&why=${encodeURIComponent(
        error.message.slice(0, 140)
      )}`
    );
  }

  revalidatePath("/account/messages");
  redirect(`/account/messages/${String(data ?? "")}`);
}
