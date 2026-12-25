import { Component, type ReactNode, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  BrowserRouter,
  NavLink,
  Link,
  useLocation,
  Navigate,
} from "react-router-dom";
import {
  QueryClientProvider,
  useQuery,
  useMutation,
} from "@tanstack/react-query";
import { MotionConfig } from "framer-motion";
import {
  Radio,
  ListChecks,
  ChartColumn,
  MessagesSquare,
  Sparkles,
  Target,
  Wifi,
  WifiOff,
  ChevronRight,
} from "lucide-react";
import {
  api,
  useMatch,
  useBalls,
  useStore,
  client,
  reconnect,
  type Match,
} from "./data";
import { Access } from "./access";
import { Preferences } from "./preferences";
import { restore, persist } from "./offline";
import { Score, Centre, Recaps } from "./centre";
import { Ask, Account, Predict, FanChat } from "./fans";
import { Retry } from "./widgets";
import "@fontsource-variable/manrope";
import "@fontsource/barlow-condensed/700.css";
import "./style.css";
const links = [
  ["", "Live", Radio],
  ["scorecard", "Scorecard", ListChecks],
  ["insights", "Insights", ChartColumn],
  ["predict", "Predict", Target],
  ["chat", "Chat", MessagesSquare],
  ["ask", "Ask AI", Sparkles],
] as const;
function Admin() {
  const command = useMutation({ mutationFn: () => api("simulate", {}, true) });
  const q = useQuery({
    queryKey: ["operations", useStore((s) => s.session?.user.id)],
    queryFn: () =>
      api<{
        match: Record<string, number | null>;
        activeHere: number;
        redisReady: boolean;
        instances: {
          id: string;
          age: number;
          data: Record<string, number | boolean | null>;
        }[];
      }>("/api/admin/operations", undefined, true),
    refetchInterval: 10000,
    gcTime: 0,
    retry: false,
  });
  const fields = (data: Record<string, number | boolean | null>) => (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 py-3">
      {Object.entries(data).map(([k, v]) => (
        <div key={k}>
          <dt className="text-slate-300">
            {k.replace(/[A-Z]/g, (c) => " " + c.toLowerCase())}
          </dt>
          <dd className="accent">{String(v ?? "—")}</dd>
        </div>
      ))}
    </dl>
  );
  return (
    <section className="panel pad">
      <h2>Operations</h2>
      <div className="row">
        <button
          className="small"
          disabled={command.isPending}
          onClick={() => command.mutate()}
        >
          Simulate delivery
        </button>
        <span role="status">
          {command.error?.message ??
            (command.isSuccess ? "Request accepted" : "")}
        </span>
      </div>
      {q.isError ? (
        <Retry retry={q.refetch} />
      ) : !q.data ? (
        <p>Fetching metrics…</p>
      ) : (
        <>
          {fields({
            ...q.data.match,
            activeHere: q.data.activeHere,
            redisReady: q.data.redisReady,
          })}
          <small>
            Instance counters reset on restart. Samples refresh every 10
            seconds.
          </small>
          {q.data.instances.map((s) => (
            <details key={s.id}>
              <summary>
                {s.id} · {s.age}s ago {s.age > 30 ? " · stale" : ""}
              </summary>
              {fields(s.data)}
            </details>
          ))}
        </>
      )}
    </section>
  );
}

