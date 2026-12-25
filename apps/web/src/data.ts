import { create } from "zustand";
import { QueryClient, useQuery } from "@tanstack/react-query";
import { connectFeed, sideEvent } from "@krikbuzz/shared";
import { useEffect, useState } from "react";
export type Innings = {
  number: number;
  team: string;
  runs: number;
  wickets: number;
  overs: string;
  legalBalls: number;
  target: number | null;
  currentRunRate: number | null;
  requiredRunRate: number | null;
  ballsRemaining: number;
  freeHit: boolean;
  extras: Record<string, number>;
  batting: {
    name: string;
    status: string;
    runs: number;
    balls: number;
    fours: number;
    sixes: number;
    strikeRate: number | null;
  }[];
  bowling: {
    name: string;
    current: boolean;
    overs: string;
    runs: number;
    wickets: number;
    economy: number | null;
  }[];
};
type Window = { cycle: number; innings: number; over: number };
export type Match = {
  latest?: Ball | null;
  cycle: number;
  lastSeq: number;
  firstSeq: number;
  teams: { name: string }[];
  result: "home" | "away" | "tie" | null;
  innings: Innings[];
  predictionWindow: Window | null;
};
export type Ball = Window & {
  seq: number;
  play: string | number;
  runs: number;
  legal: boolean;
  legalBalls: number;
  batter: { name: string };
  bowler: { name: string };
  commentary: string | null;
  commentarySource: string | null;
};
type Rank = {
  userId: string;
  rank: number;
  name: string;
  totalPoints: number;
  accuracy: number;
};
export type Board = {
  cycle: number;
  leaderboard: Rank[];
  me: Rank | null;
  predictions: (Window & {
    bucket: string;
    points: number | null;
    status: string;
  })[];
};
export type Summary = { innings: number; highlights: string[]; source: string };
export type Message = {
  name: string;
  text: string;
  id: string;
  createdAt: string;
};
export type Session = {
  user: { name: string; id: string; role: string };
  token?: string;
};
export const client = new QueryClient({
  defaultOptions: {
    mutations: { networkMode: "always" },
    queries: { retry: 1, refetchOnWindowFocus: true },
  },
});
export const useStore = create<{
  session: Session | null;
  modal: boolean;
  status: string;
  epoch: number;
}>(() => ({ session: null, modal: false, status: "connecting", epoch: 0 }));
export function signIn() {
  useStore.setState({ modal: true });
}
export const base = "/api/matches/demo/";
export async function api<T>(
  path: string,
  body?: unknown,
  auth = false,
): Promise<T> {
  if (body && !navigator.onLine)
    throw Error("You are offline. Reconnect and try again.");
  const session = useStore.getState().session;
  const res = await fetch(
    (import.meta.env.VITE_API_URL || "").replace(/\/$/, "") +
      (path.startsWith("/") ? path : base + path),
    {
      credentials: "include",
      method: body ? "POST" : "GET",
      headers: {
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(auth || path.startsWith("/api/auth/")
          ? { "X-Krikbuzz-Session": "1" }
          : {}),
        ...(auth && session?.token
          ? { Authorization: "Bearer " + session.token }
          : {}),
      },
      body: body ? JSON.stringify(body) : null,
      signal: AbortSignal.timeout(28000),
      cache: "no-store",
    },
  ).catch(() => {
    throw Error("Connection interrupted. Please retry.");
  });
  const data = await res.json().catch(() => {
    throw Error("Match service unavailable. Please retry.");
  });
  if (!res.ok) {
    if (auth && res.status === 401 && session === useStore.getState().session)
      useStore.setState({ session: null, modal: true });
    if (
      res.status === 404 &&
      (path.startsWith("/api/admin/") || path.startsWith("/api/auth/"))
    )
      throw Error("Account endpoint unavailable. Restart the updated API.");
    throw Error(data.error || "Request failed. Please retry.");
  }
  return data;
}
export const refresh = (key?: string) =>
  client.invalidateQueries(key ? { queryKey: [key] } : {});
export function reconnect() {
  useStore.setState((s) => ({ epoch: s.epoch + 1 }));
  void refresh();
}
export function useMatch() {
  const epoch = useStore((s) => s.epoch);
  const [online, set] = useState(navigator.onLine);
  const match = useQuery({
    queryKey: ["match"],
    queryFn: async () => {
      const m = (await api<{ matches: Match[] }>("/api/matches")).matches[0];
      if (!m?.innings.length) throw Error("Match unavailable");
      return m;
    },
    refetchInterval: 10000,
  });
  const ready = !!match.data;
  useEffect(() => {
    const offline = () => set(false),
      back = () => {
        set(true);
        reconnect();
      };
    window.addEventListener("offline", offline);
    window.addEventListener("online", back);
    return () => {
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", back);
    };
  }, []);
  useEffect(() => {
    const current = client.getQueryData<Match>(["match"]);
    if (!ready || !online || !current) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = connectFeed(
      import.meta.env.VITE_WS_URL ||
        (location.protocol === "https:" ? "wss://" : "ws://") +
          location.host +
          "/ws",
      "demo",
      () => {
        clearTimeout(timer);
        timer = setTimeout(() => void refresh("match"), 40);
      },
      (status) => {
        useStore.setState({ status });
        if (status === "live") void refresh();
      },
      (raw) => {
        const event = sideEvent.safeParse(raw).data;
        if (!event) return;
        if (event.type === "commentary") {
          client.setQueriesData<Ball[]>(
            { queryKey: ["balls"], type: "active" },
            (prev) =>
              prev?.map((b) =>
                b.seq === event.ballSeq
                  ? {
                      ...b,
                      commentary: event.text,
                      commentarySource: event.source,
                    }
                  : b,
              ),
          );
        } else if (event.type === "innings_summary") void refresh("summary");
        else if (event.type === "chat") void refresh("chat");
        else {
          void refresh("board");
          void refresh("match");
        }
      },
      current.lastSeq,
    );
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [epoch, ready, online]);
  return { ...match, online };
}
export function useBalls(m: Match) {
  const key = ["balls", m.cycle];
  const q = useQuery({
    queryKey: key,
    queryFn: async () => {
      const old = client.getQueryData<Ball[]>(key) ?? [];
      const last = old.at(-1)?.seq ?? m.firstSeq - 1;
      // Recover delayed commentary periodically without reading previous matches.
      const since =
        last >= m.lastSeq
          ? Math.min(
              last,
              (old.find((b) => !b.commentary)?.seq ?? last + 1) - 1,
            )
          : last;
      const fresh = (
        await api<{ balls: Ball[] }>("balls?since=" + since)
      ).balls.filter((b) => b.cycle === m.cycle);
      const latest = client.getQueryData<Ball[]>(key) ?? old;
      return latest.filter((b) => b.seq <= since).concat(fresh);
    },
    refetchInterval: 15000,
  });
  useEffect(() => {
    void refresh("balls");
  }, [m.lastSeq]);
  return q;
}
