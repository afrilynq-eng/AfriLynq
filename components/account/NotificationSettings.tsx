import { currentUser, sessionClient } from "@/lib/supabase-server";
import { isEmailConfigured } from "@/lib/email";
import { saveNotificationSettings, pauseEmail, resumeEmail } from "@/app/(site)/account/notifications/actions";
import PushToggle from "@/components/account/PushToggle";

/**
 * Choosing which emails to get.
 *
 * The thing to understand before reading the rest: these switches control
 * email only. The notification itself is always recorded and always appears
 * on this page. That is deliberate and it is said on the page too, because a
 * person who thinks they have turned off "payout paid" entirely, and then
 * finds they were never told, has been misled by the control rather than by
 * us forgetting.
 *
 * Grouped into four. Nine switches is a wall nobody reads, and the kinds
 * within a group travel together: anyone who wants "order shipped" wants
 * "order delivered".
 */

interface Settings {
  email_orders: boolean;
  email_money: boolean;
  email_problems: boolean;
  email_messages: boolean;
  email_product: boolean;
  paused_until: string | null;
}

const DEFAULTS: Settings = {
  email_orders: true,
  email_money: true,
  email_problems: true,
  email_messages: true,
  email_product: false,
  paused_until: null,
};

const GROUPS: {
  name: keyof Omit<Settings, "paused_until">;
  label: string;
  hint: string;
}[] = [
  {
    name: "email_orders",
    label: "Orders moving",
    hint: "Paid, shipped, delivered, and a delivery confirmed by the buyer.",
  },
  {
    name: "email_money",
    label: "Money",
    hint: "A payment reaching you, a payout approved, a payout released.",
  },
  {
    name: "email_problems",
    label: "When something goes wrong",
    hint: "A dispute raised on one of your orders, and how it was settled. Worth leaving on: these are the ones with a clock running.",
  },
  {
    name: "email_messages",
    label: "Messages and enquiries",
    hint: "Somebody wrote to you, asked for a quotation, or sent one back.",
  },
  {
    name: "email_product",
    label: "News from AfriLynq",
    hint: "What we have built, and what is selling well. Off unless you ask for it.",
  },
];

