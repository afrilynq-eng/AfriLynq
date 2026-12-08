/**
 * AfriLynq service worker.
 *
 * Its only job is push. It deliberately does not cache anything: an offline
 * cache on a marketplace where prices, stock and order status change by the
 * hour is a way to show somebody a sold-out listing or a stale quotation,
 * and that is worse than a page that simply does not load.
 *
 * This file is served from the site root so its scope covers the whole site.
 * Moving it into a folder would silently limit it to that folder.
 */

// Take over as soon as a new version is installed rather than waiting for
// every tab to close. A push handler that is one version behind is hard to
// reason about and harder to debug from a phone.
self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

/**
 * An alert arriving.
 *
 * The payload is JSON built by lib/push.ts. It is parsed defensively: a push
 * that cannot be read must still show something, because on Android a push
 * that resolves without calling showNotification gets the browser's own
 * "This site has been updated in the background" notice, which is worse than
 * anything we would write ourselves.
 */
self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = {};
  }

  const title = payload.title || "AfriLynq";
  const options = {
    body: payload.body || "",
    icon: payload.icon || "/icon-192.png",
    badge: "/badge-96.png",
    // Grouping by kind means a second order notification replaces the first
    // rather than stacking five deep on a lock screen.
    tag: payload.tag || "afrilynq",
    renotify: Boolean(payload.tag),
    timestamp: payload.at ? Date.parse(payload.at) : Date.now(),
    data: { path: payload.path || "/account/notifications" },
    // Money and disputes stay on screen until dealt with. Everything else
    // behaves normally, because an alert that will not go away is one people
    // turn off altogether.
    requireInteraction: Boolean(payload.important),
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

/**
 * Tapping it.
 *
 * If a tab is already open on the site, that tab is focused and moved to the
 * right page. Opening a second window when one is already there is how
 * somebody ends up with eight AfriLynq tabs and no idea which is current.
 */
self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const path = (event.notification.data && event.notification.data.path) || "/";
  const target = new URL(path, self.location.origin).href;

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clients) => {
        for (const client of clients) {
          if (new URL(client.url).origin === self.location.origin) {
            return client.focus().then((focused) =>
              focused && "navigate" in focused ? focused.navigate(target) : focused
            );
          }
        }
        return self.clients.openWindow(target);
      })
  );
});

/**
 * The push service rotating an endpoint.
 *
 * The browser fires this when a subscription is replaced. Without handling
 * it, the device silently stops receiving: the old endpoint is dead and we
 * were never told the new one. The page re-registers on next load anyway,
 * but somebody who never opens the site is exactly the person who needs the
 * alert most.
 */
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    (async () => {
      const old = event.oldSubscription || null;
      let fresh = event.newSubscription || null;

      if (!fresh && old) {
        try {
          fresh = await self.registration.pushManager.subscribe(old.options);
        } catch {
          return;
        }
      }
      if (!fresh) return;

      // Credentials are included so the route can identify the account. If
      // the session has gone, the route refuses and the page will register
      // again next time somebody signs in.
      try {
        await fetch("/api/push/rotate", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            oldEndpoint: old ? old.endpoint : null,
            subscription: fresh.toJSON(),
          }),
        });
      } catch {
        // Nothing useful to do from here. The next page load re-registers.
      }
    })()
  );
});
