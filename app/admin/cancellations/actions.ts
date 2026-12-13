"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sessionClient, requireAdmin } from "@/lib/supabase-server";

/**
 * Settling a cancellation.
 *
 * Runs through the signed in session, not the service key.
 * decide_cancellation checks app.is_platform_admin itself, and the service
 * key would always pass that check, which would leave this file as the only
 * thing between a stray request and a refund.
 *
 * The money is worked out in the database from the order total and the
 * stated costs. Nothing here passes an amount, so there is no way for a
 * typo on this screen to refund a figure nobody can trace.
 */
export async function decide(formData: FormData): Promise<void> {
  const admin = await requireAdmin();
  if (!admin) redirect("/admin/login");

  const id = String(formData.get("request_id") ?? "");
  const decision = String(formData.get("decision") ?? "");
  const note = String(formData.get("note") ?? "").trim();
  const costsRaw = String(formData.get("costs") ?? "").trim();

  if (!id || !["agreed", "refused"].includes(decision)) {
    redirect("/admin/cancellations?notice=unknown");
  }

  if (decision === "refused" && !note) {
    redirect("/admin/cancellations?notice=needreason");
  }

  // Entered in whole units on screen, stored in minor units. Parsed here
  // rather than trusted: an empty box must stay null so the database
  // refuses a less_costs decision rather than quietly treating it as zero.
  let costsMinor: number | null = null;
  if (costsRaw !== "") {
    const cleaned = Number(costsRaw.replace(/[^0-9.]/g, ""));
    if (!Number.isFinite(cleaned) || cleaned < 0) {
      redirect("/admin/cancellations?notice=badcosts");
    }
    costsMinor = Math.round(cleaned * 100);
  }

  const supabase = await sessionClient();
  const { error } = await supabase.rpc("decide_cancellation", {
    p_id: id,
    p_decision: decision,
    p_costs_minor: costsMinor,
    p_note: note || null,
  });

  if (error) {
    console.error("[admin] cancellation refused:", error.message);
    redirect(
      `/admin/cancellations?refused=${encodeURIComponent(error.message.slice(0, 200))}`
    );
  }

  revalidatePath("/admin/cancellations");
  redirect(`/admin/cancellations?notice=${decision}`);
}
