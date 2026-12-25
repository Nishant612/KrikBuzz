import { useState } from "react";
import { api, useStore, type Session } from "./data";
type Options = { url?: string; key?: string; google?: boolean };
async function connect(options: Options) {
  const { createClient } = await import("@supabase/supabase-js");
  return createClient(options.url!, options.key!, {
    auth: {
      flowType: "pkce",
      detectSessionInUrl: false,
      autoRefreshToken: false,
      storageKey: "kb-auth",
      storage: {
        getItem: (k) => localStorage.getItem(k),
        setItem: (k, v) => {
          if (k.endsWith("-code-verifier")) localStorage.setItem(k, v);
        },
        removeItem: (k) => localStorage.removeItem(k),
      },
    },
  });
}
export function Verified({
  options,
  create,
  admin,
}: {
  options: Options;
  create: boolean;
  admin: boolean;
}) {
  const [name, setName] = useState("");
  const [email, set] = useState(""),
    [message, notify] = useState(""),
    [busy, wait] = useState(false);
  async function start(google: boolean) {
    if (create && !name.trim()) {
      notify("Enter a display name.");
      return;
    }
    localStorage.setItem(
      "kb-registration",
      JSON.stringify(create ? { name: name.trim(), requestAdmin: admin } : {}),
    );
    wait(true);
    notify("");
    try {
      const { auth } = await connect(options);
      const redirectTo = location.origin + "/";
      const { error } = google
        ? await auth.signInWithOAuth({
            provider: "google",
            options: { redirectTo },
          })
        : await auth.signInWithOtp({
            email: email.trim(),
            options: { emailRedirectTo: redirectTo, shouldCreateUser: create },
          });
      if (error) throw error;
      if (!google)
        notify(
          create && admin
            ? "One more step. Open the verification link in this browser to submit your admin request."
            : "Check your inbox and open the link in this browser.",
        );
    } catch {
      notify(
        "Could not send verification. If you already have a Krikbuzz password, sign in and request access from your profile. Otherwise check email delivery settings.",
      );
    } finally {
      wait(false);
    }
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void start(false);
      }}
    >
      {create && (
        <label>
          Display name
          <input
            type="text"
            required
            autoComplete="nickname"
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
      )}
      {options.google && (
        <button
          className="small"
          type="button"
          disabled={busy}
          onClick={() => void start(true)}
        >
          Continue with Google
        </button>
      )}
      <label>
        {create ? "Email address" : "Email for a sign-in link"}
        <input
          type="email"
          required
          value={email}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      <button className="small" disabled={busy}>
        {create ? "Send verification link" : "Email me a sign-in link"}
      </button>
      <span role="status">{message}</span>
    </form>
  );
}
export async function finishLogin() {
  const url = new URL(location.href),
    code = url.searchParams.get("code");
  if (!code) return;
  if (!localStorage.getItem("kb-auth-code-verifier")) {
    alert(
      "Open the verification link in the browser where you requested it. No request was submitted.",
    );
    return;
  }
  history.replaceState(null, "", url.pathname);
  try {
    const { auth } = await connect(await api<Options>("/api/auth/options"));
    const { data, error } = await auth.exchangeCodeForSession(code);
    if (error || !data.session) throw Error();
    const res = await fetch(
      (import.meta.env.VITE_API_URL || "").replace(/\/$/, "") +
        "/api/auth/verified",
      {
        method: "POST",
        credentials: "include",
        headers: {
          "X-Krikbuzz-Session": "1",
          Authorization: "Bearer " + data.session.access_token,
          "Content-Type": "application/json",
        },
        body: localStorage.getItem("kb-registration") || "{}",
      },
    );
    localStorage.removeItem("kb-registration");
    if (res.status === 409) {
      alert(
        "This email has a Krikbuzz account. Sign in with your original password.",
      );
      return;
    }
    if (!res.ok) throw Error();
    useStore.setState({ session: (await res.json()) as Session });
  } catch {
    alert("Sign-in failed. Request a fresh link or try again.");
  }
}
