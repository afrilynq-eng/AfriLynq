import ChangeLog from "@/components/carrier/ChangeLog";
import Link from "next/link";
import Image from "next/image";
import { redirect } from "next/navigation";
import CarrierShell, { Card, Note, inputClass, buttonClass } from "@/components/carrier/Shell";
import { DocumentUpload, LogoUpload } from "@/components/carrier/Uploads";
import { reference } from "@/lib/supabase-server";
import { COUNTRIES } from "@/lib/countries";
import {
  currentAgent,
  myRegistration,
  myDepots,
  myDocuments,
  myStanding,
  myChanges,
  insuranceWarning,
  isEditable,
  outstanding,
  logoUrl,
  MODES,
  DOCUMENT_KINDS,
  VERIFICATION,
} from "@/lib/delivery-agents";
import {
  saveCompany,
  saveLicences,
  saveInsurance,
  saveCapability,
  saveContacts,
  saveProfile,
  addDepot,
  removeDepot,
  removeDocument,
  submitRegistration,
} from "./actions";

export const dynamic = "force-dynamic";

/**
 * A delivery agent's own registration.
 *
 * Seven sections, each its own form that saves on its own. Not one long form
 * with a single save button: an agent gathering an insurance certificate and
 * a customs licence number is not going to finish in one sitting, and losing
 * forty filled fields to a closed laptop is how a registration gets
 * abandoned.
 *
 * What is missing is listed at the top rather than discovered one error at a
 * time when they press submit. The database still decides; the list here is
 * a copy of its rules, shown early as a courtesy.
 */

const money = (minor: number | null) =>
  minor == null ? "" : String(Math.round(minor / 100));

function Section({
  id,
  title,
  intro,
  children,
}: {
  id: string;
  title: string;
  intro?: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="mt-6 scroll-mt-24 overflow-hidden rounded-xl border border-sand-deep bg-white">
      <div className="border-b border-sand-deep px-6 py-4">
        <h2 className="text-[15px] font-extrabold">{title}</h2>
        {intro && (
          <p className="mt-1.5 max-w-2xl text-[12.5px] leading-relaxed text-stone">
            {intro}
          </p>
        )}
      </div>
      {children}
    </section>
  );
}

function Label({
  name,
  label,
  hint,
  children,
}: {
  name?: string;
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block" htmlFor={name}>
      <span className="text-[10px] font-extrabold tracking-[0.13em] text-stone uppercase">
        {label}
      </span>
      <div className="mt-2">{children}</div>
      {hint && <p className="mt-1.5 text-[12px] leading-relaxed text-stone">{hint}</p>}
    </label>
  );
}

