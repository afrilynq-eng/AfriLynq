"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sessionClient, requireAdmin } from "@/lib/supabase-server";

/** Marks a question as dealt with, once an answer has been written for it. */
export async function clearQuestion(formData: FormData): Promise<void> {
  const admin = await requireAdmin();
  if (!admin) redirect("/admin/login");

  const id = String(formData.get("question_id") ?? "");
  const note = String(formData.get("note") ?? "").trim();
  if (!id) redirect("/admin/support");

  const supabase = await sessionClient();
  const { error } = await supabase.rpc("handle_support_question", {
    p_id: id,
    p_note: note || null,
  });

  if (error) {
    console.error("[admin] could not clear the question:", error.message);
    redirect(`/admin/support?refused=${encodeURIComponent(error.message.slice(0, 160))}`);
  }

  revalidatePath("/admin/support");
  redirect("/admin/support?notice=cleared");
}
