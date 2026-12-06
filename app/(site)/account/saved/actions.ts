"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sessionClient, currentUser } from "@/lib/supabase-server";

/**
 * Saving and unsaving a supplier.
 *
 * save_supplier() and unsave_supplier() do the work. They refuse a supplier
 * who is not publicly listed, so an id picked up elsewhere cannot be used to
 * find out whether a given company is on the platform, and they treat a
 * second save as a no-op rather than an error, which is what makes the button
 * safe to press twice or on two tabs.
 *
 * Both actions take the path to return to, so the button works the same from
 * the directory, a supplier's page and the shortlist itself.
 */

/** Only ever back to a path on this site. */
function safeReturn(value: FormDataEntryValue | null): string {
  const path = String(value ?? "");
  if (!path.startsWith("/") || path.startsWith("//")) return "/account/saved";
  return path;
}

export async function saveSupplier(formData: FormData): Promise<void> {
  const back = safeReturn(formData.get("return_to"));
  const companyId = String(formData.get("company_id") ?? "");

  const user = await currentUser();
  if (!user) redirect(`/sign-in?next=${encodeURIComponent(back)}`);
  if (!companyId) redirect(back);

  const supabase = await sessionClient();
  const { error } = await supabase.rpc("save_supplier", {
    p_company_id: companyId,
    p_note: String(formData.get("note") ?? "") || null,
  });

  if (error) {
    console.error("[saved] save refused:", error.message);
    redirect(`${back}${back.includes("?") ? "&" : "?"}saved=failed`);
  }

  revalidatePath(back);
  revalidatePath("/account/saved");
  redirect(back);
}

export async function unsaveSupplier(formData: FormData): Promise<void> {
  const back = safeReturn(formData.get("return_to"));
  const companyId = String(formData.get("company_id") ?? "");

  const user = await currentUser();
  if (!user) redirect(`/sign-in?next=${encodeURIComponent(back)}`);
  if (!companyId) redirect(back);

  const supabase = await sessionClient();
  const { error } = await supabase.rpc("unsave_supplier", {
    p_company_id: companyId,
  });

  if (error) {
    console.error("[saved] unsave refused:", error.message);
    redirect(`${back}${back.includes("?") ? "&" : "?"}saved=failed`);
  }

  revalidatePath(back);
  revalidatePath("/account/saved");
  redirect(back);
}

/**
 * The note on a saved supplier.
 *
 * Written straight to the table rather than through save_supplier, because
 * the row already exists and the policy is the right check here: a note can
 * only be changed on a row whose user_id is yours.
 */
export async function saveNote(formData: FormData): Promise<void> {
  const companyId = String(formData.get("company_id") ?? "");
  const note = String(formData.get("note") ?? "").trim().slice(0, 500);

  const user = await currentUser();
  if (!user) redirect("/sign-in?next=/account/saved");
  if (!companyId) redirect("/account/saved");

  const supabase = await sessionClient();
  const { error } = await supabase
    .from("saved_suppliers")
    .update({ note: note || null })
    .eq("company_id", companyId);

  if (error) {
    console.error("[saved] note refused:", error.message);
    redirect("/account/saved?saved=failed");
  }

  revalidatePath("/account/saved");
  redirect("/account/saved?saved=note");
}
