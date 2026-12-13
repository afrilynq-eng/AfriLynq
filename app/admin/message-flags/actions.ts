"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sessionClient, requireAdmin } from "@/lib/supabase-server";

/**
 * Deciding a flag.
 *
 * Through the session, not the service key: decide_message_flag checks
 * app.is_platform_admin itself, and the service key would always pass that
 * check, leaving this file as the only thing standing between a stray
 * request and a message being withheld from somebody.
 *
 * Withholding never alters the message. public.messages refuses every
 * update and delete, including from an administrator, so what is recorded
 * is what was typed and the moderation sits beside it.
 */
export async function decide(formData: FormData): Promise<void> {
  const admin = await requireAdmin();
  if (!admin) redirect("/admin/login");

  const id = String(formData.get("flag_id") ?? "");
  const decision = String(formData.get("decision") ?? "");
  const withhold = formData.get("withhold") !== null;
  const note = String(formData.get("note") ?? "").trim();

  if (!id || !["upheld", "dismissed"].includes(decision)) {
    redirect("/admin/message-flags?notice=unknown");
  }

  if (decision === "upheld" && !note) {
    redirect("/admin/message-flags?notice=needreason");
  }

  const supabase = await sessionClient();
  const { error } = await supabase.rpc("decide_message_flag", {
    p_id: id,
    p_decision: decision,
    p_withhold: withhold,
    p_note: note || null,
  });

  if (error) {
    console.error("[admin] flag decision refused:", error.message);
    redirect(
      `/admin/message-flags?refused=${encodeURIComponent(error.message.slice(0, 200))}`
    );
  }

  revalidatePath("/admin/message-flags");
  redirect(`/admin/message-flags?notice=${decision}`);
}