export default async function RegistrationPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string; error?: string; refused?: string }>;
}) {
  const { saved, error, refused } = await searchParams;

  const agent = await currentAgent();
  if (!agent) redirect("/carrier/login");

  const registration = await myRegistration();
  if (!registration) redirect("/carrier/login");

  const [depots, documents, ref, standing, changes] = await Promise.all([
    myDepots(agent.carrierId),
    myDocuments(agent.carrierId),
    reference(),
    myStanding().catch(() => null),
    myChanges(agent.carrierId).catch(() => []),
  ]);

  // The thing that quietly takes an agent off the directory. Said here, in
  // front of them, rather than left to be worked out from the work drying
  // up.
  const warning = insuranceWarning(standing?.days_left ?? null);

  const editable = isEditable(registration.verification);
  const state = VERIFICATION[registration.verification] ?? VERIFICATION.draft;
  const missing = outstanding(registration, depots, documents);
  const logo = logoUrl(registration.logo_path);

  const countryName = new Map(COUNTRIES.map((c) => [c.code, c.name]));
  const kindLabel = new Map(DOCUMENT_KINDS.map((k) => [k.value, k.label]));

  const tone = {
    draft: "border-sand-deep bg-sand",
    wait: "border-gold bg-gold/8",
    ok: "border-[#2FA36B] bg-[#2FA36B]/8",
    bad: "border-[#C2453F] bg-[#C2453F]/6",
  }[state.tone];

  return (
    <CarrierShell
      account={{
        carrierId: agent.carrierId,
        carrierName: registration.name,
        userId: agent.userId,
        email: agent.email,
        roleTitle: agent.roleTitle,
      }}
      title="Your registration"
      intro="What we need before you can be given work, and where it stands with us."
    >
      {warning && (
        <p
          className={
            "mt-6 rounded-xl border-l-4 px-6 py-4 text-[13px] leading-relaxed text-ink " +
            (warning.tone === "bad"
              ? "border-[#C2453F] bg-[#C2453F]/6"
              : "border-gold bg-gold/8")
          }
        >
          <b>Insurance.</b> {warning.text}
        </p>
      )}

      <div className={`mt-6 rounded-xl border-l-4 px-6 py-4 ${tone}`}>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-[13.5px] font-extrabold text-forest">
            {state.label}
          </span>
          {registration.verification === "verified" && registration.slug && (
            <Link
              href={`/delivery-agents/${registration.slug}`}
              className="text-[12.5px] font-semibold text-forest hover:underline"
            >
              See your public page
            </Link>
          )}
        </div>
        <p className="mt-1.5 max-w-2xl text-[12.5px] leading-relaxed text-ink-soft">
          {state.note}
        </p>
        {registration.review_note && (
          <p className="mt-3 rounded-lg bg-white/70 px-4 py-3 text-[12.5px] leading-relaxed text-ink">
            <b>What we said:</b> {registration.review_note}
          </p>
        )}
      </div>

      <ChangeLog changes={changes} />

      {saved === "submitted" && (
        <p className="mt-4 rounded-lg border-l-4 border-[#2FA36B] bg-[#2FA36B]/8 px-4 py-3 text-[13px] text-ink">
          Sent. We will come back to you, usually within two working days.
        </p>
      )}
      {refused && (
        <p className="mt-4 rounded-lg border-l-4 border-[#C2453F] bg-[#C2453F]/5 px-4 py-3 text-[13px] text-ink">
          We could not send it: {refused}
        </p>
      )}
      {error === "locked" && (
        <p className="mt-4 rounded-lg border-l-4 border-gold bg-gold/8 px-4 py-3 text-[13px] text-ink">
          This registration is with us for review, so it cannot be changed
          right now. If something is wrong, tell us and we will send it back.
        </p>
      )}
      {error === "save" && (
        <p className="mt-4 rounded-lg border-l-4 border-[#C2453F] bg-[#C2453F]/5 px-4 py-3 text-[13px] text-ink">
          That section did not save. It has been logged at our end.
        </p>
      )}
      {error === "depot" && (
        <p className="mt-4 rounded-lg border-l-4 border-[#C2453F] bg-[#C2453F]/5 px-4 py-3 text-[13px] text-ink">
          A depot needs at least a street address and a country.
        </p>
      )}

      {editable && (
        <Card
          title={missing.length === 0 ? "Ready to send" : "Still needed"}
          count={missing.length === 0 ? undefined : String(missing.length)}
        >
          {missing.length === 0 ? (
            <div className="px-6 py-5">
              <p className="text-[13px] leading-relaxed text-ink-soft">
                Everything we must have is here. Send it and a person will
                check your documents. You will not be given work until that is
                done.
              </p>
              <form action={submitRegistration} className="mt-4">
                <button type="submit" className={buttonClass}>
                  Send it to AfriLynq
                </button>
              </form>
            </div>
          ) : (
            <div className="px-6 py-5">
              <ul className="list-disc space-y-1.5 pl-5 text-[13px] text-ink-soft">
                {missing.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
              <p className="mt-4 text-[12px] text-stone">
                Everything else on this page is optional, but the more we can
                see, the quicker the check goes.
              </p>
            </div>
          )}
        </Card>
      )}

      {/* 1. Company ------------------------------------------------ */}
      <Section
        id="company"
        title="1. Your company"
        intro="As it appears on your incorporation certificate. We check the name and number against the document you upload below."
      >
        <form action={saveCompany} className="grid gap-5 px-6 py-5 sm:grid-cols-2">
          <Label name="name" label="Trading name">
            <input
              id="name"
              name="name"
              defaultValue={registration.name}
              required
              disabled={!editable}
              className={inputClass}
            />
          </Label>

          <Label name="legal_name" label="Registered company name">
            <input
              id="legal_name"
              name="legal_name"
              defaultValue={registration.legal_name ?? ""}
              disabled={!editable}
              className={inputClass}
            />
          </Label>

          <Label name="country_code" label="Country of registration">
            <select
              id="country_code"
              name="country_code"
              defaultValue={registration.country_code ?? ""}
              disabled={!editable}
              className={inputClass}
            >
              <option value="">Choose a country</option>
              {COUNTRIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name}
                </option>
              ))}
            </select>
          </Label>

          <Label name="registration_number" label="Registration number">
            <input
              id="registration_number"
              name="registration_number"
              defaultValue={registration.registration_number ?? ""}
              disabled={!editable}
              className={inputClass}
            />
          </Label>

          <Label name="tax_id" label="Tax identification number" hint="Not published.">
            <input
              id="tax_id"
              name="tax_id"
              defaultValue={registration.tax_id ?? ""}
              disabled={!editable}
              className={inputClass}
            />
          </Label>

          <Label name="trading_since" label="Trading since" hint="The year you started.">
            <input
              id="trading_since"
              name="trading_since"
              type="number"
              min={1900}
              max={new Date().getFullYear()}
              defaultValue={registration.trading_since ?? ""}
              disabled={!editable}
              className={inputClass}
            />
          </Label>

          {editable && (
            <div className="sm:col-span-2">
              <button type="submit" className={buttonClass}>
                Save this section
              </button>
              {saved === "company" && (
                <span className="ml-3 text-[12.5px] text-[#1d7a4c]">Saved</span>
              )}
            </div>
          )}
        </form>
      </Section>

      {/* 2. Licences ----------------------------------------------- */}
      <Section
        id="licences"
        title="2. Licences and registrations"
        intro="Fill in whichever apply to what you run. We check the numbers and we do not publish them: your public page says only that you hold each one."
      >
        <form action={saveLicences} className="grid gap-5 px-6 py-5 sm:grid-cols-2">
          <Label
            name="freight_council_number"
            label="Freight forwarding council"
            hint="CRFFN in Nigeria, or your country's equivalent."
          >
            <input
              id="freight_council_number"
              name="freight_council_number"
              defaultValue={registration.freight_council_number ?? ""}
              disabled={!editable}
              className={inputClass}
            />
          </Label>

          <Label name="customs_licence_number" label="Customs agent licence">
            <input
              id="customs_licence_number"
              name="customs_licence_number"
              defaultValue={registration.customs_licence_number ?? ""}
              disabled={!editable}
              className={inputClass}
            />
          </Label>

          <Label
            name="air_freight_number"
            label="Air cargo accreditation"
            hint="IATA agent code, or the civil aviation authority registration where you operate."
          >
            <input
              id="air_freight_number"
              name="air_freight_number"
              defaultValue={registration.air_freight_number ?? ""}
              disabled={!editable}
              className={inputClass}
            />
          </Label>

          <Label name="trade_body" label="Trade body" hint="Any association you belong to.">
            <input
              id="trade_body"
              name="trade_body"
              defaultValue={registration.trade_body ?? ""}
              disabled={!editable}
              className={inputClass}
            />
          </Label>

          {editable && (
            <div className="sm:col-span-2">
              <button type="submit" className={buttonClass}>
                Save this section
              </button>
              {saved === "licences" && (
                <span className="ml-3 text-[12.5px] text-[#1d7a4c]">Saved</span>
              )}
            </div>
          )}
        </form>
      </Section>

      {/* 3. Insurance ---------------------------------------------- */}
      <Section
        id="insurance"
        title="3. Insurance"
        intro="The section we do not waive. We hold the expiry date and act on it: the day the policy lapses you come off the directory and out of the job picker, with nobody having to notice."
      >
        <form action={saveInsurance} className="grid gap-5 px-6 py-5 sm:grid-cols-2">
          <Label name="insurer" label="Insurer">
            <input
              id="insurer"
              name="insurer"
              defaultValue={registration.insurer ?? ""}
              disabled={!editable}
              className={inputClass}
            />
          </Label>

          <Label
            name="insurance_policy_number"
            label="Policy number"
            hint="Held by us, never published."
          >
            <input
              id="insurance_policy_number"
              name="insurance_policy_number"
              defaultValue={registration.insurance_policy_number ?? ""}
              disabled={!editable}
              className={inputClass}
            />
          </Label>

          <Label
            name="liability_limit"
            label="Liability limit"
            hint="The most your policy pays on one claim, in whole units."
          >
            <input
              id="liability_limit"
              name="liability_limit"
              inputMode="decimal"
              defaultValue={money(registration.liability_limit_minor)}
              disabled={!editable}
              className={inputClass}
            />
          </Label>

          <Label
            name="goods_in_transit"
            label="Goods in transit cover"
            hint="If it is separate from the above."
          >
            <input
              id="goods_in_transit"
              name="goods_in_transit"
              inputMode="decimal"
              defaultValue={money(registration.goods_in_transit_minor)}
              disabled={!editable}
              className={inputClass}
            />
          </Label>

          <Label name="insurance_currency" label="Currency">
            <select
              id="insurance_currency"
              name="insurance_currency"
              defaultValue={registration.insurance_currency ?? "GBP"}
              disabled={!editable}
              className={inputClass}
            >
              <option value="">Choose</option>
              {ref.currencies.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} . {c.name}
                </option>
              ))}
            </select>
          </Label>

          <Label
            name="insurance_expires_on"
            label="Policy expires on"
            hint="Put a renewal reminder in your own diary. We will not chase you."
          >
            <input
              id="insurance_expires_on"
              name="insurance_expires_on"
              type="date"
              defaultValue={registration.insurance_expires_on ?? ""}
              disabled={!editable}
              className={inputClass}
            />
          </Label>

          <div className="sm:col-span-2">
            <Label
              name="trading_conditions"
              label="Your trading conditions"
              hint="BIFA, RHA, your own, or the convention you contract under. Shown on your public page so a buyer knows what terms apply."
            >
              <input
                id="trading_conditions"
                name="trading_conditions"
                defaultValue={registration.trading_conditions ?? ""}
                disabled={!editable}
                className={inputClass}
              />
            </Label>
          </div>

          {editable && (
            <div className="sm:col-span-2">
              <button type="submit" className={buttonClass}>
                Save this section
              </button>
              {saved === "insurance" && (
                <span className="ml-3 text-[12.5px] text-[#1d7a4c]">Saved</span>
              )}
            </div>
          )}
        </form>

        <Note title="Why the limit matters more than it looks">
          Carrier liability is usually capped by weight rather than by value:
          8.33 SDR per kilo by road under CMR, 22 by air under Montreal. A
          light, valuable load can be worth far more than the cover. We show
          your limit publicly so a buyer can see that before booking rather
          than after a loss.
        </Note>
      </Section>

      {/* 4. Capability --------------------------------------------- */}
      <Section
        id="capability"
        title="4. What you carry"
        intro="This is what the job picker reads. An agent who does not run air freight is never shown an air job."
      >
        <form action={saveCapability} className="grid gap-5 px-6 py-5 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <span className="text-[10px] font-extrabold tracking-[0.13em] text-stone uppercase">
              Modes you run
            </span>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              {MODES.map((m) => (
                <label
                  key={m.value}
                  className="flex cursor-pointer gap-3 rounded-lg border border-sand-deep bg-sand px-4 py-3"
                >
                  <input
                    type="checkbox"
                    name="modes"
                    value={m.value}
                    defaultChecked={(registration.modes ?? []).includes(m.value)}
                    disabled={!editable}
                    className="mt-1 h-4 w-4 shrink-0 accent-[#1B5E3A]"
                  />
                  <span>
                    <span className="block text-[13px] font-bold text-ink">
                      {m.label}
                    </span>
                    <span className="mt-0.5 block text-[11.5px] leading-relaxed text-stone">
                      {m.hint}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </div>

          <div className="sm:col-span-2">
            <label className="flex cursor-pointer gap-3 rounded-lg border border-sand-deep bg-sand px-4 py-3">
              <input
                type="checkbox"
                name="chilled"
                defaultChecked={registration.chilled}
                disabled={!editable}
                className="mt-1 h-4 w-4 shrink-0 accent-[#1B5E3A]"
              />
              <span>
                <span className="block text-[13px] font-bold text-ink">
                  Temperature controlled
                </span>
                <span className="mt-0.5 block text-[11.5px] leading-relaxed text-stone">
                  Tick only if you can hold a chilled chain the whole way, not
                  just at one end. Most of what moves here is fresh produce.
                </span>
              </span>
            </label>
          </div>

          <Label name="transit_days_min" label="Typical transit, fastest">
            <input
              id="transit_days_min"
              name="transit_days_min"
              type="number"
              min={0}
              max={200}
              defaultValue={registration.transit_days_min ?? ""}
              disabled={!editable}
              className={inputClass}
            />
          </Label>

          <Label name="transit_days_max" label="Typical transit, slowest">
            <input
              id="transit_days_max"
              name="transit_days_max"
              type="number"
              min={0}
              max={200}
              defaultValue={registration.transit_days_max ?? ""}
              disabled={!editable}
              className={inputClass}
            />
          </Label>

          <Label
            name="collection_notice_hours"
            label="Notice you need, in hours"
            hint="From us telling you a load is ready to you being able to take it."
          >
            <input
              id="collection_notice_hours"
              name="collection_notice_hours"
              type="number"
              min={0}
              max={720}
              defaultValue={registration.collection_notice_hours ?? ""}
              disabled={!editable}
              className={inputClass}
            />
          </Label>

          <Label
            name="will_not_carry"
            label="What you will not carry"
            hint="Better said now than at the depot door."
          >
            <input
              id="will_not_carry"
              name="will_not_carry"
              defaultValue={registration.will_not_carry ?? ""}
              disabled={!editable}
              className={inputClass}
            />
          </Label>

          <Label
            name="origin_countries"
            label="Countries you collect from"
            hint="Two letter codes separated by commas, such as NG, GH, KE."
          >
            <input
              id="origin_countries"
              name="origin_countries"
              defaultValue={(registration.origin_countries ?? [])
                .map((c) => c.trim())
                .join(", ")}
              disabled={!editable}
              className={inputClass}
            />
          </Label>

          <Label
            name="destination_countries"
            label="Countries you deliver to"
            hint="Same format, such as GB, NL, DE."
          >
            <input
              id="destination_countries"
              name="destination_countries"
              defaultValue={(registration.destination_countries ?? [])
                .map((c) => c.trim())
                .join(", ")}
              disabled={!editable}
              className={inputClass}
            />
          </Label>

          {editable && (
            <div className="sm:col-span-2">
              <button type="submit" className={buttonClass}>
                Save this section
              </button>
              {saved === "capability" && (
                <span className="ml-3 text-[12.5px] text-[#1d7a4c]">Saved</span>
              )}
            </div>
          )}
        </form>
      </Section>

      {/* 5. Depots -------------------------------------------------- */}
      <Section
        id="depots"
        title="5. Where suppliers deliver to you"
        intro="At least one. The supplier brings the goods to you, so this address goes to them. Coordinates are optional but they are what puts you at the top of the list for a nearby supplier."
      >
        {depots.length > 0 && (
          <ul className="divide-y divide-sand-deep">
            {depots.map((d) => (
              <li key={d.id} className="flex flex-wrap items-start gap-4 px-6 py-4">
                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px] font-bold text-ink">
                    {d.label ?? d.city ?? "Depot"}
                  </p>
                  <p className="mt-0.5 text-[12.5px] leading-relaxed text-stone">
                    {d.address}
                    {d.city ? `, ${d.city}` : ""}
                    {d.country_code
                      ? `, ${countryName.get(d.country_code) ?? d.country_code}`
                      : ""}
                  </p>
                  <p className="mt-0.5 text-[11.5px] text-stone">
                    {d.latitude != null && d.longitude != null
                      ? `${d.latitude}, ${d.longitude}`
                      : "No coordinates, so this depot cannot be sorted by distance"}
                  </p>
                </div>
                {editable && (
                  <form action={removeDepot}>
                    <input type="hidden" name="depot_id" value={d.id} />
                    <button
                      type="submit"
                      className="rounded-lg border border-sand-deep px-3 py-1.5 text-[12px] font-bold text-ink-soft hover:bg-sand"
                    >
                      Remove
                    </button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}

        {editable && (
          <form
            action={addDepot}
            className="grid gap-5 border-t border-sand-deep px-6 py-5 sm:grid-cols-2"
          >
            <Label name="label" label="Name it" hint="Lagos yard, Tema warehouse.">
              <input id="label" name="label" className={inputClass} />
            </Label>

            <Label name="city" label="City">
              <input id="city" name="city" className={inputClass} />
            </Label>

            <div className="sm:col-span-2">
              <Label name="address" label="Street address">
                <input id="address" name="address" required className={inputClass} />
              </Label>
            </div>

            <Label name="depot_country" label="Country">
              <select
                id="depot_country"
                name="country_code"
                required
                defaultValue=""
                className={inputClass}
              >
                <option value="" disabled>
                  Choose a country
                </option>
                {COUNTRIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Label>

            <div className="grid gap-5 sm:grid-cols-2">
              <Label name="latitude" label="Latitude">
                <input
                  id="latitude"
                  name="latitude"
                  inputMode="decimal"
                  placeholder="6.4541"
                  className={inputClass}
                />
              </Label>
              <Label name="longitude" label="Longitude">
                <input
                  id="longitude"
                  name="longitude"
                  inputMode="decimal"
                  placeholder="3.3947"
                  className={inputClass}
                />
              </Label>
            </div>

            <div className="sm:col-span-2">
              <button type="submit" className={buttonClass}>
                Add this depot
              </button>
              <p className="mt-2 text-[12px] text-stone">
                To get the coordinates: open the address in Google Maps, right
                click the pin, and the two numbers at the top of the menu are
                the latitude and the longitude in that order.
              </p>
            </div>
          </form>
        )}
      </Section>

      {/* 6. Contacts ------------------------------------------------ */}
      <Section
        id="contacts"
        title="6. Who we call"
        intro="One person for the day to day, and one for when something has gone wrong at an inconvenient hour. Neither appears on your public page."
      >
        <form action={saveContacts} className="grid gap-5 px-6 py-5 sm:grid-cols-2">
          <Label name="ops_contact_name" label="Operations contact">
            <input
              id="ops_contact_name"
              name="ops_contact_name"
              defaultValue={registration.ops_contact_name ?? ""}
              disabled={!editable}
              className={inputClass}
            />
          </Label>

          <Label name="ops_contact_phone" label="Their phone number">
            <input
              id="ops_contact_phone"
              name="ops_contact_phone"
              type="tel"
              defaultValue={registration.ops_contact_phone ?? ""}
              disabled={!editable}
              className={inputClass}
            />
          </Label>

          <Label
            name="escalation_name"
            label="Escalation contact"
            hint="Who we reach when a shipment is stuck and the operations contact is not answering."
          >
            <input
              id="escalation_name"
              name="escalation_name"
              defaultValue={registration.escalation_name ?? ""}
              disabled={!editable}
              className={inputClass}
            />
          </Label>

          <Label
            name="escalation_hours"
            label="When they are reachable"
            hint="Such as 24 hours, or weekdays 07:00 to 20:00 WAT."
          >
            <input
              id="escalation_hours"
              name="escalation_hours"
              defaultValue={registration.escalation_hours ?? ""}
              disabled={!editable}
              className={inputClass}
            />
          </Label>

          <Label name="contact_email" label="Company email">
            <input
              id="contact_email"
              name="contact_email"
              type="email"
              defaultValue={registration.contact_email ?? ""}
              disabled={!editable}
              className={inputClass}
            />
          </Label>

          <Label name="website" label="Website">
            <input
              id="website"
              name="website"
              type="url"
              placeholder="https://"
              defaultValue={registration.website ?? ""}
              disabled={!editable}
              className={inputClass}
            />
          </Label>

          {editable && (
            <div className="sm:col-span-2">
              <button type="submit" className={buttonClass}>
                Save this section
              </button>
              {saved === "contacts" && (
                <span className="ml-3 text-[12.5px] text-[#1d7a4c]">Saved</span>
              )}
            </div>
          )}
        </form>
      </Section>

      {/* 7. Public profile ------------------------------------------ */}
      <Section
        id="profile"
        title="7. Your public page"
        intro="What a buyer reads when they click your name in the directory. Say what you actually do well rather than what every logistics company says."
      >
        <div className="px-6 py-5">
          <form action={saveProfile}>
            <Label
              name="summary"
              label="About your company"
              hint="Two or three sentences. Routes you know, what you handle, anything that makes you the right choice for produce."
            >
              <textarea
                id="summary"
                name="summary"
                rows={4}
                maxLength={600}
                defaultValue={registration.summary ?? ""}
                disabled={!editable}
                className={inputClass}
              />
            </Label>
            {editable && (
              <div className="mt-4">
                <button type="submit" className={buttonClass}>
                  Save this section
                </button>
                {saved === "profile" && (
                  <span className="ml-3 text-[12.5px] text-[#1d7a4c]">Saved</span>
                )}
              </div>
            )}
          </form>

          {logo && (
            <div className="mt-6 flex items-center gap-3">
              <Image
                src={logo}
                alt=""
                width={48}
                height={48}
                unoptimized
                className="h-12 w-12 rounded-lg border border-sand-deep bg-white object-contain p-1"
              />
              <span className="text-[12.5px] text-stone">Your current logo</span>
            </div>
          )}

          {editable && <LogoUpload current={registration.logo_path} />}
        </div>
      </Section>

      {/* 8. Documents ----------------------------------------------- */}
      <Section
        id="documents"
        title="8. Documents"
        intro="The insurance certificate is required. The rest help us finish the check quickly. Only AfriLynq sees these; they are not public and other agents cannot read them."
      >
        {documents.length > 0 && (
          <ul className="divide-y divide-sand-deep">
            {documents.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-4 px-6 py-4">
                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px] font-bold text-ink">
                    {kindLabel.get(d.kind) ?? d.kind}
                  </p>
                  <p className="mt-0.5 truncate text-[12.5px] text-stone">
                    {d.file_name ?? d.storage_path}
                    {d.expires_on ? ` . expires ${d.expires_on}` : ""}
                  </p>
                </div>
                {editable && (
                  <form action={removeDocument}>
                    <input type="hidden" name="document_id" value={d.id} />
                    <input type="hidden" name="storage_path" value={d.storage_path} />
                    <button
                      type="submit"
                      className="rounded-lg border border-sand-deep px-3 py-1.5 text-[12px] font-bold text-ink-soft hover:bg-sand"
                    >
                      Remove
                    </button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}

        {editable ? (
          <div className="border-t border-sand-deep">
            <DocumentUpload />
          </div>
        ) : (
          <p className="px-6 py-5 text-[13px] text-stone">
            Documents cannot be changed while the registration is with us.
          </p>
        )}
      </Section>

      {registration.verification === "verified" && (
        <p className="mt-8 text-[13px] text-stone">
          <Link href="/carrier" className="font-semibold text-forest hover:underline">
            Go to your jobs
          </Link>
        </p>
      )}
    </CarrierShell>
  );
}
