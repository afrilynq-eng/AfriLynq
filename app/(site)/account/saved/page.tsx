import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { savedSuppliers } from "@/lib/saved";
import { COUNTRIES } from "@/lib/countries";
import SaveSupplierButton from "@/components/SaveSupplierButton";
import { saveNote } from "./actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Saved suppliers",
  robots: { index: false, follow: false },
};

/**
 * A buyer's shortlist.
 *
 * Private to them. The supplier is not told, cannot find out, and there is no
 * policy on saved_suppliers that would let them: a shortlist is a working
 * note, and the moment it becomes a sales signal people stop keeping one.
 *
 * A supplier who has since been unlisted stays on the list with a line
 * saying so, rather than disappearing. Somebody who remembers saving a
 * company and finds a gap where it was will assume the feature lost it.
 */

function day(iso: string) {
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export default async function SavedPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string }>;
}) {
  const { saved: notice } = await searchParams;
  const rows = await savedSuppliers().catch(() => []);
  const countryName = new Map(COUNTRIES.map((c) => [c.code, c.name]));
  const gone = rows.filter((r) => !r.stillListed).length;

  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl">Saved suppliers</h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-ink-soft">
            Your own shortlist. Suppliers are never told they are on it, and
            nobody else can see it.
          </p>
        </div>
        <Link href="/suppliers" className="btn-lift btn-ghost">
          Browse suppliers
        </Link>
      </header>

      {notice === "failed" && (
        <p className="mt-6 rounded-lg border-l-4 border-[#C2453F] bg-[#C2453F]/5 px-4 py-3 text-sm text-ink">
          That did not save. It has been logged at our end.
        </p>
      )}
      {notice === "note" && (
        <p className="mt-6 rounded-lg border-l-4 border-forest bg-forest/5 px-4 py-3 text-sm text-ink">
          Note saved.
        </p>
      )}

      {gone > 0 && (
        <p className="mt-6 rounded-lg border-l-4 border-gold bg-gold/8 px-4 py-3 text-sm leading-relaxed text-ink">
          {gone} supplier{gone === 1 ? "" : "s"} on your list{" "}
          {gone === 1 ? "is" : "are"} no longer listed on AfriLynq. They are
          kept here so you know what happened to them rather than finding a
          gap. You can still remove them yourself.
        </p>
      )}

      {rows.length === 0 ? (
        <div className="mt-8 rounded-xl border border-sand-deep bg-paper p-10 text-center">
          <h2 className="text-xl">Nothing saved yet</h2>
          <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-ink-soft">
            When you find a supplier worth coming back to, press Save on their
            page. They appear here with whatever note you leave, which is
            usually more useful in a month than the name on its own.
          </p>
          <Link href="/suppliers" className="btn-lift btn-primary mt-7 inline-block">
            Browse suppliers
          </Link>
        </div>
      ) : (
        <ul className="mt-8 space-y-4">
          {rows.map((s) => {
            const where = [
              s.city,
              s.region,
              s.countryCode
                ? (countryName.get(s.countryCode) ?? s.countryCode)
                : null,
            ]
              .filter(Boolean)
              .join(", ");

            return (
              <li
                key={s.id}
                className={
                  "rounded-xl border bg-paper p-5 " +
                  (s.stillListed ? "border-sand-deep" : "border-gold/40 bg-gold/[0.03]")
                }
              >
                <div className="flex flex-wrap items-start gap-4">
                  {s.logoUrl ? (
                    <Image
                      src={s.logoUrl}
                      alt=""
                      width={48}
                      height={48}
                      unoptimized
                      className="h-12 w-12 shrink-0 rounded-lg object-contain"
                    />
                  ) : (
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-forest text-lg font-semibold text-paper">
                      {s.name.charAt(0).toUpperCase()}
                    </span>
                  )}

                  <div className="min-w-0 flex-1">
                    <h2 className="text-lg leading-snug">
                      {s.stillListed && s.slug ? (
                        <Link
                          href={`/suppliers/${s.slug}`}
                          className="text-ink transition-colors hover:text-forest"
                        >
                          {s.name}
                        </Link>
                      ) : (
                        s.name
                      )}
                    </h2>
                    <p className="mt-0.5 text-sm text-stone">
                      {where || "Location not given"}
                      {" . saved "}
                      {day(s.savedAt)}
                    </p>

                    {!s.stillListed && (
                      <p className="mt-2 text-sm text-gold-deep">
                        No longer listed on AfriLynq. You cannot send them an
                        enquiry from here.
                      </p>
                    )}

                    {s.shortDescription && (
                      <p className="mt-2 text-sm leading-relaxed text-ink-soft">
                        {s.shortDescription}
                      </p>
                    )}

                    <form action={saveNote} className="mt-3.5">
                      <input type="hidden" name="company_id" value={s.companyId} />
                      <label
                        htmlFor={`note-${s.id}`}
                        className="text-[0.68rem] font-semibold tracking-wide text-stone uppercase"
                      >
                        Your note
                      </label>
                      <div className="mt-1.5 flex flex-wrap gap-2">
                        <input
                          id={`note-${s.id}`}
                          name="note"
                          defaultValue={s.note ?? ""}
                          maxLength={500}
                          placeholder="Why you saved them, what to ask next time"
                          className="min-w-[12rem] flex-1 rounded-lg border border-sand-deep bg-sand px-3.5 py-2 text-sm text-ink outline-none focus:border-gold focus:ring-2 focus:ring-gold/30"
                        />
                        <button
                          type="submit"
                          className="rounded-lg border border-sand-deep px-3.5 py-2 text-sm font-semibold text-ink-soft hover:bg-sand"
                        >
                          Save note
                        </button>
                      </div>
                    </form>
                  </div>

                  <div className="flex shrink-0 flex-col items-end gap-2">
                    <SaveSupplierButton
                      companyId={s.companyId}
                      saved
                      returnTo="/account/saved"
                    />
                    {s.stillListed && s.slug && (
                      <Link
                        href={`/suppliers/${s.slug}`}
                        className="text-sm font-semibold text-forest hover:underline"
                      >
                        Open
                      </Link>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
