"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sessionClient, requireAdmin } from "@/lib/supabase-server";

/**
 * Ticking off a change an approved agent made.
 *
 * Not a decision about the agent and not an approval. It records that
 * somebody here looked, so the agent can see their renewal was noticed and
 * the queue empties. Nothing about their standing changes either way.
 */
export async function markSeen(formData: FormData): Promise<void> {
  const admin = await requireAdmin();
  if (!admin) redirect("/admin/login");

  const id = String(formData.get("change_id") ?? "");
  if (!id) redirect("/admin/carrier-changes");

  const supabase = await sessionClient();
  const { error } = await supabase.rpc("mark_carrier_change_seen", { p_id: id });

  if (error) {
    console.error("[admin] could not mark the change seen:", error.message);
    redirect(
      `/admin/carrier-changes?refused=${encodeURIComponent(error.message.slice(0, 160))}`
    );
  }

  revalidatePath("/admin/carrier-changes");
  revalidatePath("/admin");
  redirect("/admin/carrier-changes?notice=seen");
}
