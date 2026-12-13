/**
 * VAT on what AfriLynq charges.
 *
 * The whole model rests on one assumption, stated here as well as in the
 * migration because it is the thing somebody will need to know:
 *
 *   AfriLynq is an agent. It charges VAT on its own fees, not on the goods.
 *
 * That is the ordinary shape of a marketplace and the far lower exposure.
 * It is also an accountant's determination rather than a developer's, which
 * is why supply_basis is a setting and not a constant.
 *
 * Nothing here decides a rate. app.vat_treatment does, in the database,
 * because the rate depends on the date and on where the customer belongs,
 * and a second copy of that logic in TypeScript would disagree with the
 * first one within a month.
 */

import { sessionClient, isConfigured } from "@/lib/supabase-server";

export interface VatSettings {
  is_registered: boolean;
  vat_number: string | null;
  home_country: string;
  registered_from: string | null;
  supply_basis: "agent" | "principal";
  invoice_note: string | null;
}

export interface FeeVat {
  net_minor: number;
  vat_minor: number;
  gross_minor: number;
  percent: number;
  treatment: string;
  note: string;
}

/**
 * How each treatment reads on an invoice.
 *
 * "0%" on its own looks like a mistake somebody will query. Saying which
 * of the situations it is turns a confusing number into an explanation.
 */
export const TREATMENT: Record<string, { label: string; short: string }> = {
  not_registered: {
    label: "No VAT charged",
    short: "AfriLynq is not currently registered for VAT.",
  },
  standard: { label: "VAT", short: "Standard rate, United Kingdom." },
  outside_scope: {
    label: "Outside the scope of UK VAT",
    short:
      "The place of supply is where you belong, so no UK VAT is charged. Any tax due is accounted for under your own country's rules.",
  },
  review: {
    label: "VAT, to be confirmed",
    short: "Charged at the UK rate. AfriLynq is checking the treatment on this one.",
  },
  no_rate: {
    label: "No rate on file",
    short: "We could not find a VAT rate for that date. Please tell us.",
  },
};

export async function vatSettings(): Promise<VatSettings | null> {
  if (!isConfigured()) return null;
  const supabase = await sessionClient();

  const { data } = await supabase
    .from("vat_settings")
    .select("is_registered, vat_number, home_country, registered_from, supply_basis, invoice_note")
    .eq("id", 1)
    .maybeSingle();

  return (data as unknown as VatSettings | null) ?? null;
}

/**
 * What VAT falls on a fee of this size for a customer in this country.
 *
 * Asked of the database every time rather than cached, because the answer
 * depends on a registration flag that can change between one page load and
 * the next, and charging VAT a business is not registered for is worse
 * than a slow page.
 */
export async function feeVat(
  netMinor: number,
  customerCountry: string,
  customerIsBusiness = true
): Promise<FeeVat | null> {
  if (!isConfigured()) return null;
  const supabase = await sessionClient();

  const { data, error } = await supabase.rpc("fee_vat", {
    p_net_minor: netMinor,
    p_customer_country: customerCountry,
    p_customer_is_business: customerIsBusiness,
  });

  if (error) {
    console.error("[vat] could not work out the VAT:", error.message);
    return null;
  }

  const rows = (data as unknown as FeeVat[]) ?? [];
  return rows[0] ?? null;
}

export interface VatRate {
  id: string;
  country: string;
  code: string;
  percent: number;
  valid_from: string;
  valid_to: string | null;
}

export async function vatRates(): Promise<VatRate[]> {
  if (!isConfigured()) return [];
  const supabase = await sessionClient();

  const { data } = await supabase
    .from("vat_rates")
    .select("id, country, code, percent, valid_from, valid_to")
    .order("valid_from", { ascending: false });

  return (data as unknown as VatRate[]) ?? [];
}
