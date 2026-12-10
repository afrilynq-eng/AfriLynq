"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sessionClient, currentUser } from "@/lib/supabase-server";

/**
 * Asking for a placement, and calling one off.
 *
 * Thin by design. request_promotion checks that the listing is the
 * supplier's own and actually live, copies the price off the plan so a
 * later price change cannot rewrite what somebody agreed to, and refuses a
 * second request on a listing that already has one.
 *
 * Nothing here touches status, dates or payment. There is no grant that
 * would let it: `authenticated` has select on promotions and nothing more,
 * so the only route to a live placement is an administrator confirming the
 * money arrived.
 */

export async function requestPromotion(formData: FormData): Promise<void> {
  const user = await currentUser();
  if (!user) redirect("/sign-in?next=/account/promote");

  const productId = String(formData.get("product_id") ?? "");
  const planId = String(formData.get("plan_id") ?? "");
  const preferred = String(formData.get("preferred_start") ?? "").trim();

  if (!productId || !planId) {
    redirect("/account/promote?notice=incomplete");
  }

  const supabase = await sessionClient();
  const { error } = await supabase.rpc("request_promotion", {
    p_product_id: productId,
    p_plan_id: planId,
    p_preferred_start: preferred || null,
  });

  if (error) {
    console.error("[promote] request refused:", error.message);
    // The database messages here were written for the supplier to read:
    // "that listing is not live yet", "there is already a request waiting".
    // Replacing them with something generic would take away the one thing
    // that tells them what to do next.
    redirect(
      `/account/promote?refused=${encodeURIComponent(error.message.slice(0, 160))}`
    );
  }

  revalidatePath("/account/promote");
  redirect("/account/promote?notice=requested");
}

export async function cancelPromotion(formData: FormData): Promise<void> {
  const user = await currentUser();
  if (!user) redirect("/sign-in?next=/account/promote");

  const id = String(formData.get("promotion_id") ?? "");
  if (!id) redirect("/account/promote");

  const supabase = await sessionClient();
  const { error } = await supabase.rpc("cancel_promotion", { p_id: id });

  if (error) {
    console.error("[promote] cancel refused:", error.message);
    redirect("/account/promote?notice=cancelfailed");
  }

  revalidatePath("/account/promote");
  redirect("/account/promote?notice=cancelled");
}
