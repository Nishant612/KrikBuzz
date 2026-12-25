import { Verified } from "./verified";
import { useState, useEffect, useRef } from "react";
import { useForm } from "react-hook-form";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "./components/ui/dialog";
import {
  Target,
  Trophy,
  Sparkles,
  Send,
  LockKeyhole,
  ChevronRight,
} from "lucide-react";
import { login, signup, chat } from "@krikbuzz/shared";
import {
  api,
  refresh,
  useStore,
  signIn,
  type Match,
  type Session,
  type Board,
  type Message,
} from "./data";
import { History, Retry } from "./widgets";
function UserMenu({ session }: { session: Session }) {
  const [open, toggle] = useState(false),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) toggle(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        toggle(false);
        root.current?.querySelector("button")?.focus();
      }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  return (
    <div ref={root} className="user-menu">
      <button
        className="small"
        aria-expanded={open}
        onClick={() => toggle(!open)}
      >
        <span>{session.user.name}</span>
        <span aria-hidden="true">⌄</span>
      </button>
      {open && (
        <div className="user-popup panel">
          <button
            disabled={busy}
            onClick={async () => {
              wait(true);
              try {
                await api("/api/auth/logout", {});
                useStore.setState({ session: null, modal: false });
              } catch {
                fail("Sign out failed. Please retry.");
                wait(false);
              }
            }}
          >
            {busy ? "Signing out…" : "Sign out"}
          </button>
          {error && <p role="alert">{error}</p>}
        </div>
      )}
    </div>
  );
}
export function Account() {
  const { modal, session } = useStore();
  const [visible, show] = useState(false);
  const options = useQuery({
    queryKey: ["signin-options"],
    queryFn: () =>
      api<{ key?: string; url?: string; google?: boolean }>(
        "/api/auth/options",
      ),
    staleTime: 60000,
  });
  const [admin, chooseAdmin] = useState(false);
  const [askOnLogin, ask] = useState(false);
  const [linkMode, link] = useState(false);
  const [create, toggle] = useState(false);
  const {
    register,
    handleSubmit,
    reset,
    formState: { isSubmitting },
    setFocus,
  } = useForm<{ name: string; email: string; password: string }>();
  const [error, fail] = useState("");
  const close = () => {
    show(false);
    reset();
    fail("");
    chooseAdmin(false);
    ask(false);
    link(false);
    toggle(false);
    useStore.setState({ modal: false });
  };
  const title = create
    ? admin
      ? "Request admin access"
      : "Create fan account"
    : "Sign in";
  return (
    <Dialog open={modal} onOpenChange={(open) => (open ? signIn() : close())}>
      {session ? (
        <UserMenu session={session} />
      ) : (
        <DialogTrigger className="primary">Sign in</DialogTrigger>
      )}
      <DialogContent
        onOpenAutoFocus={(event) => {
          if (!linkMode && !create) {
            event.preventDefault();
            setFocus("email");
          }
        }}
      >
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>
          {create
            ? admin
              ? "Your account starts as a fan. The owner reviews your request after registration."
              : "Join fan chat and make predictions with your own display name."
            : "Use your Krikbuzz password or sign in with your verified email."}
        </DialogDescription>
        {create && (
          <div className="role-choice" aria-label="Account type" role="group">
            <button
              type="button"
              aria-pressed={!admin}
              onClick={() => chooseAdmin(false)}
            >
              Fan
            </button>
            <button
              type="button"
              aria-pressed={admin}
              onClick={() => chooseAdmin(true)}
            >
              Admin request
            </button>
          </div>
        )}
        {options.data?.key && (
          <button
            className="small auth-switch"
            type="button"
            onClick={() => {
              link(!linkMode);
              fail("");
              show(false);
            }}
          >
            {linkMode ? "Use a password" : "Use a verified email link"}
          </button>
        )}
        {!(linkMode && options.data?.key) && (
          <form
            onSubmit={handleSubmit(async (values) => {
              const input = create
                ? signup.safeParse(values)
                : login.safeParse({
                    email: values.email,
                    password: values.password,
                  });
              if (!input.success) {
                fail(
                  "Use a valid email, an 8–128 character password and a name for signup.",
                );
                return;
              }
              try {
                const result = await api<Session>(
                  "/api/auth/" +
                    (create
                      ? admin
                        ? "signup-request"
                        : "signup"
                      : askOnLogin
                        ? "login-request"
                        : "login"),
                  input.data,
                );
                useStore.setState({ session: result });
                close();
              } catch (e) {
                fail((e as Error).message);
              }
            })}
          >
            {create && (
              <label>
                Display name
                <input
                  autoComplete="nickname"
                  maxLength={80}
                  required
                  {...register("name")}
                />
              </label>
            )}
            <label>
              Email
              <input
                type="email"
                autoComplete="email"
                required
                {...register("email")}
              />
            </label>
            <label>
              Password
              <input
                type={visible ? "text" : "password"}
                autoComplete={create ? "new-password" : "current-password"}
                minLength={8}
                maxLength={128}
                required
                {...register("password")}
              />
            </label>
            <button
              type="button"
              className="small"
              aria-pressed={visible}
              onClick={() => show(!visible)}
            >
              {visible ? "Hide password" : "Show password"}
            </button>
            {!create && (
              <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <input
                  style={{ width: 18, height: 18 }}
                  type="checkbox"
                  checked={askOnLogin}
                  onChange={(e) => ask(e.target.checked)}
                />
                Request admin access when I sign in
              </label>
            )}
            {error && <p role="alert">{error}</p>}
            <button className="primary" disabled={isSubmitting}>
              {isSubmitting
                ? "Please wait…"
                : !create && askOnLogin
                  ? "Sign in and request access"
                  : title}
            </button>
          </form>
        )}
        {linkMode && options.data?.key && (
          <Verified
            key={String(create)}
            options={options.data}
            create={create}
            admin={admin}
          />
        )}
        {options.isLoading ? (
          <p>Checking sign-up options…</p>
        ) : (
          <button
            className="small"
            onClick={() => {
              show(false);
              link(false);
              ask(create && admin);
              chooseAdmin(false);
              reset();
              toggle(!create);
              fail("");
              if (create || !options.data?.key)
                requestAnimationFrame(() =>
                  setFocus(create ? "email" : "name"),
                );
            }}
          >
            {create
              ? admin
                ? "Have a password? Sign in and request access"
                : "Already registered? Sign in"
              : "Create account"}
          </button>
        )}
      </DialogContent>
    </Dialog>
  );
}
export function Predict({
  m,
  full = false,
  connected,
}: {
  m: Match;
  full?: boolean;
  connected: boolean;
}) {
  const session = useStore((s) => s.session);
  const q = useQuery({
    queryKey: ["board", m.cycle, session?.user.id],
    queryFn: () => api<Board>("leaderboard", undefined, true),
    refetchInterval: 15000,
  });
  const board = q.data?.cycle === m.cycle ? q.data : undefined;
  const w = m.predictionWindow;
  const pick = board?.predictions.find(
    (p) => p.over === w?.over && p.innings === w.innings,
  );
  const [choice, set] = useState("");
  const submit = useMutation({
    mutationFn: async (bucket: string) => {
      if (!w) throw Error("Predictions locked");
      await api("predictions", { ...w, bucket }, true);
      return bucket;
    },
    onSettled: () => {
      void refresh("match");
      void refresh("board");
    },
  });
  const locked = !connected || !w || !!pick || submit.isSuccess;
  return (
    <>
      <section className="panel pad predict">
        <h2>
          <Target />
          Predict the over
        </h2>
        {w ? (
          <p>
            Runs in <strong>over {w.over}</strong> · innings {w.innings}
          </p>
        ) : (
          <p>Waiting for the next prediction window.</p>
        )}
        <div className="choices">
          {["0-5", "6-10", "11+"].map((bucket) => (
            <button
              aria-pressed={(pick?.bucket ?? choice) === bucket}
              key={bucket}
              disabled={locked || submit.isPending}
              onClick={() => set(bucket)}
            >
              {bucket}
            </button>
          ))}
        </div>
        {locked ? (
          <p className="confirmed" role="status">
            <LockKeyhole />
            {pick || submit.isSuccess
              ? "Prediction saved · " + (pick?.bucket ?? submit.data) + " runs"
              : "Predictions locked"}
          </p>
        ) : (
          <button
            disabled={submit.isPending || (!!session && !choice)}
            className="primary wide"
            onClick={() => (session ? submit.mutate(choice) : signIn())}
          >
            {submit.isPending
              ? "Submitting…"
              : session
                ? "Lock prediction"
                : "Sign in to predict"}
          </button>
        )}
        {submit.error && <p role="alert">{submit.error.message}</p>}
        <small>10 pts for a correct pick · 3 for adjacent</small>
      </section>
      <section className="panel standings">
        <div className="row">
          <h2>
            <Trophy />
            Leaderboard
          </h2>
          {!full && (
            <Link className="small" to="/predict">
              View all <ChevronRight />
            </Link>
          )}
        </div>
        {q.isError ? (
          <Retry retry={q.refetch} />
        ) : !board ? (
          <p className="empty">
            {connected ? "Loading ranks…" : "Reconnect to see rankings."}
          </p>
        ) : !board.leaderboard.length ? (
          <p className="empty">Rankings appear once the first picks settle.</p>
        ) : (
          <ol>
            {board.leaderboard.slice(0, full ? 50 : 5).map((r) => (
              <li key={r.userId}>
                <span>#{r.rank}</span>
                <strong>{r.name}</strong>
                {full && <small>{r.accuracy}% correct</small>}
                <b>{r.totalPoints} pts</b>
              </li>
            ))}
          </ol>
        )}
        {board?.me && (
          <p className="extra accent">
            Your rank #{board.me.rank} · {board.me.totalPoints} pts
          </p>
        )}
      </section>
      {full && !!board?.predictions.length && (
        <section className="panel pad">
          <h2>Your predictions</h2>
          {[...board.predictions].reverse().map((p) => (
            <p key={p.innings + "-" + p.over}>
              Innings {p.innings}, over {p.over} · {p.bucket} runs ·{" "}
              {p.points === null ? p.status : p.points + " pts"}
            </p>
          ))}
        </section>
      )}
    </>
  );
}
export function FanChat() {
  const session = useStore((s) => s.session);
  const [text, set] = useState("");
  const q = useQuery({
    queryKey: ["chat"],
    queryFn: () => api<{ messages: Message[] }>("chat"),
    refetchInterval: 20000,
  });
  const send = useMutation({
    mutationFn: async () => {
      const parsed = chat.safeParse({ text });
      if (!parsed.success)
        throw Error("Enter a message without markup or control characters.");
      await api("chat", parsed.data, true);
    },
    onSuccess: () => {
      set("");
      void refresh("chat");
    },
  });
  return (
    <section className="panel">
      <div className="pad">
        {session ? (
          <form
            className="composer"
            onSubmit={(e) => {
              e.preventDefault();
              send.mutate();
            }}
          >
            <input
              aria-label="Chat message"
              maxLength={500}
              required
              placeholder="Share your thoughts…"
              value={text}
              disabled={send.isPending}
              onChange={(e) => {
                set(e.target.value);
                send.reset();
              }}
            />
            <button
              className="primary"
              aria-label="Send message"
              disabled={send.isPending}
            >
              <Send />
            </button>
          </form>
        ) : (
          <button className="primary" onClick={signIn}>
            Sign in to chat
          </button>
        )}
        <p role="status">
          {send.isPending
            ? "Checking message…"
            : send.isSuccess
              ? "Message published"
              : send.error?.message}
        </p>
      </div>
      {q.isError ? (
        <Retry retry={q.refetch} />
      ) : q.data ? (
        <History
          title="Fan chat"
          items={[...q.data.messages].reverse()}
          id={(x) => x.id}
          render={(x) => (
            <div>
              <strong>{x.name}</strong>{" "}
              <small>{new Date(x.createdAt).toLocaleTimeString()}</small>
              <p>{x.text}</p>
            </div>
          )}
        />
      ) : (
        <p className="empty">
          {navigator.onLine
            ? "Loading messages…"
            : "Reconnect to see fan chat."}
        </p>
      )}
    </section>
  );
}
import { Voice } from "./voice";
export function Ask() {
  const [question, set] = useState("");
  const ask = useMutation({
    mutationFn: (q: string) =>
      api<{ answer: string; asOfSeq: number; cycle: number }>("ask", {
        question: q,
      }),
  });
  return (
    <section className="panel pad ask">
      <h2>
        <Sparkles />
        Ask the Match
      </h2>
      <p>Answers from the live scorebook.</p>
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          ask.mutate(question.trim());
        }}
      >
        <input
          value={question}
          onChange={(e) => set(e.target.value)}
          id="question"
          aria-label="Match question"
          required
          maxLength={300}
          placeholder="Ask about this match…"
        />
        <button
          aria-label="Ask question"
          className="primary"
          disabled={!question.trim() || ask.isPending}
        >
          <Send />
        </button>
      </form>
      <Voice edit={set} answer={ask.data?.answer} />
      <div className="suggest">
        {[
          "Who is the top scorer?",
          "Last over summary",
          "Required run rate?",
        ].map((q) => (
          <button
            key={q}
            disabled={ask.isPending}
            onClick={() => {
              set(q);
              ask.mutate(q);
            }}
          >
            {q}
          </button>
        ))}
      </div>
      <div role="status">
        {ask.isPending
          ? "Checking the scorebook…"
          : (ask.error?.message ??
            (ask.data && (
              <blockquote>
                <strong>{ask.variables}</strong>
                <p>{ask.data.answer}</p>
                <small>
                  Match {ask.data.cycle} · delivery #{ask.data.asOfSeq}
                </small>
              </blockquote>
            )))}
      </div>
    </section>
  );
}
