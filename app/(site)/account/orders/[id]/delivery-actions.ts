"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sessionClient } from "@/lib/supabase-server";

/**
 * The two ways to answer "who is carrying this".
 *
 * Both are thin. Everything that decides whether a choice is allowed lives
 * in the database: whether the caller is on the order, whether the agent
 * covers the route, and which side is recorded as having put an outside
 * company forward. That last one is worked out from the session and is
 * deliberately not something this layer can pass in.
 */

export async function pickAgent(formData: FormData): Promise<void> {
  const orderId = String(formData.get("order_id") ?? "");
  const carrierId = String(formData.get("carrier_id") ?? "");
  if (!orderId || !carrierId) redirect("/account/orders");

  const supabase = await sessionClient();
  const { error } = await supabase.rpc("choose_afrilynq_agent", {
    p_order_id: orderId,
    p_carrier_id: carrierId,
  });

  if (error) {
    console.error("[delivery] agent refused:", error.message);
    redirect(`/account/orders/${orderId}?delivery=refused`);
  }

  revalidatePath(`/account/orders/${orderId}`);
  redirect(`/account/orders/${orderId}?delivery=agent`);
}

export async function pickOutside(formData: FormData): Promise<void> {
  const orderId = String(formData.get("order_id") ?? "");
  const name = String(formData.get("outside_name") ?? "").trim();
  if (!orderId) redirect("/account/orders");
  if (!name) redirect(`/account/orders/${orderId}?delivery=noname`);

  const days = Number(formData.get("outside_transit_days"));

  const supabase = await sessionClient();
  const { error } = await supabase.rpc("choose_outside_carrier", {
    p_order_id: orderId,
    p_name: name,
    p_origin_port: String(formData.get("outside_origin_port") ?? "").trim() || null,
    p_destination_port:
      String(formData.get("outside_destination_port") ?? "").trim() || null,
    p_transit_days: Number.isFinite(days) && days > 0 ? Math.round(days) : null,
    p_contact: String(formData.get("outside_contact") ?? "").trim() || null,
  });

  if (error) {
    console.error("[delivery] outside carrier refused:", error.message);
    redirect(`/account/orders/${orderId}?delivery=refused`);
  }

  revalidatePath(`/account/orders/${orderId}`);
  redirect(`/account/orders/${orderId}?delivery=outside`);
}
