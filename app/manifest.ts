import type { MetadataRoute } from "next";

/**
 * The web app manifest.
 *
 * Present for one practical reason beyond tidiness: on iPhone, push only
 * works for a site that has been added to the Home Screen, and a site
 * without a manifest cannot be added properly. Without this file every
 * iPhone buyer is cut out of alerts entirely.
 *
 * display is "standalone" so an installed copy opens without browser
 * furniture, which is also what iOS requires before it will deliver push.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "AfriLynq",
    short_name: "AfriLynq",
    description:
      "Trade between UK buyers and African producers. Quotations, orders, freight and payment in one place.",
    start_url: "/account",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#0a3521",
    theme_color: "#0c422b",
    categories: ["business", "shopping", "productivity"],
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      // Android crops an icon to its own shape. Without a maskable version
      // it pads the square one onto a white circle, which on a dark green
      // mark looks like a mistake.
      {
        src: "/icon-maskable-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: "/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
