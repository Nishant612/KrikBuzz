import { useQuery, useMutation } from "@tanstack/react-query";
import { api, useStore, signIn } from "./data";
import { useState } from "react";
type Fixtures = {
  configured: boolean;
  updated: number;
  matches: {
    id: string;
    name: string;
    venue?: string;
    status: string;
    score?: { inning: string; r: number; w: number; o: number }[];
  }[];
};
type Plan = {
  enabled: boolean;
  test: boolean;
  amount: number;
  currency: string;
  period: string;
  interval: number;
  count: number;
};
type Membership = {
  status: string;
  pro: boolean;
  checkout?: string;
  until?: number;
};
function Matches() {
  const q = useQuery({
    queryKey: ["fixtures"],
    queryFn: () => api<Fixtures>("/api/fixtures"),
    refetchInterval: 16 * 60000,
  });
  if (!q.data) return <p>{q.error?.message ?? "Loading matches…"}</p>;
  if (!q.data.configured)
    return (
      <p>
        Real scores are not connected yet. The match centre is running a
        simulation.
      </p>
    );
  return (
    <>
      <p>
        CricketData · Delayed scores · Last checked{" "}
        {new Date(q.data.updated).toLocaleString()}
      </p>
      <div className="kb-grid">
        {q.data.matches.map((m) => (
          <article key={m.id}>
            <h3>{m.name}</h3>
            <small>{m.venue}</small>
            {m.score?.map((s, i) => (
              <p key={i}>
                {s.inning}{" "}
                <strong className="accent">
                  {s.r}/{s.w}
                </strong>{" "}
                ({s.o} ov)
              </p>
            ))}
            <p>{m.status}</p>
          </article>
        ))}
      </div>
      {!q.data.matches.length && <p>No current fixtures.</p>}
    </>
  );
}
function Plans() {
  const session = useStore((s) => s.session);
  const plan = useQuery({
    queryKey: ["plan"],
    queryFn: () => api<Plan>("/api/plan"),
    staleTime: 300000,
  });
  const p = plan.data;
  const key = ["membership", session?.user.id];
  const member = useQuery({
    queryKey: key,
    enabled: !!session && !!p?.enabled,
    queryFn: () => api<Membership>("/api/membership/status", {}, true),
    retry: false,
  });
  const m = member.data;
  const bill = useMutation({
    mutationFn: async (action: string) => {
      if (action === "archive") {
        const rows = await api("/api/membership/archive", {}, true);
        const a = document.createElement("a");
        a.href = URL.createObjectURL(
          new Blob([JSON.stringify(rows, null, 2)], {
            type: "application/json",
          }),
        );
        a.download = "krikbuzz-deliveries.json";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        return;
      }
      await api("/api/membership/" + action, {}, true);
      await member.refetch();
    },
  });
  return (
    <div className="kb-grid">
      <article>
        <h3>Free</h3>
        <p>Live simulation, fan chat, predictions and scorecards.</p>
      </article>
      <article>
        <h3 className="accent">Krikbuzz Pro</h3>
        <p>
          Everything in Free plus a downloadable JSON archive of the latest
          1,000 simulated deliveries and commentary.
        </p>
        {!p?.enabled ? (
          <p>
            {plan.error?.message ??
              (plan.isPending
                ? "Loading plan…"
                : "Subscriptions are not yet available.")}
          </p>
        ) : (
          <>
            <strong>
              {p.test ? "Test mode · " : ""}
              {new Intl.NumberFormat("en-IN", {
                style: "currency",
                currency: p.currency,
              }).format(p.amount / 100)}{" "}
              ·{" "}
              {p.interval === 1
                ? p.period
                : "every " + p.interval + " " + p.period + " periods"}{" "}
              · {p.count} payments
            </strong>
            <p>
              Recurring payments through Razorpay. Cancel renewal before the
              next cycle.
            </p>
            {!session ? (
              <button className="primary" onClick={signIn}>
                Sign in to subscribe
              </button>
            ) : (
              <>
                <p role="status">
                  {member.error?.message ??
                    bill.error?.message ??
                    (bill.isSuccess && bill.variables === "cancel"
                      ? "Cancellation requested for cycle end."
                      : m
                        ? "Status · " + m.status
                        : "Checking membership…")}
                </p>
                <div className="kb-actions">
                  {m &&
                    ["free", "cancelled", "expired", "completed"].includes(
                      m.status,
                    ) && (
                      <button
                        className="primary"
                        disabled={bill.isPending}
                        onClick={() => bill.mutate("create")}
                      >
                        Start checkout
                      </button>
                    )}
                  {m?.checkout && (
                    <a
                      className="primary"
                      href={m.checkout}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Continue to Razorpay ↗
                    </a>
                  )}
                  {m?.pro && (
                    <button
                      className="primary"
                      onClick={() => bill.mutate("archive")}
                    >
                      Download archive
                    </button>
                  )}
                  <button
                    className="small"
                    disabled={member.isFetching || bill.isPending}
                    onClick={() => void member.refetch()}
                  >
                    Refresh status
                  </button>
                  {m?.status === "active" && (
                    <button
                      className="small"
                      disabled={bill.isPending}
                      onClick={() => {
                        if (confirm("Cancel renewal at the end of this cycle?"))
                          bill.mutate("cancel");
                      }}
                    >
                      Cancel renewal
                    </button>
                  )}
                </div>
              </>
            )}
          </>
        )}
      </article>
    </div>
  );
}
export function Extras() {
  const [tab, set] = useState("");
  const user = useStore((s) => s.session?.user.id);
  return (
    <div className="kb-extra">
      <div className="kb-actions">
        {["Real matches", "Plans"].map((t) => (
          <button
            key={t}
            className="small"
            aria-expanded={tab === t}
            onClick={() => set(tab === t ? "" : t)}
          >
            {t}
          </button>
        ))}
        <small>Match centre · Simulation</small>
      </div>
      {tab && (
        <section className="panel pad">
          <h2>{tab}</h2>
          {tab === "Plans" ? <Plans key={user} /> : <Matches />}
        </section>
      )}
    </div>
  );
}