export default async function NotificationSettings() {
  const user = await currentUser();
  if (!user) return null;

  const supabase = await sessionClient();
  const { data } = await supabase
    .from("notification_settings")
    .select(
      "email_orders, email_money, email_problems, email_messages, email_product, paused_until"
    )
    .maybeSingle();

  // No row means the defaults. Nobody has to have one, and the sender reads
  // it the same way, so the page and the email agree without a row existing.
  const s = (data as unknown as Settings | null) ?? DEFAULTS;

  // Their own devices. The policy limits this to rows they own, so there is
  // no filter here saying whose: one written here could drift from it.
  const { data: deviceData } = await supabase
    .from("push_subscriptions")
    .select("id, label, last_sent_at, expired_at")
    .order("created_at", { ascending: true });

  const devices =
    (deviceData as unknown as {
      id: string;
      label: string | null;
      last_sent_at: string | null;
      expired_at: string | null;
    }[]) ?? [];

  const paused =
    s.paused_until !== null && new Date(s.paused_until).getTime() > Date.now();
  const pausedUntil = paused
    ? new Date(s.paused_until as string).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
      })
    : null;

  const live = devices.filter((d) => !d.expired_at);
  const dropped = devices.filter((d) => d.expired_at);

  return (
    <section className="rounded-xl border border-sand-deep bg-paper p-7 shadow-sm">
      <h2 className="text-lg">Alerts on your devices</h2>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-soft">
        A pop up on your phone or taskbar when an order comes in, a quotation
        arrives, a delivery moves or a payment lands, even when AfriLynq is
        closed.
      </p>

      <div className="mt-4">
        <PushToggle publicKey={process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? null} />
      </div>

      {live.length > 0 && (
        <div className="mt-4">
          <p className="text-[0.68rem] font-semibold tracking-wide text-stone uppercase">
            Receiving alerts
          </p>
          <ul className="mt-2 space-y-1.5">
            {live.map((d) => (
              <li key={d.id} className="text-sm text-ink-soft">
                {d.label ?? "A device"}
                {d.last_sent_at && (
                  <span className="text-stone">
                    {" . last alert "}
                    {new Date(d.last_sent_at).toLocaleDateString("en-GB", {
                      day: "numeric",
                      month: "short",
                    })}
                  </span>
                )}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[0.78rem] leading-relaxed text-stone">
            To stop one of these, open AfriLynq on that device and turn it off
            there. A device can only be switched off from itself.
          </p>
        </div>
      )}

      {dropped.length > 0 && (
        <p className="mt-4 rounded-lg border-l-4 border-gold bg-gold/8 px-4 py-3 text-[0.78rem] leading-relaxed text-ink">
          {dropped.length} device{dropped.length === 1 ? " has" : "s have"}{" "}
          stopped receiving alerts, usually after clearing browser data or
          reinstalling. Open AfriLynq on{" "}
          {dropped.length === 1 ? "it" : "them"} and turn alerts on again.
        </p>
      )}

      <h2 className="mt-9 border-t border-sand pt-7 text-lg">
        Which emails you get
      </h2>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-soft">
        These control your inbox only. Everything still appears on this page
        whatever you choose, because this list is the record of what happened
        on your account.
      </p>

      {!isEmailConfigured() && (
        <p className="mt-4 rounded-lg border-l-2 border-gold bg-gold/5 px-4 py-3 text-sm text-ink-soft">
          No email provider is connected yet, so nothing is being sent at the
          moment. Your choices here are saved and will apply as soon as one
          is.
        </p>
      )}

      {paused && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border-l-4 border-gold bg-gold/8 px-4 py-3">
          <p className="text-sm text-ink">
            All email is paused until {pausedUntil}. Notifications are still
            being recorded on this page.
          </p>
          <form action={resumeEmail}>
            <button
              type="submit"
              className="rounded-lg border border-sand-deep bg-paper px-3.5 py-1.5 text-sm font-semibold text-ink hover:bg-sand"
            >
              Start again now
            </button>
          </form>
        </div>
      )}

      <form action={saveNotificationSettings} className="mt-6 space-y-3">
        {GROUPS.map((g) => (
          <label
            key={g.name}
            className="flex cursor-pointer gap-3.5 rounded-lg border border-sand-deep bg-sand px-4 py-3.5"
          >
            <input
              type="checkbox"
              name={g.name}
              defaultChecked={s[g.name]}
              className="mt-0.5 h-4 w-4 shrink-0 accent-[#1B5E3A]"
            />
            <span>
              <span className="block text-sm font-semibold text-ink">
                {g.label}
              </span>
              <span className="mt-0.5 block text-[0.78rem] leading-relaxed text-stone">
                {g.hint}
              </span>
            </span>
          </label>
        ))}

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button type="submit" className="btn-lift btn-primary">
            Save
          </button>
          <span className="text-[0.78rem] text-stone">
            Unticking a box stops the email, not the notification.
          </span>
        </div>
      </form>

      {!paused && (
        <form
          action={pauseEmail}
          className="mt-6 flex flex-wrap items-center gap-3 border-t border-sand pt-5"
        >
          <span className="text-sm text-ink-soft">Going away?</span>
          <select
            name="days"
            defaultValue="7"
            aria-label="Pause email for"
            className="rounded-lg border border-sand-deep bg-sand px-3.5 py-2 text-sm text-ink outline-none focus:border-gold"
          >
            <option value="3">3 days</option>
            <option value="7">A week</option>
            <option value="14">Two weeks</option>
            <option value="30">A month</option>
          </select>
          <button
            type="submit"
            className="rounded-lg border border-sand-deep px-3.5 py-2 text-sm font-semibold text-ink-soft hover:bg-sand"
          >
            Pause all email
          </button>
          <span className="w-full text-[0.78rem] leading-relaxed text-stone">
            Silence for a while without losing the settings above. Everything
            keeps arriving on this page, so nothing is missed, and your
            choices come back exactly as they were.
          </span>
        </form>
      )}
    </section>
  );
}
