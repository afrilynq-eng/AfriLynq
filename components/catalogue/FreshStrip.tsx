import Link from "next/link";
import Image from "next/image";
import { sessionClient, isConfigured } from "@/lib/supabase-server";
import { promotedListings } from "@/lib/promotions";
import { formatMinor } from "@/lib/money";

const IMAGE_BASE = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/product-images`;

/**
 * Fresh on AfriLynq.
 *
 * Listings whose suppliers paid to be here. The label says so, in words, at
 * the top of the strip and again on every card.
 *
 * That is not decoration. A paid placement dressed as an editorial pick
 * misleads the buyer who is deciding who to trust, and for a site selling
 * to the UK it also breaks the advertising code, which requires an ad to be
 * identifiable as one without the reader having to work it out. Anything
 * added to this component has to keep that true.
 *
 * It renders nothing at all when no slots are sold. An empty strip with a
 * heading would advertise that nobody has bought one.
 */
export default async function FreshStrip() {
  if (!isConfigured()) return null;

  const listings = await promotedListings("fresh", 4).catch(() => []);
  if (listings.length === 0) return null;

  // Images are not on the promotions view, which carries only what is
  // needed to decide what to show. One query for the few ids in the strip
  // is cheaper than widening a view every page reads.
  const supabase = await sessionClient();
  const { data: imageData } = await supabase
    .from("product_images")
    .select("product_id, storage_path, alt_text, sort_order")
    .in(
      "product_id",
      listings.map((l) => l.product_id)
    )
    .order("sort_order", { ascending: true });

  const firstImage = new Map<string, { path: string; alt: string | null }>();
  for (const row of (imageData as {
    product_id: string;
    storage_path: string;
    alt_text: string | null;
  }[]) ?? []) {
    if (!firstImage.has(row.product_id)) {
      firstImage.set(row.product_id, { path: row.storage_path, alt: row.alt_text });
    }
  }

  return (
    <section
      className="border-b border-sand-deep bg-paper"
      aria-labelledby="fresh-heading"
    >
      <div className="mx-auto max-w-6xl px-6 py-10">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 id="fresh-heading" className="text-2xl">
            Fresh on AfriLynq
          </h2>
          {/* Said plainly, not in grey six-point type at the bottom. */}
          <p className="text-sm text-stone">
            Paid placements. These suppliers paid to appear here.
          </p>
        </div>

        <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {listings.map((l) => {
            const image = firstImage.get(l.product_id);
            const price =
              l.price_is_public && l.price_min_minor != null && l.price_currency
                ? l.price_max_minor && l.price_max_minor !== l.price_min_minor
                  ? `${formatMinor(l.price_min_minor, l.price_currency)} to ${formatMinor(l.price_max_minor, l.price_currency)}`
                  : formatMinor(l.price_min_minor, l.price_currency)
                : null;

            return (
              <article
                key={l.promotion_id}
                className="group overflow-hidden rounded-xl border border-gold/40 bg-paper shadow-sm transition-shadow hover:shadow-md"
              >
                <Link href={`/marketplace/${l.product_slug}`} className="block">
                  <span className="relative block aspect-[4/3] overflow-hidden bg-sand">
                    {image ? (
                      <Image
                        src={`${IMAGE_BASE}/${image.path}`}
                        alt={image.alt ?? ""}
                        width={600}
                        height={450}
                        unoptimized
                        className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                      />
                    ) : (
                      <span className="flex h-full w-full items-center justify-center text-sm text-stone">
                        {l.product_name}
                      </span>
                    )}
                    <span className="absolute top-2 left-2 rounded-full bg-paper/95 px-2.5 py-1 text-[0.65rem] font-bold tracking-wide text-ink-soft uppercase">
                      Paid placement
                    </span>
                  </span>
                </Link>

                <div className="p-4">
                  <h3 className="text-base leading-snug">
                    <Link
                      href={`/marketplace/${l.product_slug}`}
                      className="text-ink transition-colors hover:text-forest"
                    >
                      {l.product_name}
                    </Link>
                  </h3>

                  <p className="mt-1 text-sm text-stone">
                    {l.company_slug ? (
                      <Link
                        href={`/suppliers/${l.company_slug}`}
                        className="hover:text-forest hover:underline"
                      >
                        {l.company_name}
                      </Link>
                    ) : (
                      l.company_name
                    )}
                  </p>

                  {l.product_summary && (
                    <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-ink-soft">
                      {l.product_summary}
                    </p>
                  )}

                  {price && (
                    <p className="mt-3 text-sm font-semibold text-ink">{price}</p>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
