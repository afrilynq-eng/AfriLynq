"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sessionClient, requireAdmin } from "@/lib/supabase-server";

/**
 * Reviewing a delivery agent.
 *
 * review_delivery_agent() checks that the caller is an administrator, so
 * this runs through the signed in session rather than the service key. Using
 * the service key here would make the function's own check meaningless: it
 * would always pass, and the only thing standing between a logged out
 * request and a verified agent would be this file.
 */
export async function decide(formData: FormData): Promise<void> {
  const admin = await requireAdmin();
  if (!admin) redirect("/admin/login");

  const carrierId = String(formData.get("carrier_id") ?? "");
  const decision = String(formData.get("decision") ?? "");
  const note = String(formData.get("note") ?? "").trim() || null;

  if (!carrierId || !["verified", "rejected", "suspended"].includes(decision)) {
    redirect("/admin/delivery-agents?notice=unknown");
  }

  // Turning somebody down, or taking them off mid-contract, without saying
  // why leaves them with nothing to act on and us with nothing on file.
  if (decision !== "verified" && !note) {
    redirect(`/admin/delivery-agents/${carrierId}?notice=needreason`);
  }

  const supabase = await sessionClient();
  const { error } = await supabase.rpc("review_delivery_agent", {
    p_carrier_id: carrierId,
    p_decision: decision,
    p_note: note,
  });

  if (error) {
    console.error("[admin] review refused:", error.message);
    redirect(`/admin/delivery-agents/${carrierId}?notice=error`);
  }

  revalidatePath("/admin/delivery-agents");
  revalidatePath("/delivery-agents");
  redirect(`/admin/delivery-agents?notice=${decision}`);
}
