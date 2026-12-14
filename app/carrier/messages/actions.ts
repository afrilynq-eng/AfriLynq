"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sessionClient } from "@/lib/supabase-server";

/** An agent answering. The database decides whether it is their thread. */
export async function sendReply(formData: FormData): Promise<void> {
  const threadId = String(formData.get("thread_id") ?? "");
  const body = String(formData.get("body") ?? "").trim();

  if (!threadId) redirect("/carrier/messages");
  if (!body) redirect(`/carrier/messages/${threadId}?error=empty`);

  const supabase = await sessionClient();
  const { error } = await supabase.rpc("agent_reply", {
    p_thread_id: threadId,
    p_body: body,
  });

  if (error) {
    console.error("[carrier] reply refused:", error.message);
    redirect(`/carrier/messages/${threadId}?error=refused`);
  }

  revalidatePath(`/carrier/messages/${threadId}`);
  revalidatePath("/carrier/messages");
  redirect(`/carrier/messages/${threadId}`);
}