function MatchView({
  m,
  page,
  connected,
}: {
  m: Match;
  page: string;
  connected: boolean;
}) {
  const session = useStore((s) => s.session);
  const q = useBalls(m);
  const stamp = client.getQueryState(["match"])?.dataUpdatedAt;
  useEffect(() => {
    if (stamp && navigator.onLine)
      void persist(m, q.data ?? [], stamp).catch(() => {});
  }, [m, q.data, stamp]);
  const balls = (q.data ?? []).filter((b) => b.seq <= m.lastSeq);
  // Render the matching line in the same React commit, even if history is still loading.
  if (
    m.latest?.commentary &&
    m.latest.seq === m.lastSeq &&
    m.latest.cycle === m.cycle &&
    balls.at(-1)?.seq !== m.lastSeq
  )
    balls.push(m.latest);
  const w = m.predictionWindow;
  const predict = (
    <Predict
      key={[session?.user.id, m.cycle, w?.innings, w?.over].join("-")}
      m={m}
      full={page === "predict"}
      connected={connected}
    />
  );
  return (
    <div className="layout">
      <div className="stack">
        <Score m={m} balls={balls} live={connected} />
        {page === "" && m.latest?.commentary && m.latest.seq === m.lastSeq && (
          <div className="panel pad" data-seq={m.lastSeq}>
            <strong style={{ color: "var(--mint)" }}>Last ball</strong>{" "}
            {m.latest.commentary}
          </div>
        )}
        {q.isError && <Retry retry={q.refetch} />}
        {page === "predict" ? (
          predict
        ) : page === "chat" ? (
          <FanChat key={session?.user.id} />
        ) : page === "ask" ? (
          <Ask />
        ) : null}
        <Recaps m={m} />
        {!["ask", "chat", "predict"].includes(page) && (
          <Centre m={m} balls={balls} page={page} />
        )}
      </div>
      <aside className="stack" aria-label="More match tools">
        {page !== "predict" && predict}
        {page !== "ask" && (
          <Link className="panel shortcut" to="/ask">
            <Sparkles />
            <span>
              Ask the Match<small>Explore the live scorebook</small>
            </span>
            <ChevronRight />
          </Link>
        )}
        {page !== "chat" && (
          <Link className="panel shortcut" to="/chat">
            <MessagesSquare />
            <span>
              Fan chat<small>Join the conversation</small>
            </span>
            <ChevronRight />
          </Link>
        )}
      </aside>
    </div>
  );
}
function App() {
  const query = useMatch();
  const isAdmin = useStore((s) => s.session?.user.role === "ADMIN");
  const status = useStore((s) => s.status);
  const page = useLocation().pathname.slice(1);
  const current = links.find(([slug]) => slug === page);
  const main = useRef<HTMLElement>(null);
  const route = useRef(page);
  useEffect(() => {
    document.title = (current?.[1] ?? "Live") + " · Krikbuzz";
    if (route.current !== page) {
      main.current?.focus();
      window.scrollTo(0, 0);
      route.current = page;
    }
  }, [page, current]);
  if (!current) return <Navigate to="/" replace />;
  const state = !query.online
    ? "offline"
    : query.isError
      ? "unavailable"
      : status;
  const connected =
    state === "live" && query.isFetchedAfterMount && !query.isError;
  return (
    <>
      <a href="#main" className="skip">
        Skip to match
      </a>
      <header>
        <div className="shell header">
          <Link className="brand" to="/" aria-label="Krikbuzz home">
            <svg viewBox="0 0 40 40" aria-hidden="true">
              <path
                fill="currentColor"
                d="M9 4h10l-4 15L29 4h11L23 22l10 14H21l-8-12-3 12H0Z"
              />
            </svg>
            Krik<span>buzz</span>
          </Link>
          <nav aria-label="Match navigation">
            {links.map(([slug, label, Icon]) => (
              <NavLink end key={slug} to={"/" + slug}>
                <Icon />
                {label}
              </NavLink>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <Preferences />
            <Account />
          </div>
        </div>
      </header>
      <main className="shell" id="main" ref={main} tabIndex={-1}>
        <Access />
        {isAdmin && <Admin />}
        <div className="meta">
          <h2>Match centre</h2>
          <div role="status" className={connected ? "connected" : "warning"}>
            {connected ? <Wifi /> : <WifiOff />}
            {connected ? "Connected" : state === "live" ? "syncing" : state}
          </div>
          {query.dataUpdatedAt > 0 && (
            <small>
              Updated{" "}
              {new Date(query.dataUpdatedAt).toLocaleTimeString("en-GB")}
            </small>
          )}
        </div>
        {state !== "connecting" && !connected && (
          <div className="notice" role="alert">
            {query.data
              ? "Last available score · " +
                new Date(query.dataUpdatedAt).toLocaleString()
              : "Match connection unavailable."}
            <button onClick={reconnect}>Retry</button>
          </div>
        )}
        {query.data ? (
          <MatchView
            key={query.data.cycle}
            m={query.data}
            page={page}
            connected={connected}
          />
        ) : query.isPending && query.online ? (
          <div className="layout" role="status">
            <div className="skeleton">Loading match…</div>
            <div className="skeleton" />
          </div>
        ) : null}
      </main>
    </>
  );
}
class Boundary extends Component<{ children: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <main className="shell">
        <div className="notice" role="alert">
          Could not display the match.
          <button onClick={() => location.reload()}>Reload match</button>
        </div>
      </main>
    ) : (
      this.props.children
    );
  }
}
import { finishLogin } from "./verified";
async function resume() {
  if (new URLSearchParams(location.search).has("code")) {
    await finishLogin();
    return;
  }
  try {
    const session = await api<import("./data").Session>("/api/auth/me");
    if (!useStore.getState().session && !useStore.getState().modal)
      useStore.setState({ session });
  } catch {
    /* Missing or expired cookie leaves the visitor signed out. */
  }
}
void resume();
await Promise.race([
  restore(client),
  new Promise((resolve) => setTimeout(resolve, 1500)),
]);
createRoot(document.getElementById("root")!).render(
  <MotionConfig reducedMotion="user">
    <QueryClientProvider client={client}>
      <BrowserRouter>
        <Boundary>
          <App />
        </Boundary>
      </BrowserRouter>
    </QueryClientProvider>
  </MotionConfig>,
);
