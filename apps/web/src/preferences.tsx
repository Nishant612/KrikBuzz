import { useEffect, useState } from "react";
import { Bell, Download } from "lucide-react";
import { api, signIn, useStore } from "./data";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
  DialogDescription,
} from "./components/ui/dialog";
type Prompt = Event & { prompt: () => Promise<unknown> };
const available =
  window.isSecureContext &&
  "serviceWorker" in navigator &&
  "PushManager" in window &&
  "Notification" in window;
export function Preferences() {
  const [install, set] = useState<Prompt | null>(null);
  const [open, show] = useState(false);
  const session = useStore((s) => s.session);
  useEffect(() => {
    function handle(e: Event) {
      e.preventDefault();
      set(e as Prompt);
    }
    window.addEventListener("beforeinstallprompt", handle);
    return () => window.removeEventListener("beforeinstallprompt", handle);
  }, []);
  return (
    <Dialog open={open} onOpenChange={show}>
      <DialogTrigger
        aria-label="Wicket alerts and installation"
        className="bell"
      >
        <Bell />
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>Wicket alerts</DialogTitle>
        <DialogDescription>
          Get a notification on this device when a wicket falls in the demo
          match. Alerts stay on after sign-out until you turn them off.
        </DialogDescription>
        {!available ? (
          <p>
            Push unavailable. Use a supported browser over HTTPS or install the
            app on your home screen.
          </p>
        ) : !session ? (
          <button
            className="primary"
            onClick={() => {
              show(false);
              signIn();
            }}
          >
            Sign in to manage alerts
          </button>
        ) : (
          <Subscription key={session.user.id} />
        )}
        <hr className="my-5 border-slate-600" />
        <h3>Install Krikbuzz</h3>
        {install ? (
          <button
            className="small"
            onClick={async () => {
              await install.prompt();
              set(null);
            }}
          >
            <Download />
            Install app
          </button>
        ) : (
          <p>
            Use Install app in your browser menu, or Share → Add to Home Screen
            on iOS. Installation requires a supported browser.
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
function Subscription() {
  const [reg, setReg] = useState<ServiceWorkerRegistration>();
  const [key, setKey] = useState("");
  const [enabled, enable] = useState(false);
  const [message, say] = useState("Checking this browser…");
  const [busy, wait] = useState(false);
  useEffect(() => {
    async function check() {
      const registration = await navigator.serviceWorker.getRegistration();
      if (!registration?.active || !registration.pushManager) {
        say("Open the installed app or production preview to enable push.");
        return;
      }
      const { publicKey } = await api<{ publicKey: string | null }>("push");
      const sub = await registration.pushManager.getSubscription();
      if (sub) {
        const result = await api<{ enabled: boolean }>(
          "push",
          { action: "status", endpoint: sub.endpoint },
          true,
        );
        enable(result.enabled);
      }
      setKey(publicKey ?? "");
      setReg(registration);
      say(
        !publicKey
          ? "Push keys are not configured."
          : Notification.permission === "denied"
            ? "Notifications blocked. Allow them in browser settings."
            : "",
      );
    }
    void check().catch(() =>
      say("Could not check alerts. Reopen this panel to retry."),
    );
  }, []);
  async function toggle() {
    if (!reg) return;
    wait(true);
    let created: PushSubscription | undefined;
    try {
      if (enabled) {
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          await api("push", { action: "remove", endpoint: sub.endpoint }, true);
          await sub.unsubscribe();
        }
        enable(false);
        say("Wicket alerts off.");
        return;
      }
      if ((await Notification.requestPermission()) !== "granted") {
        say("Notifications not allowed. Check browser settings.");
        return;
      }
      const existing = await reg.pushManager.getSubscription();
      const sub =
        existing ??
        (created = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: Uint8Array.from(
            atob(key.replaceAll("-", "+").replaceAll("_", "/")),
            (c) => c.charCodeAt(0),
          ),
        }));
      await api(
        "push",
        { endpoint: sub.endpoint, keys: sub.toJSON().keys },
        true,
      );
      enable(true);
      say("Wicket alerts on.");
    } catch (e) {
      await created?.unsubscribe().catch(() => false);
      say(
        e instanceof DOMException
          ? "Push service unavailable. Check permissions and try again."
          : (e as Error).message,
      );
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <p role="status">{message}</p>
      {reg && (enabled || key) && (
        <button className="primary" disabled={busy} onClick={toggle}>
          {busy
            ? "Saving…"
            : enabled
              ? "Disable wicket alerts"
              : "Enable wicket alerts"}
        </button>
      )}
    </>
  );
}
