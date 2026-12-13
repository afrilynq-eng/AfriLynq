"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sessionClient, requireAdmin } from "@/lib/supabase-server";

/**
 * Turning VAT on and off.
 *
 * Runs through the signed in session rather than the service key, like
 * every other decision that changes what customers are charged, so the
 * database's own admin check is doing real work.
 *
 * Switching this on starts adding 20 percent to UK invoices, so the only
 * guard that matters is the one in the database: a registered business has
 * to have its number on file. It is checked here too, so the admin gets a
 * page back instead of an exception.
 */
export async function saveVat(formData: FormData): Promise<void> {
  const admin = await requireAdmin();
  if (!admin) redirect("/admin/login");

  const registered = String(formData.get("is_registered") ?? "") === "yes";
  const number = String(formData.get("vat_number") ?? "").trim();
  const from = String(formData.get("registered_from") ?? "").trim();
  const note = String(formData.get("invoice_note") ?? "").trim();
  const basis = String(formData.get("supply_basis") ?? "").trim();

  if (registered && !number) {
    redirect("/admin/vat?notice=neednumber");
  }

  if (basis && !["agent", "principal"].includes(basis)) {
    redirect("/admin/vat?notice=unknown");
  }

  const supabase = await sessionClient();
  const { error } = await supabase.rpc("set_vat_settings", {
    p_is_registered: registered,
    p_vat_number: number || null,
    p_registered_from: from || null,
    p_invoice_note: note || null,
    p_supply_basis: basis || null,
  });

  if (error) {
    console.error("[admin] VAT settings refused:", error.message);
    redirect(`/admin/vat?refused=${encodeURIComponent(error.message.slice(0, 160))}`);
  }

  // Every page that quotes a fee has to change at the same moment.
  revalidatePath("/admin/vat");
  revalidatePath("/account/promote");
  revalidatePath("/pricing");
  redirect(`/admin/vat?notice=${registered ? "on" : "off"}`);
}
