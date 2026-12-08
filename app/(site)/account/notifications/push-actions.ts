"use server";

import { revalidatePath } from "next/cache";
import { currentUser, sessionClient } from "@/lib/supabase-server";

/**
 * Registering and forgetting a device.
 *
 * Separate from actions.ts because these return a value to the browser
 * rather than redirecting: PushToggle has to know whether the server
 * accepted the subscription, and unsubscribe the browser again if it did
 * not. A device the browser thinks is registered and the server has never
 * heard of is a device that looks switched on and stays silent.
 *
 * Everything goes through the user's own session, so the policy on
 * push_subscriptions decides whose row this is. Nothing here trusts the
 * browser about which account it belongs to.
 */

type Result = { ok: true } | { ok: false; message: string };

export async function registerDevice(input: {
  endpoint: string;
  p256dh: string;
  auth: string;
  label: string;
}): Promise<Result> {
  const user = await currentUser();
  if (!user) return { ok: false, message: "Sign in again to turn on alerts." };

  if (!input.endpoint || !input.p256dh || !input.auth) {
    return { ok: false, message: "This browser did not supply a usable subscription." };
  }

  // The endpoint is a URL on a push service. Checking the shape costs
  // nothing and keeps obvious rubbish out of a table the sender iterates.
  if (!/^https:\/\//.test(input.endpoint)) {
    return { ok: false, message: "That subscription does not look valid." };
  }

  const supabase = await sessionClient();
  const { error } = await supabase.rpc("register_push_subscription", {
    p_endpoint: input.endpoint,
    p_p256dh: input.p256dh,
    p_auth: input.auth,
    p_label: input.label.slice(0, 80),
  });

  if (error) {
    console.error("[push] could not register a device:", error.message);
    return { ok: false, message: "We could not save this device. Try again." };
  }

  revalidatePath("/account/notifications");
  return { ok: true };
}

export async function forgetDevice(endpoint: string): Promise<Result> {
  const user = await currentUser();
  if (!user) return { ok: false, message: "Sign in again." };

  const supabase = await sessionClient();
  const { error } = await supabase.rpc("remove_push_subscription", {
    p_endpoint: endpoint,
  });

  if (error) {
    console.error("[push] could not remove a device:", error.message);
    return { ok: false, message: "We could not remove this device." };
  }

  revalidatePath("/account/notifications");
  return { ok: true };
}
