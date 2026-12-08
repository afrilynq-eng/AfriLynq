"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { currentUser, sessionClient } from "@/lib/supabase-server";

/**
 * Marking them read.
 *
 * Through the user's own session, so the update policy written in
 * September (user_id = auth.uid(), with the same check on the way in) is
 * what limits it. There is no filter here saying whose rows to touch
 * because there does not need to be: the policy will not let this reach
 * anybody else's, and a filter written here could drift from it.
 */
export async function markAllRead(): Promise<void> {
  const user = await currentUser();
  if (!user) redirect("/sign-in");

  const supabase = await sessionClient();
  const { error } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .is("read_at", null);

  if (error) console.error("[notifications] could not mark read", error.message);

  revalidatePath("/account/notifications");
  revalidatePath("/account");
}

/**
 * Which emails this person wants.
 *
 * Checkboxes send nothing when unticked, so every group is read as a
 * present-or-absent question rather than merged with what was there before.
 * Anything else would make unticking a box impossible: the absent value
 * would be treated as "leave it alone" and the switch would never turn off.
 *
 * None of this touches whether the notification is recorded. The row is
 * always written. These settings decide only whether an email follows it,
 * which is what the page says they do.
 */
export async function saveNotificationSettings(formData: FormData): Promise<void> {
  const user = await currentUser();
  if (!user) redirect("/sign-in?next=/account/notifications");

  const on = (name: string) => formData.get(name) !== null;

  const supabase = await sessionClient();
  const { error } = await supabase.rpc("set_notification_settings", {
    p_email_orders: on("email_orders"),
    p_email_money: on("email_money"),
    p_email_problems: on("email_problems"),
    p_email_messages: on("email_messages"),
    p_email_product: on("email_product"),
  });

  if (error) {
    console.error("[notifications] could not save settings", error.message);
    redirect("/account/notifications?settings=failed");
  }

  revalidatePath("/account/notifications");
  redirect("/account/notifications?settings=saved");
}

/** Silence for a while, without losing the settings underneath. */
export async function pauseEmail(formData: FormData): Promise<void> {
  const user = await currentUser();
  if (!user) redirect("/sign-in?next=/account/notifications");

  const days = Number(formData.get("days") ?? 7);
  const allowed = [3, 7, 14, 30];
  const until = new Date(
    Date.now() + (allowed.includes(days) ? days : 7) * 86_400_000
  ).toISOString();

  const supabase = await sessionClient();
  const { error } = await supabase.rpc("set_notification_settings", {
    p_paused_until: until,
  });

  if (error) {
    console.error("[notifications] could not pause", error.message);
    redirect("/account/notifications?settings=failed");
  }

  revalidatePath("/account/notifications");
  redirect("/account/notifications?settings=paused");
}

export async function resumeEmail(): Promise<void> {
  const user = await currentUser();
  if (!user) redirect("/sign-in?next=/account/notifications");

  const supabase = await sessionClient();
  const { error } = await supabase.rpc("set_notification_settings", {
    p_clear_pause: true,
  });

  if (error) {
    console.error("[notifications] could not resume", error.message);
    redirect("/account/notifications?settings=failed");
  }

  revalidatePath("/account/notifications");
  redirect("/account/notifications?settings=resumed");
}
