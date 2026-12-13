"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sessionClient, currentUser } from "@/lib/supabase-server";

/**
 * Reporting a message.
 *
 * flag_message checks that the reporter is actually in the thread, so a
 * message id picked up anywhere else cannot be used to find out whether it
 * exists. Reporting the same message twice is one flag, not two, which is
 * what makes the button safe to press again when nothing visibly happens.
 *
 * Nothing here hides a message. Only an administrator can withhold one, and
 * only as part of upholding a flag.
 */
export async function flagMessage(formData: FormData): Promise<void> {
  const user = await currentUser();
  const threadId = String(formData.get("thread_id") ?? "");
  const messageId = String(formData.get("message_id") ?? "");
  const reason = String(formData.get("reason") ?? "");
  const note = String(formData.get("note") ?? "").trim();

  if (!user) redirect(`/sign-in?next=/account/messages/${threadId}`);
  if (!messageId || !threadId) redirect("/account/messages");

  const supabase = await sessionClient();
  const { error } = await supabase.rpc("flag_message", {
    p_message_id: messageId,
    p_reason: reason,
    p_note: note || null,
  });

  if (error) {
    console.error("[messages] flag refused:", error.message);
    redirect(`/account/messages/${threadId}?flag=failed`);
  }

  revalidatePath(`/account/messages/${threadId}`);
  redirect(`/account/messages/${threadId}?flag=sent`);
}
