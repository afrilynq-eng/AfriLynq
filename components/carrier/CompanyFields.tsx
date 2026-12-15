import { COUNTRIES } from "@/lib/countries";

/**
 * The six details that start a delivery agent registration.
 *
 * Shared between the public join page and the portal's own start page,
 * because they post to the same action and must ask for the same things.
 * Two copies would be two forms that agree on the day they are written and
 * then quietly stop agreeing.
 */

const field =
  "mt-2 w-full rounded-lg border border-sand-deep bg-paper px-4 py-3 text-ink outline-none focus:border-gold focus:ring-2 focus:ring-gold/30";
const label = "text-sm font-medium text-ink";

export default function CompanyFields() {
  return (
    <>
      <label className="block">
        <span className={label}>Trading name</span>
        <input
          name="name"
          required
          maxLength={120}
          placeholder="What buyers would call you"
          className={field}
        />
      </label>

      <label className="block">
        <span className={label}>Registered company name</span>
        <input
          name="legal_name"
          required
          maxLength={160}
          placeholder="Exactly as it appears on your incorporation certificate"
          className={field}
        />
      </label>

      <div className="grid gap-5 sm:grid-cols-2">
        <label className="block">
          <span className={label}>Country of registration</span>
          <select name="country_code" required defaultValue="" className={field}>
            <option value="" disabled>
              Choose a country
            </option>
            {COUNTRIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className={label}>Registration number</span>
          <input
            name="registration_number"
            maxLength={60}
            placeholder="RC number, company number"
            className={field}
          />
        </label>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <label className="block">
          <span className={label}>Who we speak to about a job</span>
          <input
            name="ops_contact_name"
            maxLength={120}
            placeholder="Name"
            className={field}
          />
        </label>

        <label className="block">
          <span className={label}>Their phone number</span>
          <input
            name="ops_contact_phone"
            maxLength={40}
            placeholder="Including the country code"
            className={field}
          />
        </label>
      </div>
    </>
  );
}
