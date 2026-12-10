"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sessionClient, requireAdmin } from "@/lib/supabase-server";

/**
 * Settling a placement.
 *
 * This is where money is recognised, so it runs through the signed in
 * session and not the service key. settle_promotion checks
 * app.is_platform_admin itself; using the service key here would make that
 * check meaningless, because the service key always passes it, and the only
 * thing between a stray request and a free placement would be this file.
 *
 * There is no card payment yet. 'paid' means a person has looked at the
 * bank and seen the money. That is a real process, not a placeholder, and
 * it is why the reference is recorded.
 */
export async function settle(formData: FormData): Promise<void> {
  const admin = await requireAdmin();
  if (!admin) redirect("/admin/login");

  const id = String(formData.get("promotion_id") ?? "");
  const decision = String(formData.get("decision") ?? "");
  const startsOn = String(formData.get("starts_on") ?? "").trim();
  const reference = String(formData.get("payment_ref") ?? "").trim();
  const note = String(formData.get("note") ?? "").trim();

  if (!id || !["awaiting_payment", "paid", "declined"].includes(decision)) {
    redirect("/admin/promotions?notice=unknown");
  }

  // Caught here as well as in the database so the admin gets a useful page
  // back rather than a raised exception. The database is still the one
  // that decides.
  if (decision === "declined" && !note) {
    redirect("/admin/promotions?notice=needreason");
  }

  if (decision === "paid" && !reference) {
    redirect("/admin/promotions?notice=needref");
  }

  const supabase = await sessionClient();
  const { error } = await supabase.rpc("settle_promotion", {
    p_id: id,
    p_decision: decision,
    p_starts_on: startsOn || null,
    p_paid_via: decision === "paid" ? "manual" : null,
    p_payment_ref: reference || null,
    p_note: note || null,
  });

  if (error) {
    console.error("[admin] settle refused:", error.message);
    redirect(
      `/admin/promotions?refused=${encodeURIComponent(error.message.slice(0, 160))}`
    );
  }

  revalidatePath("/admin/promotions");
  revalidatePath("/marketplace");
  redirect(`/admin/promotions?notice=${decision}`);
}
