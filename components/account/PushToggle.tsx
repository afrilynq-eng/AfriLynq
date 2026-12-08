"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { registerDevice, forgetDevice } from "@/app/(site)/account/notifications/push-actions";

/**
 * Turning on alerts for this device.
 *
 * Client side because everything it does only exists in a browser:
 * Notification.permission, the service worker registration, and the
 * subscription keys. The server is told the result and nothing else.
 *
 * The one thing worth understanding here is that this is per device, not per
 * account. Somebody signed in on a phone and a laptop has to turn it on
 * twice, and the copy says so, because "I already turned that on" when the
 * phone stays silent is a support question nobody enjoys.
 */

type State =
  | "checking"
  | "unsupported"
  | "ios-needs-install"
  | "blocked"
  | "off"
  | "on"
  | "working";

/**
 * The VAPID public key, as bytes. Safe to ship: it is the public half, and
 * the browser needs it to bind the subscription to us.
 *
 * Backed by an explicit ArrayBuffer rather than Uint8Array.from, because
 * applicationServerKey will not take a view that might sit on a
 * SharedArrayBuffer.
 */
function urlBase64ToBytes(base64: string): ArrayBuffer {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4))
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const raw = atob(padded);
  const buffer = new ArrayBuffer(raw.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return buffer;
}

/** A name for this device, so somebody can tell their own apart later. */
function describeDevice(): string {
  const ua = navigator.userAgent;
  const platform = /iPhone|iPad/.test(ua)
    ? "iPhone or iPad"
    : /Android/.test(ua)
      ? "Android"
      : /Mac/.test(ua)
        ? "Mac"
        : /Windows/.test(ua)
          ? "Windows"
          : "This device";

  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\//.test(ua)
      ? "Opera"
      : /Chrome\//.test(ua)
        ? "Chrome"
        : /Firefox\//.test(ua)
          ? "Firefox"
          : /Safari\//.test(ua)
            ? "Safari"
            : "browser";

  return `${platform}, ${browser}`;
}

