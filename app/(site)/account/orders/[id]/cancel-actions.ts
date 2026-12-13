"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sessionClient, currentUser } from "@/lib/supabase-server";

/**
 * Asking to stop an order, and taking the ask back.
 *
 * Thin on purpose. request_cancellation works out which side of the order
 * you are on, reads the policy for that stage, and refuses if the stage
 * does not allow it. The page hides the button at stages where it is not
 * allowed, but the page is not what stops anybody: the database is.
 *
 * Nothing here agrees a refund. That is decide_cancellation, which refuses
 * anybody who is not an administrator.
 */

export async function requestCancellation(formData: FormData): Promise<void> {
  const user = await currentUser();
  const orderId = String(formData.get("order_id") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();

  if (!user) redirect(`/sign-in?next=/account/orders/${orderId}`);
  if (!orderId) redirect("/account/orders");

  if (reason.length < 3) {
    redirect(`/account/orders/${orderId}?cancel=needreason`);
  }

  const supabase = await sessionClient();
  const { error } = await supabase.rpc("request_cancellation", {
    p_order_id: orderId,
    p_reason: reason.slice(0, 1000),
  });

  if (error) {
    console.error("[cancellations] request refused:", error.message);
    // The database messages here are the policy text itself, written to be
    // read by a trader: "the goods have left and the freight is paid for".
    // Replacing them with something generic would take away the one thing
    // that explains the refusal.
    redirect(
      `/account/orders/${orderId}?refused=${encodeURIComponent(error.message.slice(0, 200))}`
    );
  }

  revalidatePath(`/account/orders/${orderId}`);
  redirect(`/account/orders/${orderId}?cancel=asked`);
}

export async function withdrawCancellation(formData: FormData): Promise<void> {
  const user = await currentUser();
  const orderId = String(formData.get("order_id") ?? "");
  const requestId = String(formData.get("request_id") ?? "");

  if (!user) redirect(`/sign-in?next=/account/orders/${orderId}`);
  if (!requestId) redirect(`/account/orders/${orderId}`);

  const supabase = await sessionClient();
  const { error } = await supabase.rpc("withdraw_cancellation", {
    p_id: requestId,
  });

  if (error) {
    console.error("[cancellations] withdraw refused:", error.message);
    redirect(`/account/orders/${orderId}?cancel=withdrawfailed`);
  }

  revalidatePath(`/account/orders/${orderId}`);
  redirect(`/account/orders/${orderId}?cancel=withdrawn`);
}
