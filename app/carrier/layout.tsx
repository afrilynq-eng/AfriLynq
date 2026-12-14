import type { Metadata } from "next";
import SupportWidget from "@/components/SupportWidget";

/**
 * The carrier portal.
 *
 * Nothing on the site links here. A logistics partner reaches it because we
 * sent them the address, which keeps it out of the way rather than making it
 * secret: the sign-in and the row level policies are what actually protect
 * it. noindex stops it turning up in a search result, which is the one way
 * an unlinked page genuinely does leak.
 */
export const metadata: Metadata = {
  title: "Delivery agent portal",
  robots: { index: false, follow: false, nocache: true },
};

export default function CarrierLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      {/*
        Agents were the one group that could not reach the support agent
        from where they actually work, which was an oversight rather than a
        decision: three of the written answers are specifically theirs
        ("why am I not getting any jobs", "my insurance expired", "what do
        you charge a delivery agent"), and the retrieval already resolves a
        carrier account to the agent audience so it picks their answer over
        a supplier's. All of that existed and the box did not.
      */}
      <SupportWidget />
    </>
  );
}