export default function PushToggle({ publicKey }: { publicKey: string | null }) {
  const router = useRouter();
  const [state, setState] = useState<State>("checking");
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;

    async function look() {
      if (!publicKey) {
        if (!cancelled) setState("unsupported");
        return;
      }

      const hasApi =
        "serviceWorker" in navigator &&
        "PushManager" in window &&
        "Notification" in window;

      if (!hasApi) {
        // On an iPhone this is almost always the real cause: Safari only
        // offers push to a site that has been added to the Home Screen.
        // Saying "your browser does not support this" would be both wrong
        // and useless, because the fix is two taps away.
        const isIos =
          /iPhone|iPad|iPod/.test(navigator.userAgent) ||
          (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
        const installed =
          window.matchMedia("(display-mode: standalone)").matches ||
          ("standalone" in navigator &&
            (navigator as unknown as { standalone?: boolean }).standalone === true);

        if (!cancelled) setState(isIos && !installed ? "ios-needs-install" : "unsupported");
        return;
      }

      if (Notification.permission === "denied") {
        if (!cancelled) setState("blocked");
        return;
      }

      try {
        const registration = await navigator.serviceWorker.register("/sw.js");
        const existing = await registration.pushManager.getSubscription();
        if (!cancelled) setState(existing ? "on" : "off");
      } catch {
        if (!cancelled) setState("unsupported");
      }
    }

    look();
    return () => {
      cancelled = true;
    };
  }, [publicKey]);

  async function turnOn() {
    if (!publicKey) return;
    setState("working");
    setError("");

    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "blocked" : "off");
        return;
      }

      const registration = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;

      const subscription = await registration.pushManager.subscribe({
        // Required to be true, and it is also the honest setting: every push
        // we send shows the person something. Silent background pushes are
        // what got this permission abused in the first place.
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToBytes(publicKey),
      });

      const json = subscription.toJSON();
      const result = await registerDevice({
        endpoint: subscription.endpoint,
        p256dh: json.keys?.p256dh ?? "",
        auth: json.keys?.auth ?? "",
        label: describeDevice(),
      });

      if (!result.ok) {
        // Do not leave the browser subscribed to something the server does
        // not know about: that is a device that looks on and never buzzes.
        await subscription.unsubscribe().catch(() => {});
        setError(result.message);
        setState("off");
        return;
      }

      setState("on");
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "This device could not be registered."
      );
      setState("off");
    }
  }

  async function turnOff() {
    setState("working");
    setError("");

    try {
      const registration = await navigator.serviceWorker.getRegistration();
      const subscription = await registration?.pushManager.getSubscription();

      if (subscription) {
        await forgetDevice(subscription.endpoint);
        await subscription.unsubscribe();
      }

      setState("off");
      router.refresh();
    } catch {
      setError("This device could not be turned off. Try again.");
      setState("on");
    }
  }

  const box = "rounded-lg border border-sand-deep bg-sand px-4 py-3.5";

  if (state === "checking") {
    return <div className={`${box} text-sm text-stone`}>Checking this device.</div>;
  }

  if (state === "unsupported") {
    return (
      <div className={box}>
        <p className="text-sm font-semibold text-ink">
          This browser cannot show alerts
        </p>
        <p className="mt-1 text-[0.78rem] leading-relaxed text-stone">
          {publicKey
            ? "Try Chrome, Edge or Firefox. Everything still arrives on this page and by email."
            : "Push is not switched on for AfriLynq yet. Everything still arrives on this page and by email."}
        </p>
      </div>
    );
  }

  if (state === "ios-needs-install") {
    return (
      <div className={box}>
        <p className="text-sm font-semibold text-ink">
          Add AfriLynq to your Home Screen first
        </p>
        <p className="mt-1 text-[0.78rem] leading-relaxed text-stone">
          On iPhone and iPad, Apple only allows alerts for a site saved to the
          Home Screen. Tap the share button, choose Add to Home Screen, then
          open AfriLynq from the new icon and come back here.
        </p>
      </div>
    );
  }

  if (state === "blocked") {
    return (
      <div className={box}>
        <p className="text-sm font-semibold text-ink">
          Alerts are blocked for this site
        </p>
        <p className="mt-1 text-[0.78rem] leading-relaxed text-stone">
          You turned them down before, and only you can undo that: we are not
          allowed to ask again. Tap the padlock or the icon beside the web
          address, find notifications, and set it to allow.
        </p>
      </div>
    );
  }

  return (
    <div className={box}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-ink">
            {state === "on"
              ? "Alerts are on for this device"
              : "Alerts on this device"}
          </p>
          <p className="mt-1 text-[0.78rem] leading-relaxed text-stone">
            {state === "on"
              ? "Orders, quotations, deliveries, messages and payments will pop up here even when AfriLynq is closed."
              : "Get a pop up when an order comes in, a quotation arrives, a delivery moves or a payment lands."}
          </p>
        </div>

        <button
          type="button"
          onClick={state === "on" ? turnOff : turnOn}
          disabled={state === "working"}
          className={
            state === "on"
              ? "rounded-lg border border-sand-deep bg-paper px-4 py-2 text-sm font-semibold text-ink-soft hover:bg-sand disabled:opacity-60"
              : "btn-lift btn-primary disabled:opacity-60"
          }
        >
          {state === "working"
            ? "One moment"
            : state === "on"
              ? "Turn off here"
              : "Turn on"}
        </button>
      </div>

      <p className="mt-2.5 text-[0.78rem] leading-relaxed text-stone">
        This covers this browser on this device only. Sign in on your phone
        and turn it on there too.
      </p>

      {error && (
        <p className="mt-2.5 rounded-lg border-l-4 border-[#C2453F] bg-[#C2453F]/5 px-3.5 py-2 text-[0.78rem] text-ink">
          {error}
        </p>
      )}
    </div>
  );
}
