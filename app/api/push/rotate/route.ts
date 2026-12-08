import { NextResponse } from "next/server";
import { currentUser, sessionClient } from "@/lib/supabase-server";

export const dynamic = "force-dynamic";

/**
 * A push service replacing a subscription.
 *
 * Browsers fire pushsubscriptionchange when an endpoint is rotated, and the
 * service worker forwards it here. Without this the device goes quiet:
 * the old endpoint is dead and nobody ever told the server the new one.
 *
 * A route rather than a server action because it is called from the service
 * worker with fetch, which cannot invoke an action.
 *
 * The session cookie is what identifies the account. If it has expired the
 * answer is a plain 401: the page will register the device again the next
 * time somebody signs in, and guessing whose device this is from an
 * unauthenticated request is exactly how you end up sending one person's
 * order notifications to another.
 */
export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }

  let payload: {
    oldEndpoint?: string | null;
    subscription?: { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
  };

  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Could not read that" }, { status: 400 });
  }

  const endpoint = payload.subscription?.endpoint;
  const p256dh = payload.subscription?.keys?.p256dh;
  const auth = payload.subscription?.keys?.auth;

  if (!endpoint || !p256dh || !auth || !/^https:\/\//.test(endpoint)) {
    return NextResponse.json({ error: "Incomplete subscription" }, { status: 400 });
  }

  const supabase = await sessionClient();

  const { error } = await supabase.rpc("register_push_subscription", {
    p_endpoint: endpoint,
    p_p256dh: p256dh,
    p_auth: auth,
    p_label: null,
  });

  if (error) {
    console.error("[push] rotation failed:", error.message);
    return NextResponse.json({ error: "Could not save" }, { status: 500 });
  }

  // Clear the dead one. Through the same session, so the policy still
  // decides whose row it is and a crafted request cannot delete somebody
  // else's device.
  if (payload.oldEndpoint && payload.oldEndpoint !== endpoint) {
    await supabase.rpc("remove_push_subscription", {
      p_endpoint: payload.oldEndpoint,
    });
  }

  return NextResponse.json({ ok: true });
}
