// Named imports, not a default.
//
// web-push 4 is ESM and exports no default. `import webpush from "web-push"`
// type checks, because esModuleInterop is on, and then webpush is undefined
// at run time: every call throws inside the catch below and is logged as one
// device failing. Push would have looked built and sent nothing. The build
// only warns about this, so it is worth being explicit about why it is
// written this way.
import { setVapidDetails, sendNotification } from "web-push";
import { serviceClient } from "@/lib/supabase";
import { siteUrl } from "@/lib/email";

/**
 * Sending a push alert.
 *
 * Push works without a provider account: the browser hands us an endpoint on
 * Google's or Mozilla's push service, and we sign our request to it with a
 * VAPID key pair that proves the message came from us. Nothing is billed and
 * nothing is shared with a third party we have to trust.
 *
 * What that costs instead is key handling. The private key must be in Vercel
 * and nowhere else. Anyone holding it can send notifications that appear on
 * our users' phones under our name, so it never goes in the repository, in a
 * message, or in NEXT_PUBLIC_ anything.
 *
 * Unconfigured is a normal state, not an error. Until the keys are set this
 * does nothing and says so once, so that a missing key never stops an order
 * being paid for.
 */

const PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
const PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY;
const SUBJECT = process.env.VAPID_SUBJECT ?? "mailto:hello@afrilynq.co.uk";

let configured: boolean | null = null;

export function isPushConfigured(): boolean {
  if (configured !== null) return configured;

  configured = Boolean(PUBLIC_KEY && PRIVATE_KEY);
  if (configured) {
    setVapidDetails(SUBJECT, PUBLIC_KEY as string, PRIVATE_KEY as string);
  } else {
    console.info(
      "[push] VAPID keys are not set, so push alerts are recorded but not sent."
    );
  }
  return configured;
}

/** What the service worker receives. Kept small: payloads are size limited. */
export interface PushPayload {
  title: string;
  body?: string;
  /** Where tapping it should land. */
  path?: string;
  /** Groups alerts so a new one replaces the last of its type. */
  tag?: string;
  /** Money and disputes stay on screen until dealt with. */
  important?: boolean;
  at?: string;
}

interface Subscription {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/**
 * Kinds that should not be dismissed with a sleeve.
 *
 * Money and disputes only. Everything else behaves like a normal
 * notification, because an alert that refuses to go away is the reason
 * people turn the whole thing off.
 */
function isImportant(kind: string): boolean {
  return [
    "payout_paid",
    "payout_approved",
    "payment_received",
    "dispute_raised",
  ].includes(kind);
}

/**
 * Send one alert to every device a person still has listening.
 *
 * Returns quietly on every failure. A push that does not arrive must never
 * take down the thing that triggered it: the notification row is already
 * written and the email has already gone, and those are the ones that
 * matter.
 */
export async function pushToUser(
  userId: string,
  kind: string,
  payload: PushPayload
): Promise<void> {
  if (!isPushConfigured()) return;

  const svc = serviceClient();

  // Does this person want push of this kind? Asked in the database, where
  // may_email asks the same question from the same columns, so the two
  // channels can never drift into disagreeing about what "money" means.
  const { data: allowed, error: prefError } = await svc.rpc("may_push", {
    p_user_id: userId,
    p_kind: kind,
  });

  if (prefError) {
    console.error("[push] preference check failed, not sending:", prefError.message);
    return;
  }
  // Unlike email, silence is the safe default here. A push alert interrupts
  // somebody wherever they are, and the notification is on their account
  // page regardless, so the cost of not sending is small.
  if (allowed !== true) return;

  const { data } = await svc
    .from("push_subscriptions")
    .select("endpoint, p256dh, auth")
    .eq("user_id", userId)
    .is("expired_at", null);

  const subscriptions = (data as Subscription[]) ?? [];
  if (subscriptions.length === 0) return;

  const body = JSON.stringify({
    ...payload,
    important: payload.important ?? isImportant(kind),
    at: payload.at ?? new Date().toISOString(),
    icon: siteUrl("/icon-192.png"),
  });

  await Promise.all(
    subscriptions.map(async (sub) => {
      try {
        await sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          body,
          { TTL: 60 * 60 * 24, urgency: payload.important ? "high" : "normal" }
        );

        await svc
          .from("push_subscriptions")
          .update({ last_sent_at: new Date().toISOString() })
          .eq("endpoint", sub.endpoint);
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;

        // 404 and 410 are the push service telling us this endpoint is dead:
        // the browser was uninstalled, the data cleared, the subscription
        // expired. This is the only notice we ever get, so it has to be
        // acted on or we go on posting to a dead address forever.
        if (status === 404 || status === 410) {
          await svc.rpc("forget_push_subscription", { p_endpoint: sub.endpoint });
          return;
        }

        console.error(
          `[push] could not deliver to one device (status ${status ?? "unknown"})`
        );
      }
    })
  );
}
